import {
  DEFAULT_VISIBILITY,
  INVESTIGATION_MODES,
  TRACKS,
  type AssemblyId,
  type GenomeLocation,
  type InvestigationModeId,
  type TrackVisibility,
} from "../config";
import { clampRegion, normalizeChrom } from "./coordinates";

/**
 * URL ⇄ application state.
 *
 * Format: #/genome/GRCh38/chr17:7661779-7687546?tracks=gencode,dbsnp&mode=regulation
 *
 * - `tracks` is emitted ONLY when visibility differs from defaults,
 *   keeping URLs short; Phase-2-era locus-only URLs restore to the
 *   default track set (backward compatible).
 * - Unknown track ids / modes in a URL are ignored, never fatal.
 * - User-track state is intentionally NOT encoded: local file handles
 *   cannot be shared, and remote URLs may be private (§28).
 */

const HASH_ROUTE_RE = /^#\/genome\/([A-Za-z0-9]+)\/([^?]+)(?:\?(.+))?$/;
const KNOWN_TRACK_IDS = new Set(TRACKS.map((t) => t.id));
const KNOWN_MODES = new Set(INVESTIGATION_MODES.map((m) => m.id as string));

export interface UrlGenomeState {
  location: GenomeLocation;
  tracks?: TrackVisibility;
  mode?: InvestigationModeId;
}

export function locationToHash(loc: GenomeLocation): string {
  return `#/genome/${loc.assembly}/${loc.chrom}:${loc.start}-${loc.end}`;
}

export function stateToHash(
  loc: GenomeLocation,
  tracks?: TrackVisibility,
  mode?: InvestigationModeId
): string {
  const params: string[] = [];
  if (tracks) {
    const differs = TRACKS.some(
      (t) => Boolean(tracks[t.id]) !== Boolean(DEFAULT_VISIBILITY[t.id])
    );
    if (differs) {
      params.push(`tracks=${TRACKS.filter((t) => tracks[t.id]).map((t) => t.id).join(",")}`);
    }
  }
  if (mode && mode !== "gene") params.push(`mode=${mode}`);
  const base = locationToHash(loc);
  return params.length ? `${base}?${params.join("&")}` : base;
}

export function parseHash(hash: string): UrlGenomeState | null {
  const m = hash.match(HASH_ROUTE_RE);
  if (!m) return null;

  const assembly = m[1] as AssemblyId;
  if (assembly !== "GRCh38") return null; // never silently accept other assemblies

  const l = m[2].match(/^(chr[0-9XYM]+):(\d+)-(\d+)$/i);
  if (!l) return null;
  const chrom = normalizeChrom(l[1]);
  if (!chrom) return null;
  const start = Number(l[2]);
  const end = Number(l[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start < 1 || end <= start) return null;

  const state: UrlGenomeState = {
    location: clampRegion({ assembly: "GRCh38", chrom, start, end }),
  };

  if (m[3]) {
    for (const pair of m[3].split("&")) {
      const [key, raw] = pair.split("=");
      if (!raw) continue;
      if (key === "tracks") {
        const ids = raw
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter((id) => KNOWN_TRACK_IDS.has(id));
        state.tracks = Object.fromEntries(
          TRACKS.map((t) => [t.id, ids.includes(t.id)])
        );
      } else if (key === "mode" && KNOWN_MODES.has(raw)) {
        state.mode = raw as InvestigationModeId;
      }
    }
  }
  return state;
}

export function readStateFromUrl(): UrlGenomeState | null {
  if (typeof window === "undefined") return null;
  return parseHash(window.location.hash);
}

export function pushState(
  loc: GenomeLocation,
  tracks?: TrackVisibility,
  mode?: InvestigationModeId
): void {
  window.history.pushState(null, "", stateToHash(loc, tracks, mode));
}

export function replaceState(
  loc: GenomeLocation,
  tracks?: TrackVisibility,
  mode?: InvestigationModeId
): void {
  window.history.replaceState(null, "", stateToHash(loc, tracks, mode));
}
