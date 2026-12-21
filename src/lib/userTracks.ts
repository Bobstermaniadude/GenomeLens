import {
  FORMATS,
  type FormatSpec,
  type UserTrack,
  type UserTrackFormat,
} from "../config";

/**
 * User-data handling (Phase 5). Local files stay in the browser —
 * they become IGV File-based tracks and are never uploaded, persisted
 * or put in shareable URLs. Only remote http(s) track *config*
 * survives a reload (localStorage), never file contents or paths.
 */

export function formatSpec(id: UserTrackFormat): FormatSpec {
  return FORMATS.find((f) => f.id === id)!;
}

/* ——— format detection: magic bytes first, then text, then name ——— */

const BAM_MAGIC = [0x42, 0x41, 0x4d, 0x01]; // "BAM\1"
const CRAM_MAGIC = [0x43, 0x52, 0x41, 0x4d]; // "CRAM"
const BIGWIG_MAGIC_LE = [0x26, 0xfc, 0x8f, 0x88];
const BIGWIG_MAGIC_BE = [0x88, 0x8f, 0xfc, 0x26];

function startsWith(head: Uint8Array, magic: number[]): boolean {
  if (head.length < magic.length) return false;
  return magic.every((b, i) => head[i] === b);
}

/** pure, unit tested — extension alone is never trusted over content */
export function detectFormat(
  fileName: string,
  head?: Uint8Array
): UserTrackFormat | null {
  if (head && head.length >= 4) {
    if (startsWith(head, BAM_MAGIC)) return "bam";
    if (startsWith(head, CRAM_MAGIC)) return "cram";
    if (startsWith(head, BIGWIG_MAGIC_LE) || startsWith(head, BIGWIG_MAGIC_BE))
      return "bigwig";
  }
  if (head && head.length > 0) {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(head.slice(0, 2048));
    const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
    if (/^##fileformat=VCF/i.test(firstLine)) return "vcf";
    const dataLines = text
      .split(/\r?\n/)
      .filter(
        (l) => l && !l.startsWith("#") && !l.startsWith("track") && !l.startsWith("browser")
      );
    if (dataLines.some((l) => /^(chr)?[\w.]+\t\d+\t\d+/.test(l))) return "bed";
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".vcf.gz")) return "vcf";
  for (const spec of FORMATS) {
    if (spec.extensions.some((ext) => lower.endsWith(`.${ext}`))) return spec.id;
  }
  return null;
}

/* ——— assembly sniffing (text formats only; honest "unknown") ——— */

export type AssemblyVerdict = "GRCh38" | "GRCh37" | "unknown";

/** pure, unit tested */
export function sniffAssemblyFromText(text: string): AssemblyVerdict {
  const ref = text.match(/##reference=(\S+)/i)?.[1] ?? "";
  const hay = `${ref}\n${text.slice(0, 100_000)}`;
  if (/GRCh38|hg38/i.test(hay)) return "GRCh38";
  if (/GRCh37|hg19|\bb37\b/i.test(hay)) return "GRCh37";
  return "unknown";
}

export async function sniffAssemblyFromFile(
  file: File,
  format: UserTrackFormat
): Promise<AssemblyVerdict> {
  if (format !== "bed" && format !== "vcf") return "unknown";
  try {
    const text = await file.slice(0, 262_144).text();
    return sniffAssemblyFromText(text);
  } catch {
    return "unknown";
  }
}

/* ——— remote URL validation (untrusted input, §29) ——— */

export function validateRemoteUrl(
  raw: string
): { ok: true; url: string } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "Enter a URL." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "That is not a valid URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "Only http(s) URLs are accepted." };
  }
  return { ok: true, url: parsed.toString() };
}

export function formatFromUrl(url: string): UserTrackFormat | null {
  try {
    const path = new URL(url, "https://placeholder.invalid").pathname;
    return detectFormat(path.split("/").pop() ?? "");
  } catch {
    return null;
  }
}

/* ——— naming / ids ——— */

export function defaultTrackName(fileName: string): string {
  return (
    fileName.replace(/\.(vcf\.gz|bed|vcf|bw|bigwig|bam|cram)$/i, "").trim() || fileName
  );
}

export function makeUserTrackId(): string {
  return `u-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** namespaced so user track ids can never collide with registry tracks */
export const igvTrackId = (track: UserTrack): string => `user:${track.id}`;

export function requiredIndexExt(format: UserTrackFormat): string | undefined {
  return formatSpec(format).indexExt;
}

/* ——— IGV config per user track (format-appropriate rendering) ——— */

export function userTrackIgvConfig(track: UserTrack): Record<string, unknown> {
  const spec = formatSpec(track.format);
  const base: Record<string, unknown> = {
    id: igvTrackId(track),
    name: track.name,
    /* IGV.js reads local File objects directly; remote tracks use URLs */
    url: track.origin === "local" ? track.file : track.url,
    format: spec.igvFormat,
    color: spec.color,
    order: 100, // below every public track — "Your data" sits last
    removable: false,
    sourceType: track.origin === "local" ? "file" : "url",
  };
  const index = track.origin === "local" ? track.indexFile : track.indexUrl;
  if (index) base.indexURL = index;

  switch (track.format) {
    case "bed":
      return { ...base, displayMode: "EXPANDED", height: 60 };
    case "vcf":
      return { ...base, displayMode: "EXPANDED", height: 60 };
    case "bigwig":
      return { ...base, autoscale: true, height: 75, windowFunction: "mean" };
    case "bam":
    case "cram":
      return { ...base, displayMode: "SQUISHED", height: 250, showSoftClipped: true };
  }
}

/* ——— session persistence (remote config only) ——— */

const STORAGE_KEY = "genomelens.userTracks.v1";

/** pure, unit tested: only remote http(s) tracks survive a reload */
export function filterPersistable(list: UserTrack[]): UserTrack[] {
  return list.filter(
    (t) => t.origin === "remote" && typeof t.url === "string" && /^https?:\/\//.test(t.url)
  );
}

export function saveUserTracks(list: UserTrack[]): void {
  try {
    /* File objects and local paths never reach storage */
    const serializable = filterPersistable(list).map((t) => ({
      id: t.id,
      name: t.name,
      originalFileName: t.originalFileName,
      format: t.format,
      assembly: t.assembly,
      origin: t.origin,
      url: t.url,
      indexUrl: t.indexUrl,
      visible: t.visible,
      addedAt: t.addedAt,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    /* storage full or blocked — session-only behavior remains correct */
  }
}

export function loadUserTracks(): UserTrack[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UserTrack[];
    return filterPersistable(Array.isArray(parsed) ? parsed : []).filter(
      (t) =>
        typeof t.id === "string" &&
        typeof t.name === "string" &&
        FORMATS.some((f) => f.id === t.format) &&
        t.assembly === "GRCh38"
    );
  } catch {
    return [];
  }
}
