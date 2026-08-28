import { useEffect, useRef } from "react";
import igv, { type IgvBrowser } from "igv";
import {
  REFERENCE_SOURCES,
  type FeatureSelection,
  type GenomeLocation,
  type ManagedTrack,
} from "../config";
import { perfStart } from "../lib/api";
import {
  clampRegion,
  normalizeLocusKey,
  parseLocus,
  toIgvLocus,
} from "../lib/coordinates";

export type ViewerStatus = "loading" | "ready" | "error";

/**
 * IGV.js integration — deliberately isolated: nothing else imports `igv`.
 *
 * Performance-critical design (§6):
 *  - createBrowser is called with the REFERENCE ONLY. Passing tracks at
 *    creation makes IGV resolve its promise only after every track
 *    loads, so one slow/blocked track host stalls the whole viewer
 *    (this was the original 15–20 s load).
 *  - Mirrors are tried in order with a short budget + attempt tokens,
 *    so a dead host can't wedge initialization.
 *  - Tracks load asynchronously afterwards, independently — a slow
 *    ClinVar host never delays GENCODE.
 *  - The browser is created once; navigation and track changes use
 *    IGV's imperative API (search/loadTrack/removeTrackById).
 */

const INIT_TIMEOUT_MS = 9_000;

/* ——— reference sequence reader (injected for the sequence tools) ——— */

export interface SequenceService {
  getSequence(chrom: string, start: number, end: number): Promise<string>;
}
let sequenceService: SequenceService | null = null;
export function setSequenceService(s: SequenceService | null): void {
  sequenceService = s;
}
export function hasSequenceService(): boolean {
  return sequenceService !== null;
}
export function getSequenceService(): SequenceService | null {
  return sequenceService;
}

function extractFields(obj: Record<string, unknown>): Record<string, string | number | undefined> {
  const out: Record<string, string | number | undefined> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string" || typeof v === "number") out[k] = v;
  }
  return out;
}

/** defensive feature extraction across IGV click payload shapes */
function featureFromEvent(trackId: string, arg: unknown): FeatureSelection | null {
  const candidates: unknown[] = [];
  if (arg && typeof arg === "object") {
    const obj = arg as Record<string, unknown>;
    if (obj.feature) candidates.push(obj.feature);
    candidates.push(obj);
    if (Array.isArray(obj.popoverData)) candidates.push(...obj.popoverData);
  }
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    const f = c as Record<string, unknown>;
    const chrom =
      (typeof f.chr === "string" && f.chr) ||
      (typeof f.chrom === "string" && f.chrom) ||
      null;
    const start =
      typeof f.start === "number" ? f.start : typeof f.bpStart === "number" ? f.bpStart : null;
    const end =
      typeof f.end === "number" ? f.end : typeof f.bpEnd === "number" ? f.bpEnd : null;
    if (!chrom || start === null || end === null) continue;

    const inner = (f as { gene?: { name?: unknown } }).gene;
    const name =
      (typeof f.name2 === "string" && f.name2) ||
      (typeof f.Name === "string" && f.Name) ||
      (typeof f.geneName === "string" && f.geneName) ||
      (typeof f.name === "string" && f.name) ||
      (inner && typeof inner.name === "string" && inner.name) ||
      "Feature";

    return {
      trackId,
      name: String(name),
      chrom: String(chrom),
      start: Math.round(start) + 1, // IGV 0-based half-open → GenomeLens 1-based inclusive
      end: Math.round(end),
      strand: (f.strand as number | string | undefined) ?? undefined,
      fields: extractFields(f),
    };
  }
  return null;
}

/** IGV emits the visible locus as "chr17:7,660,000-7,680,000" */
function locusFromEvent(arg: unknown): GenomeLocation | null {
  let raw: string | null = null;
  if (typeof arg === "string") raw = arg;
  else if (arg && typeof arg === "object") {
    const obj = arg as { locus?: unknown; chr?: unknown; start?: unknown; end?: unknown };
    if (typeof obj.locus === "string") raw = obj.locus;
    else if (
      typeof obj.chr === "string" &&
      typeof obj.start === "number" &&
      typeof obj.end === "number"
    ) {
      return clampRegion({
        assembly: "GRCh38",
        chrom: obj.chr,
        start: Math.round(obj.start) + 1,
        end: Math.round(obj.end),
      });
    }
  }
  if (!raw) return null;
  const parsed = parseLocus(raw.replace(/\s/g, ""));
  if (parsed.kind !== "region") return null;
  return clampRegion({
    assembly: "GRCh38",
    chrom: parsed.chrom,
    start: parsed.start,
    end: parsed.end,
  });
}

export function GenomeViewer({
  location,
  tracks,
  onLocusChange,
  onFeatureClick,
  onStatus,
  onTrackUnavailable,
  reloadToken = 0,
}: {
  location: GenomeLocation;
  tracks: ManagedTrack[];
  onLocusChange: (loc: GenomeLocation) => void;
  onFeatureClick: (feature: FeatureSelection) => void;
  onStatus: (status: ViewerStatus, detail?: string) => void;
  onTrackUnavailable?: (trackId: string) => void;
  /** increment to forget track failures and re-attempt loads (Retry) */
  reloadToken?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const browserRef = useRef<IgvBrowser | null>(null);
  /** id → URL actually loaded in IGV (URL-aware diffing) */
  const loadedUrlsRef = useRef<Map<string, string>>(new Map());
  /** "id:url" combos IGV reported as failed — not re-attempted until retry */
  const failedCombosRef = useRef<Set<string>>(new Set());
  const lastKeyRef = useRef<string>(normalizeLocusKey(location));
  const locationRef = useRef(location);
  locationRef.current = location;

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  const handlersRef = useRef({ onLocusChange, onFeatureClick, onStatus, onTrackUnavailable });
  handlersRef.current = { onLocusChange, onFeatureClick, onStatus, onTrackUnavailable };

  const syncTracksRef = useRef<(next: ManagedTrack[]) => void>(() => undefined);

  /* initialize once per mount — walking reference mirrors in order */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let timer = 0;
    const endInitPerf = perfStart("IGV init → ready");

    /* Tracks are NOT passed to createBrowser (see module note). The
       ledger starts empty; everything loads asynchronously. */
    loadedUrlsRef.current = new Map();

    function syncTracks(next: ManagedTrack[]) {
      const b = browserRef.current;
      if (!b) return;
      const nextUrls = new Map(next.map((t) => [t.id, t.url] as const));

      for (const [id, url] of Array.from(loadedUrlsRef.current.entries())) {
        if (nextUrls.get(id) !== url) {
          try {
            b.removeTrackById?.(id);
          } catch {
            /* track already gone */
          }
          loadedUrlsRef.current.delete(id);
        }
      }
      for (const t of next) {
        if (!loadedUrlsRef.current.has(t.id)) {
          if (failedCombosRef.current.has(`${t.id}:${t.url}`)) continue;
          b.loadTrack?.(t.config).catch(() => undefined);
          loadedUrlsRef.current.set(t.id, t.url);
        }
      }
    }
    syncTracksRef.current = syncTracks;

    function onTrackError(arg: unknown) {
      let id: unknown;
      if (arg && typeof arg === "object") {
        const obj = arg as { track?: { id?: unknown; config?: { id?: unknown } }; id?: unknown };
        id = obj.track?.id ?? obj.track?.config?.id ?? obj.id;
      }
      if (typeof id === "string" && loadedUrlsRef.current.has(id)) {
        const url = loadedUrlsRef.current.get(id);
        if (url) failedCombosRef.current.add(`${id}:${url}`);
        loadedUrlsRef.current.delete(id);
        handlersRef.current.onTrackUnavailable?.(id);
      }
    }

    function wireBrowser(b: IgvBrowser) {
      browserRef.current = b;
      lastKeyRef.current = normalizeLocusKey(locationRef.current);

      b.on("locuschange", (arg) => {
        const loc = locusFromEvent(arg);
        if (!loc) return;
        lastKeyRef.current = normalizeLocusKey(loc);
        handlersRef.current.onLocusChange(loc);
      });

      // IGV emits click as (trackId | track, feature) — dispatch by track
      const onClick = (...args: unknown[]) => {
        const first = args[0];
        const firstIsTrackObj =
          Boolean(first) &&
          typeof first === "object" &&
          typeof (first as { id?: unknown }).id === "string" &&
          !("chr" in (first as object));
        const trackId =
          typeof first === "string"
            ? first
            : firstIsTrackObj
              ? (first as { id: string }).id
              : typeof args[1] === "string"
                ? (args[1] as string)
                : "";
        const payload = typeof first === "string" || firstIsTrackObj ? args[1] : first;
        const feature = featureFromEvent(String(trackId), payload);
        if (feature) handlersRef.current.onFeatureClick(feature);
      };
      b.on("click", onClick);
      b.on("trackclick", onClick);
      b.on("trackerror", onTrackError);
      b.on("trackloaderror", onTrackError);

      syncTracks(tracksRef.current);
      handlersRef.current.onStatus("ready");
      endInitPerf();

      /* expose the reference sequence reader (0-based half-open →
         converted to 1-based inclusive once, at this boundary) */
      const reader = b.genome?.sequence;
      if (reader?.getSequence) {
        const getSeq = reader.getSequence.bind(reader);
        setSequenceService({
          getSequence: (chrom: string, start: number, end: number) =>
            getSeq(chrom, start - 1, end),
        });
      }
    }

    /* attempt tokens guard against late promises from timed-out mirrors */
    let attemptToken = 0;

    const attempt = (index: number) => {
      if (cancelled) return;
      if (index >= REFERENCE_SOURCES.length) {
        handlersRef.current.onStatus("error");
        return;
      }
      const source = REFERENCE_SOURCES[index];
      const token = ++attemptToken;
      el.innerHTML = "";
      handlersRef.current.onStatus(
        "loading",
        index === 0
          ? `Fetching GRCh38 reference — ${source.label}…`
          : `Trying source ${index + 1}/${REFERENCE_SOURCES.length} — ${source.label}…`
      );

      timer = window.setTimeout(() => attempt(index + 1), INIT_TIMEOUT_MS);

      igv
        .createBrowser(el, {
          genome: source.genome as string | Record<string, unknown>,
          locus: toIgvLocus(locationRef.current),
          showNavigation: false, // GenomeLens provides zoom/reset controls
          showSearch: false, // GenomeLens provides the search bar
          showKaryo: false,
          showIdeogram: true,
          showRuler: true,
          showCenterGuide: false,
          flanking: 1_000,
          minimumBases: 40,
        })
        .then((b) => {
          window.clearTimeout(timer);
          if (cancelled || token !== attemptToken || browserRef.current) {
            b.destroy?.(); // a later mirror already won, or we unmounted
            return;
          }
          wireBrowser(b);
        })
        .catch(() => {
          window.clearTimeout(timer);
          if (!cancelled && token === attemptToken) attempt(index + 1);
        });
    };

    attempt(0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setSequenceService(null);
      const b = browserRef.current;
      if (b) {
        b.destroy?.();
        browserRef.current = null;
      }
    };
  }, []);

  /* track visibility → IGV (GenomeLens state is authoritative) */
  const tracksKey = tracks.map((t) => `${t.id}:${t.url}`).join(",");
  useEffect(() => {
    syncTracksRef.current(tracks);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracksKey]);

  /* Retry: forget recorded failures, then reconcile the track list */
  useEffect(() => {
    if (reloadToken === 0) return;
    failedCombosRef.current.clear();
    syncTracksRef.current(tracksRef.current);
  }, [reloadToken]);

  /* navigate when the shared location changes */
  useEffect(() => {
    const browser = browserRef.current;
    if (!browser) return;
    const key = normalizeLocusKey(location);
    if (key === lastKeyRef.current) return;
    lastKeyRef.current = key;
    browser.search(toIgvLocus(location)).catch(() => undefined);
  }, [location]);

  /* re-layout IGV when the container resizes (panels, viewport) */
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let roTimer = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(roTimer);
      roTimer = window.setTimeout(() => window.dispatchEvent(new Event("resize")), 150);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(roTimer);
    };
  }, []);

  return <div ref={containerRef} className="absolute inset-0" />;
}
