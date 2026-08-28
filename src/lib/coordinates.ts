import type { GenomeLocation } from "../config";

/**
 * Coordinate parsing, normalization and formatting.
 *
 * Convention (documented, §27): GenomeLens uses **1-based inclusive**
 * coordinates internally, in the UI and in URLs — the convention UCSC
 * and Ensembl display. 0-based half-open systems (IGV.js feature
 * geometry, UCSC API track rows, BED) are converted at each boundary
 * and the two conventions are never mixed in display strings.
 */

export const MIN_SPAN = 1_000;

/** GRCh38 chromosome lengths (GenBank/UCSC) — used for validation */
export const CHROM_LENGTHS: Record<string, number> = {
  chr1: 248_956_422,
  chr2: 242_193_529,
  chr3: 198_295_559,
  chr4: 190_214_555,
  chr5: 181_538_259,
  chr6: 170_805_979,
  chr7: 159_345_973,
  chr8: 145_138_636,
  chr9: 138_394_717,
  chr10: 133_797_422,
  chr11: 135_086_622,
  chr12: 133_275_309,
  chr13: 114_364_328,
  chr14: 107_043_718,
  chr15: 101_991_189,
  chr16: 90_338_345,
  chr17: 83_257_441,
  chr18: 80_373_285,
  chr19: 58_617_616,
  chr20: 64_444_167,
  chr21: 46_709_983,
  chr22: 50_818_468,
  chrX: 156_040_895,
  chrY: 57_227_415,
  chrM: 16_569,
};

export type ParsedLocus =
  | { kind: "region"; chrom: string; start: number; end: number }
  | { kind: "position"; chrom: string; position: number }
  | { kind: "gene"; symbol: string }
  | { kind: "invalid"; input: string; reason: string };

export function normalizeChrom(raw: string): string | null {
  const core = raw.trim().toUpperCase().replace(/^CHR/, "");
  const c = core === "MT" ? "M" : core;
  const chrom = `chr${c}`;
  return CHROM_LENGTHS[chrom] ? chrom : null;
}

const REGION_RE =
  /^(chr)?([0-9XYM]+)\s*:\s*([\d,]+)\s*[-\u2013\u2014]\s*([\d,]+)$/i;
const POSITION_RE = /^(chr)?([0-9XYM]+)\s*:\s*([\d,]+)$/i;
const GENE_RE = /^[A-Za-z][A-Za-z0-9._-]*$/;

function toInt(raw: string): number {
  return Number(raw.replace(/,/g, ""));
}

/** deterministic classifier — never guesses on ambiguous input */
export function parseLocus(input: string): ParsedLocus {
  const q = input.trim();
  if (!q) return { kind: "invalid", input, reason: "Query is empty." };

  const region = q.match(REGION_RE);
  if (region) {
    const chrom = normalizeChrom(region[2]);
    if (!chrom)
      return {
        kind: "invalid",
        input,
        reason: `“${region[2]}” is not a valid GRCh38 chromosome.`,
      };
    const start = toInt(region[3]);
    const end = toInt(region[4]);
    if (!Number.isFinite(start) || !Number.isFinite(end))
      return { kind: "invalid", input, reason: "Coordinates are not valid numbers." };
    if (start < 1 || end > CHROM_LENGTHS[chrom])
      return {
        kind: "invalid",
        input,
        reason: "Coordinates are outside this chromosome's range.",
      };
    if (start > end)
      return { kind: "invalid", input, reason: "Start must be ≤ end." };
    return { kind: "region", chrom, start, end };
  }

  const position = q.match(POSITION_RE);
  if (position) {
    const chrom = normalizeChrom(position[2]);
    if (!chrom)
      return {
        kind: "invalid",
        input,
        reason: `“${position[2]}” is not a valid GRCh38 chromosome.`,
      };
    const pos = toInt(position[3]);
    if (!Number.isFinite(pos) || pos < 1 || pos > CHROM_LENGTHS[chrom])
      return { kind: "invalid", input, reason: "That position is not valid for GRCh38." };
    return { kind: "position", chrom, position: pos };
  }

  if (GENE_RE.test(q)) return { kind: "gene", symbol: q };

  if (q.includes(":"))
    return {
      kind: "invalid",
      input,
      reason: "That genomic coordinate is not valid for GRCh38.",
    };
  return { kind: "invalid", input, reason: "Unrecognized query." };
}

/* ——— construction helpers ——— */

export function clampRegion(loc: GenomeLocation): GenomeLocation {
  const len = CHROM_LENGTHS[loc.chrom];
  if (!len) return loc;
  let start = Math.max(1, Math.round(loc.start));
  let end = Math.min(len, Math.round(loc.end));
  if (end - start < MIN_SPAN) {
    const center = (start + end) / 2;
    start = Math.max(1, Math.round(center - MIN_SPAN / 2));
    end = Math.min(len, start + MIN_SPAN);
  }
  return { ...loc, start, end };
}

export function expandPosition(chrom: string, position: number): GenomeLocation {
  return clampRegion({
    assembly: "GRCh38",
    chrom,
    start: position - 1_000,
    end: position + 1_000,
  });
}

export function padGeneRegion(
  chrom: string,
  start: number,
  end: number,
  fraction = 0.3
): GenomeLocation {
  const len = end - start;
  const pad = Math.max(Math.round(len * fraction), 500);
  return clampRegion({ assembly: "GRCh38", chrom, start: start - pad, end: end + pad });
}

/* ——— formatting ——— */

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function formatSpan(bp: number): string {
  if (bp >= 1_000_000) {
    const v = bp / 1_000_000;
    return `${v >= 10 || Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)} Mb`;
  }
  if (bp >= 1_000) {
    const v = bp / 1_000;
    return `${v >= 10 || Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)} kb`;
  }
  return `${bp} bp`;
}

/** display form — en dash, thousands separators */
export function formatLocusDisplay(loc: GenomeLocation): string {
  return `${loc.chrom}:${formatInt(loc.start)}\u2013${formatInt(loc.end)}`;
}

/** copy-friendly form */
export function formatLocusCopy(loc: GenomeLocation): string {
  return `${loc.chrom}:${formatInt(loc.start)}-${formatInt(loc.end)}`;
}

/** locus string accepted by IGV.js (1-based inclusive) */
export function toIgvLocus(loc: GenomeLocation): string {
  return `${loc.chrom}:${loc.start}-${loc.end}`;
}

/** stable key for change detection */
export function normalizeLocusKey(loc: GenomeLocation): string {
  return `${loc.chrom}:${loc.start}-${loc.end}`;
}

export function strandLabel(strand: number | string | undefined): string {
  if (strand === -1 || strand === "-1" || strand === "-" || strand === "\u2212")
    return "Reverse (\u2212)";
  if (strand === 1 || strand === "1" || strand === "+") return "Forward (+)";
  return "Unknown";
}
