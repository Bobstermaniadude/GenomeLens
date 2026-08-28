import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_MODE,
  DEFAULT_VISIBILITY,
  TRACKS,
  type ActiveGene,
  type GenomeLocation,
  type InvestigationMode,
  type InvestigationModeId,
  type TrackRuntimeState,
  type TrackVisibility,
  type UserTrack,
} from "../config";
import { getTrackRuntime, retryTrackProbe } from "../lib/api";
import { clampRegion } from "../lib/coordinates";
import {
  loadUserTracks,
  saveUserTracks,
} from "../lib/userTracks";
import {
  parseHash,
  pushState,
  readStateFromUrl,
  replaceState,
} from "../lib/urlState";

export interface NavigateOptions {
  /** push adds a history entry (search/jump); replace does not (pan/zoom) */
  push?: boolean;
}

/**
 * Single source of truth (§13): URL hash ⇄ React state ⇄ viewer/header.
 * Location, track visibility and mode travel together so a shared URL
 * always reproduces the exact view (§2 Phase 7).
 */
export function useGenomeState(defaultLocation: GenomeLocation) {
  const initial = readStateFromUrl();

  const [location, setLocation] = useState<GenomeLocation>(
    () => initial?.location ?? defaultLocation
  );
  const [tracks, setTracks] = useState<TrackVisibility>(
    () => initial?.tracks ?? { ...DEFAULT_VISIBILITY }
  );
  const [mode, setMode] = useState<InvestigationModeId>(
    () => initial?.mode ?? DEFAULT_MODE
  );
  const [userTracks, setUserTracks] = useState<UserTrack[]>(() => loadUserTracks());
  const [trackRuntime, setTrackRuntime] = useState<Record<string, TrackRuntimeState>>({});
  const [activeGene, setActiveGene] = useState<ActiveGene | null>(null);

  const initializedRef = useRef(false);
  const locationRef = useRef(location);
  const tracksRef = useRef(tracks);
  const modeRef = useRef(mode);
  locationRef.current = location;
  tracksRef.current = tracks;
  modeRef.current = mode;

  const syncState = useCallback((loc: GenomeLocation, push: boolean) => {
    const clamped = clampRegion({ ...loc, assembly: "GRCh38" });
    setLocation(clamped);
    if (push) pushState(clamped, tracksRef.current, modeRef.current);
    else replaceState(clamped, tracksRef.current, modeRef.current);
  }, []);

  const navigate = useCallback(
    (loc: GenomeLocation, opts?: NavigateOptions) => {
      syncState(loc, opts?.push !== false);
    },
    [syncState]
  );

  /* URL → state on back/forward; make default view shareable on load */
  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      if (!readStateFromUrl()) {
        replaceState(locationRef.current, tracksRef.current, modeRef.current);
      }
    }
    const onHashChange = () => {
      const state = parseHash(window.location.hash);
      if (!state) return;
      setLocation(state.location);
      if (state.tracks) setTracks(state.tracks);
      if (state.mode) setMode(state.mode);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  /* background source verification for enabled IGV tracks.
     Optimistic: it selects a healthy URL and updates badges; it never
     blocks or removes a track (IGV's own error verdict does that).
     A track is probed at most once (any status = already probed), which
     keeps this effect idempotent and free of re-render loops. */
  useEffect(() => {
    let cancelled = false;
    for (const def of TRACKS) {
      if (def.kind !== "igv" || !tracks[def.id]) continue;
      if (trackRuntime[def.id]) continue; // already probed (ready/validating/unavailable)
      getTrackRuntime(def.id).then((state) => {
        if (cancelled) return;
        setTrackRuntime((prev) =>
          prev[def.id] ? prev : { ...prev, [def.id]: state }
        );
      });
    }
    return () => {
      cancelled = true;
    };
  }, [tracks, trackRuntime]);

  const toggleTrack = useCallback(
    (id: string) => {
      setTracks((prev) => {
        const next = { ...prev, [id]: !prev[id] };
        replaceState(locationRef.current, next, modeRef.current);
        return next;
      });
    },
    []
  );

  /* presets, not locks: entering a mode sets visibility, and every
     track remains individually editable afterwards (§24 Phase 4). */
  const enterMode = useCallback((m: InvestigationMode) => {
    setMode(m.id);
    const next: TrackVisibility = { ...DEFAULT_VISIBILITY };
    for (const t of TRACKS) next[t.id] = m.tracks.includes(t.id);
    setTracks(next);
    replaceState(locationRef.current, next, m.id);
  }, []);

  const retryTrackById = useCallback((id: string) => {
    setTrackRuntime((prev) => ({ ...prev, [id]: { status: "validating" } }));
    retryTrackProbe(id).then((state) => {
      setTrackRuntime((prev) => ({ ...prev, [id]: state }));
    });
  }, []);

  /* IGV reported a track failure → mark unavailable (isolated, §26) */
  const markTrackUnavailable = useCallback((id: string) => {
    setTrackRuntime((prev) => ({
      ...prev,
      [id]: {
        status: "unavailable",
        note: "IGV could not load this track's data source.",
      },
    }));
  }, []);

  /* user tracks: session persistence for remote config only */
  const setUserTracksAndPersist = useCallback((updater: (prev: UserTrack[]) => UserTrack[]) => {
    setUserTracks((prev) => {
      const next = updater(prev);
      saveUserTracks(next);
      return next;
    });
  }, []);

  return {
    location,
    tracks,
    trackRuntime,
    mode,
    userTracks,
    activeGene,
    navigate,
    toggleTrack,
    enterMode,
    setActiveGene,
    retryTrackById,
    markTrackUnavailable,
    addUserTrack: (track: UserTrack) => setUserTracksAndPersist((prev) => [...prev, track]),
    removeUserTrack: (id: string) =>
      setUserTracksAndPersist((prev) => prev.filter((t) => t.id !== id)),
    toggleUserTrack: (id: string) =>
      setUserTracksAndPersist((prev) =>
        prev.map((t) => (t.id === id ? { ...t, visible: !t.visible } : t))
      ),
    renameUserTrack: (id: string, name: string) =>
      setUserTracksAndPersist((prev) =>
        prev.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t))
      ),
  };
}
