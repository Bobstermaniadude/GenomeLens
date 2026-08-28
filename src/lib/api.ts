import {
  TRACK_DATA_URLS,
  trackById,
  type ExpressionData,
  type ExpressionTissue,
  type GeneSearchResult,
  type TrackRuntimeState,
  type VariantSearchResult,
} from "../config";
import { CHROM_LENGTHS, normalizeChrom } from "./coordinates";

/**
 * Genome data service — the ONLY module that talks to external APIs.
 * Components never call fetch themselves; every source is behind a
 * typed function so providers can be swapped without touching UI.
 *
 * Each source: documented endpoint, GRCh38-only where assembly applies,
 * tolerant parsing (drift → honest "unavailable", never a crash).
 */

/* ——— dev-only performance instrumentation (window.__genomelensPerf) ——— */

interface PerfEntry {
  op: string;
  ms: number;
  at: number;
}
const perfLog: PerfEntry[] = [];
const isDev =
  (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV !== false;

export function perfStart(op: string): () => void {
  const t0 = performance.now();
  return () => {
    const entry = { op, ms: Math.round(performance.now() - t0), at: Date.now() };
    perfLog.push(entry);
    if (perfLog.length > 100) perfLog.shift();
    if (isDev) console.debug(`[genomelens:perf] ${op}: ${entry.ms} ms`);
  };
}

if (typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__genomelensPerf = {
    report: () => perfLog.slice(),
    clear: () => perfLog.splice(0),
  };
}

/* ——— gene search · MyGene.info (Su Lab) — GRCh38 only ——— */

export const GENE_SEARCH_SOURCE = "MyGene.info · GRCh38 (NCBI/Ensembl)";

export class GeneSourceUnavailableError extends Error {
  constructor() {
    super("Gene data source unavailable");
    this.name = "GeneSourceUnavailableError";
  }
}

interface MyGenePos {
  chr: string;
  start: number;
  end: number;
  strand?: number;
}

interface MyGeneHit {
  _id?: string;
  symbol?: string;
  name?: string;
  ensembl?: { gene?: string } | { gene?: string }[];
  genomic_pos_hg38?: MyGenePos | MyGenePos[];
}

/** pure parser — unit tested */
export function parseMyGeneResponse(json: {
  hits?: MyGeneHit[];
}): GeneSearchResult[] {
  const out: GeneSearchResult[] = [];
  for (const hit of json.hits ?? []) {
    if (!hit.symbol) continue;
    const positions = Array.isArray(hit.genomic_pos_hg38)
      ? hit.genomic_pos_hg38
      : hit.genomic_pos_hg38
        ? [hit.genomic_pos_hg38]
        : [];
    const pos = positions.find((p) => normalizeChrom(String(p.chr)) !== null);
    if (!pos) continue; // no GRCh38 coordinates → skipped, never lifted over
    const chrom = normalizeChrom(String(pos.chr))!;
    const start = Number(pos.start);
    const end = Number(pos.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (start < 1 || end > CHROM_LENGTHS[chrom] || start > end) continue;

    const e = hit.ensembl;
    const first = Array.isArray(e) ? e[0] : e;
    const ensemblId =
      typeof first?.gene === "string" && first.gene.startsWith("ENSG")
        ? first.gene
        : undefined;

    out.push({
      id: hit._id ?? hit.symbol,
      symbol: hit.symbol,
      name: hit.name,
      chrom,
      start,
      end,
      strand: Number(pos.strand ?? 1),
      ensemblId,
      source: GENE_SEARCH_SOURCE,
    });
  }
  return out;
}

const geneCache = new Map<string, GeneSearchResult[]>();
const geneInflight = new Map<string, Promise<GeneSearchResult[]>>();

export function searchGenes(
  query: string,
  signal?: AbortSignal
): Promise<GeneSearchResult[]> {
  const key = query.trim().toLowerCase();
  if (!key) return Promise.resolve([]);
  const cached = geneCache.get(key);
  if (cached) return Promise.resolve(cached);
  const inflight = geneInflight.get(key);
  if (inflight) return inflight;

  const url =
    `https://mygene.info/v3/query?q=${encodeURIComponent(query)}` +
    `&species=human&fields=symbol,name,genomic_pos_hg38,ensembl.gene&size=8`;

  const request = (async () => {
    const endPerf = perfStart(`gene search "${key}"`);
    let res: Response;
    try {
      res = await fetch(url, { signal, headers: { Accept: "application/json" } });
    } catch (err) {
      if ((err as Error)?.name === "AbortError") throw err;
      throw new GeneSourceUnavailableError();
    }
    if (!res.ok) throw new GeneSourceUnavailableError();
    const json = (await res.json()) as { hits?: MyGeneHit[] };
    const results = parseMyGeneResponse(json);
    geneCache.set(key, results);
    endPerf();
    return results;
  })();

  geneInflight.set(key, request);
  request.finally(() => geneInflight.delete(key));
  return request;
}

/* ——— variant (rsID) search · MyVariant.info — hg38 only ——— */

export const VARIANT_SEARCH_SOURCE = "MyVariant.info · GRCh38";

export function isRsId(query: string): boolean {
  return /^rs\d+$/i.test(query.trim());
}

interface MyVariantDoc {
  _id?: string;
  dbsnp?: { rsid?: string };
  hg38?: { chr?: string | number; start?: number; end?: number };
}

/** pure parser — unit tested */
export function parseVariantDocs(docs: MyVariantDoc[]): VariantSearchResult[] {
  const out: VariantSearchResult[] = [];
  for (const doc of docs) {
    const rsId =
      doc.dbsnp?.rsid ?? (isRsId(doc._id ?? "") ? doc._id : undefined);
    if (!rsId || !doc.hg38) continue;
    const chrom = normalizeChrom(String(doc.hg38.chr));
    if (!chrom) continue;
    const start = Number(doc.hg38.start);
    const end = Number(doc.hg38.end ?? doc.hg38.start);
    if (!Number.isFinite(start) || start < 1 || end > CHROM_LENGTHS[chrom]) continue;
    out.push({
      id: rsId,
      rsId,
      chrom,
      start,
      end: Math.max(end, start),
      source: VARIANT_SEARCH_SOURCE,
    });
  }
  return out;
}

export async function searchVariant(
  rsId: string,
  signal?: AbortSignal
): Promise<VariantSearchResult | null> {
  const url =
    `https://myvariant.info/v3/query?q=${encodeURIComponent(rsId)}` +
    `&fields=dbsnp.rsid,hg38&species=human&size=3`;
  let res: Response;
  try {
    res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    return null;
  }
  if (!res.ok) return null;
  try {
    const json = (await res.json()) as { hits?: MyVariantDoc[] };
    return parseVariantDocs(json.hits ?? [])[0] ?? null;
  } catch {
    return null;
  }
}

/* ——— GTEx expression · Open Targets GraphQL ——— */

export const GTEX_SOURCE = "GTEx";
export const GTEX_VIA = "via Open Targets Platform API";
const OT_GRAPHQL = "https://api.platform.opentargets.org/api/v4/graphql";

export class ExpressionUnavailableError extends Error {
  constructor() {
    super("Expression data unavailable");
    this.name = "ExpressionUnavailableError";
  }
}

/**
 * Current schema (data version 26.06+): per-biosample TPM summary stats.
 *   target.baselineExpression(page){ rows{ tissueBiosample{ biosampleName }
 *     median min q1 q3 max unit datasourceId } }
 * (The retired `expressions{ tissues{ rna } }` shape returns [] and must
 * not be used.) GTEx rows are preferred over single-cell sources when
 * the datasourceId field is present.
 */
interface OtBaselineRow {
  tissueBiosample?: { biosampleName?: unknown };
  median?: unknown;
  unit?: unknown;
  datasourceId?: unknown;
}

/** tolerant extractor — unit tested */
export function extractTissues(payload: unknown): ExpressionTissue[] {
  const rows: OtBaselineRow[] = [];
  const visit = (node: unknown, depth: number) => {
    if (depth > 6 || node === null || node === undefined) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if (obj.tissueBiosample && "median" in obj) {
      rows.push(obj as unknown as OtBaselineRow);
      return;
    }
    for (const key of Object.keys(obj)) visit(obj[key], depth + 1);
  };
  visit(payload, 0);

  const parsed: (ExpressionTissue & { ds: string })[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const name = row.tissueBiosample?.biosampleName;
    const value = Number(row.median);
    if (typeof name !== "string" || !Number.isFinite(value)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    parsed.push({
      tissue: name,
      value,
      unit: typeof row.unit === "string" && row.unit ? row.unit : "TPM",
      ds: typeof row.datasourceId === "string" ? row.datasourceId.toLowerCase() : "",
    });
  }
  const gtex = parsed.filter((t) => t.ds.includes("gtex"));
  const chosen = gtex.length > 0 ? gtex : parsed;
  return chosen.map(({ tissue, value, unit }) => ({ tissue, value, unit }));
}

export async function resolveEnsemblId(
  symbol: string,
  signal?: AbortSignal
): Promise<string | null> {
  const query = `{ search(queryString:${JSON.stringify(symbol)}, entityNames:["target"], size:1) { hits { id } } }`;
  try {
    const res = await fetch(`${OT_GRAPHQL}?query=${encodeURIComponent(query)}`, {
      signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: { search?: { hits?: { id?: unknown }[] } };
    };
    const id = json.data?.search?.hits?.[0]?.id;
    return typeof id === "string" && id.startsWith("ENSG") ? id : null;
  } catch {
    return null;
  }
}

const exprCache = new Map<string, ExpressionData>();

export async function getGeneExpression(
  symbol: string,
  ensemblId?: string
): Promise<ExpressionData> {
  const key = `${symbol.toUpperCase()}${ensemblId ? `:${ensemblId}` : ""}`;
  const hit = exprCache.get(key);
  if (hit) return hit;

  let ensg = ensemblId ?? null;
  if (!ensg) ensg = await resolveEnsemblId(symbol);
  if (!ensg) throw new ExpressionUnavailableError();

  const query =
    `{ target(ensemblId:${JSON.stringify(ensg)}) { approvedSymbol ` +
    `baselineExpression(page: { index: 0, size: 300 }) { rows { ` +
    `tissueBiosample { biosampleId biosampleName } ` +
    `median unit datasourceId } } } }`;

  const endPerf = perfStart(`GTEx expression ${symbol}`);
  let res: Response;
  try {
    res = await fetch(`${OT_GRAPHQL}?query=${encodeURIComponent(query)}`, {
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new ExpressionUnavailableError();
  }
  if (!res.ok) throw new ExpressionUnavailableError();

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new ExpressionUnavailableError();
  }
  endPerf();

  const tissues = extractTissues(json);
  if (tissues.length === 0) throw new ExpressionUnavailableError();

  const data: ExpressionData = {
    ensemblId: ensg,
    symbol,
    metric: "median TPM",
    source: GTEX_SOURCE,
    release: GTEX_VIA,
    tissues: tissues.sort((a, b) => b.value - a.value),
  };
  exprCache.set(key, data);
  return data;
}

/* ——— region records · UCSC REST (correct parameter format) ——— */

export interface RegionRecord {
  source: string;
  id: string;
  chrom: string;
  start: number; // 1-based inclusive
  end: number;
  type: string;
  detail: string;
}

export interface RecordsResult {
  records: RegionRecord[];
  truncated: boolean;
  failedSources: string[];
  accessedAt: string;
}

export class RecordsUnavailableError extends Error {
  constructor() {
    super("Region records unavailable");
    this.name = "RecordsUnavailableError";
  }
}

export const RECORD_REGION_LIMIT = 2_000_000;
export const RECORD_CAP = 500;

const UCSC = "https://api.genome.ucsc.edu";

/** pure normalizer — unit tested */
export function normalizeRecord(
  source: string,
  row: Record<string, unknown>,
  typeName: string
): RegionRecord | null {
  const chrom = typeof row.chrom === "string" ? row.chrom : null;
  const startRaw = Number(row.chromStart ?? row.txStart);
  const endRaw = Number(row.chromEnd ?? row.txEnd);
  if (!chrom || !Number.isFinite(startRaw) || !Number.isFinite(endRaw)) return null;

  const id =
    (typeof row.name2 === "string" && row.name2) ||
    (typeof row.name === "string" && row.name) ||
    (typeof row.rsId === "string" && row.rsId) ||
    "";
  const detail =
    (typeof row.geneName === "string" && row.geneName) ||
    (typeof row.clinicalSignificance === "string" && row.clinicalSignificance) ||
    (typeof row.alleles === "string" && row.alleles) ||
    (typeof row.type === "string" && row.type) ||
    "";

  return {
    source,
    id: id || `${chrom}:${startRaw + 1}`,
    chrom,
    start: startRaw + 1, // UCSC 0-based half-open → 1-based inclusive
    end: endRaw,
    type: typeName,
    detail,
  };
}

/**
 * UCSC `/getData/track` takes chrom=/start=/end= (NOT a `region`
 * param — that is rejected). The gene track has candidate names;
 * dbSNP/ClinVar names are stable.
 */
const RECORD_SOURCES: {
  candidates: { track: string; label: string }[];
  type: string;
}[] = [
  {
    candidates: [
      { track: "gencodeV48", label: "GENCODE" },
      { track: "gencodeV47", label: "GENCODE" },
      { track: "ncbiRefSeq", label: "NCBI RefSeq" },
    ],
    type: "gene/transcript",
  },
  { candidates: [{ track: "snp151", label: "dbSNP" }], type: "variant" },
  { candidates: [{ track: "clinvarMain", label: "ClinVar" }], type: "clinical variant" },
];

async function querySource(
  candidates: { track: string; label: string }[],
  chrom: string,
  start: number,
  end: number,
  signal: AbortSignal
): Promise<{ source: string; rows: Record<string, unknown>[] }> {
  for (const c of candidates) {
    const url =
      `${UCSC}/getData/track?genome=hg38;track=${c.track}` +
      `;chrom=${chrom};start=${start - 1};end=${end}` +
      `;maxItemsOutput=${RECORD_CAP}`;
    try {
      const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
      if (!res.ok) continue;
      let json: Record<string, unknown>;
      try {
        json = (await res.json()) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (typeof json.error === "string") continue;
      const arr = json[c.track];
      if (Array.isArray(arr)) return { source: c.label, rows: arr as Record<string, unknown>[] };
    } catch (err) {
      if ((err as Error)?.name === "AbortError") throw err;
    }
  }
  throw new RecordsUnavailableError();
}

export async function fetchRegionRecords(
  chrom: string,
  start: number,
  end: number,
  signal?: AbortSignal
): Promise<RecordsResult> {
  if (end - start > RECORD_REGION_LIMIT) throw new RecordsUnavailableError();
  const controller = signal ? null : new AbortController();
  const sig = signal ?? controller!.signal;

  const settled = await Promise.allSettled(
    RECORD_SOURCES.map((s) => querySource(s.candidates, chrom, start, end, sig))
  );

  const records: RegionRecord[] = [];
  const failedSources: string[] = [];
  let truncated = false;

  settled.forEach((res, i) => {
    const meta = RECORD_SOURCES[i];
    if (res.status !== "fulfilled") {
      failedSources.push(meta.candidates[meta.candidates.length - 1].label);
      return;
    }
    for (const row of res.value.rows) {
      const rec = normalizeRecord(res.value.source, row, meta.type);
      if (rec) {
        if (records.length < RECORD_CAP * RECORD_SOURCES.length) records.push(rec);
        else truncated = true;
      }
    }
  });

  records.sort((a, b) => a.start - b.start || a.source.localeCompare(b.source));
  return {
    records,
    truncated,
    failedSources,
    accessedAt: new Date().toISOString().slice(0, 10),
  };
}

/* ——— assembly conversion · Ensembl REST /map ——— */

export type LiftStatus = "converted" | "partial" | "failed";

export interface LiftResult {
  inputChrom: string;
  inputStart: number;
  inputEnd: number;
  outputChrom?: string;
  outputStart?: number;
  outputEnd?: number;
  status: LiftStatus;
  note?: string;
  resource: string;
}

export class LiftOverUnavailableError extends Error {
  constructor() {
    super("Coordinate conversion unavailable");
    this.name = "LiftOverUnavailableError";
  }
}

export function assemblyLabel(db: "hg38" | "hg19"): string {
  return db === "hg38" ? "GRCh38 / hg38" : "GRCh37 / hg19";
}

function toEnsemblChrom(chrom: string): string {
  return chrom.replace(/^chr/, "");
}
function fromEnsemblChrom(region: string): string {
  const core = region.toUpperCase();
  return core === "MT" ? "chrM" : `chr${core}`;
}

/**
 * UCSC's REST API has NO /liftOver endpoint (verified against its own
 * docs: only /findGenome, /list/*, /getData/*, /search exist). The
 * authoritative CORS-enabled converter is Ensembl REST `/map`, which
 * applies the same assembly mapping. Ensembl coordinates are 1-based
 * inclusive — the same convention as GenomeLens, so no offset math.
 */
export async function liftOver(
  chrom: string,
  start: number,
  end: number,
  direction: "toHg19" | "toHg38",
  signal?: AbortSignal
): Promise<LiftResult> {
  const fromAsm = direction === "toHg19" ? "GRCh38" : "GRCh37";
  const toAsm = direction === "toHg19" ? "GRCh37" : "GRCh38";
  const resource = `Ensembl assembly converter · ${fromAsm} → ${toAsm}`;
  const region = `${toEnsemblChrom(chrom)}:${start}..${end}`;

  let res: Response;
  try {
    res = await fetch(
      `https://rest.ensembl.org/map/human/${fromAsm}/${region}/${toAsm}?content-type=application/json`,
      { signal, headers: { Accept: "application/json" } }
    );
  } catch {
    throw new LiftOverUnavailableError(); // network / CORS / DNS
  }
  if (!res.ok) throw new LiftOverUnavailableError(); // HTTP error

  let json: EnsemblMapResponse;
  try {
    json = (await res.json()) as EnsemblMapResponse;
  } catch {
    throw new LiftOverUnavailableError(); // non-JSON body
  }

  return interpretLiftResponse(json, chrom, start, end, toAsm, resource);
}

export interface EnsemblMapResponse {
  mappings?: {
    mapped?: {
      seq_region_name?: string;
      start?: number;
      end?: number;
      strand?: number;
      coord_system?: string;
      assembly?: string;
    };
  }[];
  error?: string;
}

/**
 * Pure interpretation of an Ensembl `/map` response — unit tested.
 * Distinguishes: no mapping (failed), one segment (converted), and a
 * region split across several segments (partial).
 */
export function interpretLiftResponse(
  json: EnsemblMapResponse,
  chrom: string,
  start: number,
  end: number,
  toAsm: "GRCh38" | "GRCh37",
  resource: string
): LiftResult {
  const mappings = (json.mappings ?? [])
    .map((m) => m.mapped)
    .filter(
      (m): m is NonNullable<NonNullable<EnsemblMapResponse["mappings"]>[number]["mapped"]> =>
        !!m &&
        typeof m.seq_region_name === "string" &&
        Number.isFinite(m.start) &&
        Number.isFinite(m.end)
    );

  if (mappings.length === 0) {
    return {
      inputChrom: chrom,
      inputStart: start,
      inputEnd: end,
      status: "failed",
      note: `This region could not be mapped to ${assemblyLabel(toAsm === "GRCh38" ? "hg38" : "hg19")}.`,
      resource,
    };
  }

  const first = mappings[0];
  const converted: LiftResult = {
    inputChrom: chrom,
    inputStart: start,
    inputEnd: end,
    outputChrom: fromEnsemblChrom(first.seq_region_name as string),
    outputStart: first.start,
    outputEnd: first.end,
    status: mappings.length === 1 ? "converted" : "partial",
    resource,
  };
  if (mappings.length > 1) {
    converted.note = `The region maps to ${mappings.length} segments in ${toAsm}; the first is shown.`;
  }
  return converted;
}

/* ——— track source verification (background; never gates the viewer) ——— */

const trackProbeCache = new Map<string, Promise<TrackRuntimeState>>();

async function urlReachable(url: string): Promise<boolean> {
  /* CORS range GET — same request style IGV makes. A completed response
     is a VERDICT; only a thrown request falls through to weaker probes. */
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-15" },
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    void res.body?.cancel().catch(() => undefined);
    return res.ok || res.status === 206 || res.status === 405;
  } catch {
    /* fall through */
  }
  try {
    const res = await fetch(url, { method: "HEAD" });
    return res.ok || res.status === 206 || res.status === 405;
  } catch {
    /* fall through */
  }
  /* last resort: opaque request proves the host answered */
  try {
    const res = await fetch(url, { method: "GET", mode: "no-cors" });
    void res.body?.cancel().catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * The probe SELECTS a healthy candidate URL; it never gates rendering.
 * A failed probe leaves the track "validating" (IGV still attempts the
 * first candidate; only IGV's own error verdict marks it unavailable).
 */
export function getTrackRuntime(trackId: string): Promise<TrackRuntimeState> {
  const def = trackById(trackId);
  if (def && def.kind !== "igv") return Promise.resolve({ status: "ready" });
  const cached = trackProbeCache.get(trackId);
  if (cached) return cached;

  const p = (async () => {
    for (const url of TRACK_DATA_URLS[trackId] ?? []) {
      if (await urlReachable(url)) return { status: "ready" as const, url };
    }
    return {
      status: "validating" as const,
      note: "Source unverified — the viewer still attempts to load it.",
    };
  })();
  trackProbeCache.set(trackId, p);
  return p;
}

export function retryTrackProbe(trackId: string): Promise<TrackRuntimeState> {
  trackProbeCache.delete(trackId);
  return getTrackRuntime(trackId);
}
