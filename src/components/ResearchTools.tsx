import { useCallback, useEffect, useMemo, useState } from "react";
import {
  GENOME_ASSEMBLY,
  TRACKS,
  INVESTIGATION_MODES,
  type GenomeLocation,
  type InvestigationModeId,
  type TrackVisibility,
  type UserTrack,
} from "../config";
import {
  fetchRegionRecords,
  liftOver,
  perfStart,
  assemblyLabel,
  type LiftResult,
  type RecordsResult,
  RECORD_REGION_LIMIT,
} from "../lib/api";
import {
  formatInt,
  formatLocusDisplay,
  formatSpan,
} from "../lib/coordinates";
import { getSequenceService, hasSequenceService } from "./GenomeViewer";
import {
  reverseComplement,
  sequenceStats,
  toFasta,
  foldSequence,
} from "../lib/sequence";
import {
  CheckIcon,
  DownloadIcon,
  DnaIcon,
  ShareIcon,
  SwapIcon,
  TableIcon,
  XIcon,
} from "./icons";
import { Badge, Caption, IconButton, ErrorState, LoadingState, copyText, downloadText, sanitizeFilename } from "./ui";

export type ToolId = "share" | "sequence" | "records" | "liftover";

const TOOL_TABS: { id: ToolId; label: string; icon: (p: { size?: number }) => React.ReactElement }[] = [
  { id: "share", label: "Share", icon: ShareIcon },
  { id: "sequence", label: "Sequence", icon: DnaIcon },
  { id: "records", label: "Records", icon: TableIcon },
  { id: "liftover", label: "LiftOver", icon: SwapIcon },
];

const MAX_SEQUENCE_BP = 10_000;

export function ResearchToolsPanel({
  open,
  tool,
  location,
  tracks,
  mode,
  userTracks,
  onToolChange,
  onClose,
}: {
  open: boolean;
  tool: ToolId;
  location: GenomeLocation;
  tracks: TrackVisibility;
  mode: InvestigationModeId;
  userTracks: UserTrack[];
  onToolChange: (t: ToolId) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <aside
      role="dialog"
      aria-label="Research tools"
      className="anim-panel fixed inset-y-0 right-0 z-40 flex w-[400px] max-w-[94vw] flex-col border-l border-line2 bg-panel shadow-[-12px_0_28px_-20px_rgba(22,28,35,0.45)]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-line px-3 py-2">
        <div className="flex gap-1" role="tablist" aria-label="Research tools">
          {TOOL_TABS.map((t) => {
            const I = t.icon;
            const selected = tool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onToolChange(t.id)}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-[12px] font-semibold transition-colors duration-100 ${
                  selected
                    ? "border-accent bg-accent-soft text-accent-deep"
                    : "border-line2 bg-panel text-ink2 hover:bg-panel2"
                }`}
              >
                <I size={12} />
                {t.label}
              </button>
            );
          })}
        </div>
        <IconButton label="Close tools" onClick={onClose}>
          <XIcon size={13} />
        </IconButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {tool === "share" ? (
          <ShareTool location={location} tracks={tracks} mode={mode} userTracks={userTracks} />
        ) : null}
        {tool === "sequence" ? <SequenceTool location={location} /> : null}
        {tool === "records" ? <RecordsTool location={location} /> : null}
        {tool === "liftover" ? <LiftOverTool location={location} /> : null}
      </div>
    </aside>
  );
}

/* ——— Share / View summary ——— */

function ShareTool({
  location,
  tracks,
  mode,
  userTracks,
}: {
  location: GenomeLocation;
  tracks: TrackVisibility;
  mode: InvestigationModeId;
  userTracks: UserTrack[];
}) {
  const [copied, setCopied] = useState(false);
  const url = typeof window !== "undefined" ? window.location.href : "";
  const activeTracks = TRACKS.filter((t) => tracks[t.id]);
  const modeLabel = INVESTIGATION_MODES.find((m) => m.id === mode)?.label ?? mode;

  const copy = async () => {
    if (await copyText(url)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <Caption>Share this view</Caption>
        <p className="mt-1.5 text-[11.5px] leading-snug text-ink2">
          The link encodes assembly, region, active tracks and investigation mode — opening it
          reproduces exactly what you see. Local user files are not included (they live only in
          your browser).
        </p>
        <button
          type="button"
          onClick={copy}
          className={`mt-2 inline-flex items-center gap-1.5 border px-2.5 py-[5px] font-mono text-[11px] transition-colors duration-100 ${
            copied
              ? "border-good/50 bg-good/10 text-good"
              : "border-line2 bg-panel text-ink2 hover:border-accent hover:text-accent-deep"
          }`}
        >
          {copied ? <CheckIcon size={12} /> : null}
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>

      <div className="border border-line bg-panel2/50">
        <div className="border-b border-line px-3 py-2">
          <Caption>Current view</Caption>
        </div>
        <dl className="px-3 py-2">
          {[
            { k: "Region", v: formatLocusDisplay(location), mono: true },
            { k: "Assembly", v: `${GENOME_ASSEMBLY.id} / ${GENOME_ASSEMBLY.alias}`, mono: true },
            { k: "Mode", v: modeLabel },
            { k: "Active tracks", v: `${activeTracks.length}` },
            { k: "Your data", v: `${userTracks.length} track${userTracks.length === 1 ? "" : "s"}` },
          ].map((row) => (
            <div key={row.k} className="flex gap-3 border-b border-line/60 py-1.5 last:border-b-0">
              <dt className="w-[92px] shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] leading-[1.7] text-faint">
                {row.k}
              </dt>
              <dd className={`min-w-0 flex-1 text-[12.5px] text-ink ${row.mono ? "tnum font-mono text-[12px]" : ""}`}>
                {row.v}
              </dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2">
          {activeTracks.map((t) => (
            <Badge key={t.id} tone="neutral">{t.name}</Badge>
          ))}
        </div>
      </div>

      <div>
        <Caption>Sources</Caption>
        <p className="mt-1.5 text-[11px] leading-relaxed text-mute">
          {activeTracks.map((t) => `${t.name}: ${t.source}${t.version ? ` (${t.version})` : ""}`).join(" · ")}
          {" · accessed "}
          {new Date().toISOString().slice(0, 10)}
        </p>
      </div>
    </div>
  );
}

/* ——— Sequence ——— */

function SequenceTool({ location }: { location: GenomeLocation }) {
  const span = location.end - location.start;
  const tooLarge = span > MAX_SEQUENCE_BP;
  const noService = !hasSequenceService();

  const [seq, setSeq] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [showRevComp, setShowRevComp] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);

  /* fetch only the requested region, on demand, when the locus settles */
  useEffect(() => {
    if (tooLarge || noService) return;
    const svc = getSequenceService();
    if (!svc) {
      setStatus("error");
      return;
    }
    let cancelled = false;
    setStatus("loading");
    const endPerf = perfStart("sequence retrieval");
    svc
      .getSequence(location.chrom, location.start, location.end)
      .then((seqText) => {
        endPerf();
        if (!cancelled) {
          setSeq(seqText.toUpperCase());
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [location.chrom, location.start, location.end, tooLarge, noService, attempt]);

  const stats = useMemo(() => (seq ? sequenceStats(seq) : null), [seq]);
  const display = useMemo(() => {
    if (!seq) return [];
    const s = showRevComp ? reverseComplement(seq) : seq;
    return foldSequence(s, 60);
  }, [seq, showRevComp]);

  const header = `GRCh38 ${location.chrom}:${location.start}-${location.end}`;

  const copySeq = async () => {
    if (!seq) return;
    if (await copyText(showRevComp ? reverseComplement(seq) : seq)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };

  if (noService) {
    return (
      <ErrorState
        title="Reference sequence unavailable."
        hint="The genome viewer hasn't finished initializing yet. Wait a moment and reopen this tab."
        className="py-8"
      />
    );
  }

  if (tooLarge) {
    return (
      <div className="space-y-2 py-2">
        <Caption>Reference sequence</Caption>
        <p className="text-[12.5px] leading-relaxed text-ink2">
          This region is too large to display as raw sequence ({formatSpan(span)}; limit{" "}
          {formatSpan(MAX_SEQUENCE_BP)}). Zoom in to continue.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <Caption>Reference sequence</Caption>
        <span className="tnum font-mono text-[10.5px] text-faint">
          {location.chrom}:{formatInt(location.start)}–{formatInt(location.end)}
        </span>
      </div>

      {status === "loading" ? <LoadingState label="Retrieving reference sequence…" className="py-6" /> : null}
      {status === "error" ? (
        <ErrorState
          title="Reference sequence unavailable."
          hint="The reference could not be read for this region."
          actionLabel="Retry"
          onAction={() => setAttempt((a) => a + 1)}
          className="py-6"
        />
      ) : null}

      {status === "ready" && seq ? (
        <>
          <div className="flex items-center gap-2">
            <Badge tone="accent">{showRevComp ? "reverse complement" : "forward"}</Badge>
            {stats ? (
              <span className="tnum font-mono text-[10.5px] text-mute">
                {stats.length} bp · GC {stats.gcPercent !== null ? `${stats.gcPercent.toFixed(1)}%` : "—"} · N {stats.ambiguous}
              </span>
            ) : null}
          </div>

          <pre className="max-h-[220px] overflow-auto border border-line bg-panel2/60 px-3 py-2 font-mono text-[11px] leading-[1.5] text-ink">
            {display.join("\n")}
          </pre>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setShowRevComp((v) => !v)}
              className="border border-line2 bg-panel px-2.5 py-[5px] font-mono text-[11px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
            >
              Reverse complement
            </button>
            <button
              type="button"
              onClick={copySeq}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-[5px] font-mono text-[11px] transition-colors duration-100 ${
                copied ? "border-good/50 bg-good/10 text-good" : "border-line2 bg-panel text-ink2 hover:border-accent hover:text-accent-deep"
              }`}
            >
              {copied ? <CheckIcon size={11} /> : null}
              {copied ? "Copied" : "Copy sequence"}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadText(
                  sanitizeFilename(`${location.chrom}_${location.start}-${location.end}.fa`),
                  toFasta(header, seq),
                  "text/plain"
                )
              }
              className="inline-flex items-center gap-1.5 border border-line2 bg-panel px-2.5 py-[5px] font-mono text-[11px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
            >
              <DownloadIcon size={11} /> FASTA
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

/* ——— Region records explorer ——— */

function RecordsTool({ location }: { location: GenomeLocation }) {
  const span = location.end - location.start;
  const tooLarge = span > RECORD_REGION_LIMIT;

  const [data, setData] = useState<RecordsResult | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [filter, setFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [sortAsc, setSortAsc] = useState(true);
  const [attempt, setAttempt] = useState(0);

  /* query only the visible region; debounced so pan/zoom don't spam UCSC */
  useEffect(() => {
    if (tooLarge) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStatus("loading");
      const endPerf = perfStart("region records");
      fetchRegionRecords(location.chrom, location.start, location.end, controller.signal)
        .then((r) => {
          endPerf();
          setData(r);
          setStatus("ready");
        })
        .catch((err) => {
          if ((err as Error)?.name === "AbortError") return;
          setStatus("error");
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [location.chrom, location.start, location.end, tooLarge, attempt]);

  const sources = useMemo(
    () => (data ? Array.from(new Set(data.records.map((r) => r.source))) : []),
    [data]
  );

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = filter.trim().toLowerCase();
    let list = data.records.filter((r) => {
      if (sourceFilter !== "all" && r.source !== sourceFilter) return false;
      if (!needle) return true;
      return (
        r.id.toLowerCase().includes(needle) ||
        r.type.toLowerCase().includes(needle) ||
        r.detail.toLowerCase().includes(needle)
      );
    });
    list = [...list].sort((a, b) => (sortAsc ? a.start - b.start : b.start - a.start));
    return list;
  }, [data, filter, sourceFilter, sortAsc]);

  const exportTsv = () => {
    const lines = ["source\tid\tchrom\tstart\tend\ttype\tdetail"];
    for (const r of rows) {
      lines.push([r.source, r.id, r.chrom, r.start, r.end, r.type, r.detail].join("\t"));
    }
    downloadText(
      sanitizeFilename(`records_${location.chrom}_${location.start}-${location.end}.tsv`),
      lines.join("\n") + "\n",
      "text/tab-separated-values"
    );
  };

  if (tooLarge) {
    return (
      <div className="space-y-2 py-2">
        <Caption>Region records</Caption>
        <p className="text-[12.5px] leading-relaxed text-ink2">
          This region contains a large number of records ({formatSpan(span)}; explorer limit{" "}
          {formatSpan(RECORD_REGION_LIMIT)}). Zoom in or apply a filter to inspect individual
          records.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <Caption>Region records</Caption>
        <span className="tnum font-mono text-[10.5px] text-faint">
          {location.chrom}:{formatInt(location.start)}–{formatInt(location.end)}
        </span>
      </div>

      {status === "loading" ? <LoadingState label="Querying GENCODE · dbSNP · ClinVar…" className="py-6" /> : null}
      {status === "error" ? (
        <ErrorState
          title="No records could be retrieved."
          hint="The region-record service did not respond. Other tracks are unaffected."
          actionLabel="Retry"
          onAction={() => setAttempt((a) => a + 1)}
          className="py-6"
        />
      ) : null}

      {status === "ready" && data ? (
        <>
          {data.failedSources.length > 0 ? (
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-warn">
              <span className="mt-[1px] shrink-0">⚠</span>
              Unavailable: {data.failedSources.join(", ")} — the remaining sources are shown.
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            <label htmlFor="record-search" className="sr-only">Search records</label>
            <input
              id="record-search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search records…"
              className="h-[26px] min-w-0 flex-1 border border-line2 bg-panel px-2 text-[12px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
            />
            <label htmlFor="record-source" className="sr-only">Filter by source</label>
            <select
              id="record-source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="h-[26px] border border-line2 bg-panel px-1.5 text-[11.5px] text-ink2 focus:border-accent focus:outline-none"
            >
              <option value="all">All sources</option>
              {sources.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSortAsc((v) => !v)}
              className="font-mono text-[10.5px] text-accent-deep underline-offset-2 hover:underline"
            >
              Position {sortAsc ? "↑" : "↓"} · {rows.length} row{rows.length === 1 ? "" : "s"}
            </button>
            <button
              type="button"
              onClick={exportTsv}
              className="inline-flex items-center gap-1.5 border border-line2 bg-panel px-2 py-[3px] font-mono text-[10.5px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
            >
              <DownloadIcon size={11} /> Export TSV
            </button>
          </div>

          {rows.length === 0 ? (
            <p className="py-4 text-center text-[12px] text-mute">No records found in this region.</p>
          ) : (
            <div className="max-h-[280px] overflow-auto border border-line">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-panel2">
                  <tr className="border-b border-line">
                    {["Source", "ID", "Position", "Type"].map((h) => (
                      <th key={h} className="px-2 py-1.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-faint">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.source}-${r.id}-${r.start}-${i}`} className="border-b border-line/60 last:border-b-0 hover:bg-accent-soft/40">
                      <td className="px-2 py-1.5 text-[11.5px] text-mute">{r.source}</td>
                      <td className="max-w-[120px] truncate px-2 py-1.5 font-mono text-[11px] text-ink" title={r.id}>
                        {r.id}
                      </td>
                      <td className="tnum px-2 py-1.5 font-mono text-[11px] text-ink2">
                        {formatInt(r.start)}–{formatInt(r.end)}
                      </td>
                      <td className="px-2 py-1.5 text-[11px] text-mute">{r.type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.truncated ? (
            <p className="text-[10.5px] leading-snug text-warn">
              Results are capped for large regions — zoom in to see everything.
            </p>
          ) : null}
          <p className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-faint">
            UCSC REST · accessed {data.accessedAt}
          </p>
        </>
      ) : null}
    </div>
  );
}

/* ——— LiftOver ——— */

function LiftOverTool({ location }: { location: GenomeLocation }) {
  const [direction, setDirection] = useState<"toHg19" | "toHg38">("toHg19");
  const [result, setResult] = useState<LiftResult | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [copied, setCopied] = useState(false);

  const fromLabel = assemblyLabel(direction === "toHg19" ? "hg38" : "hg19");
  const toLabel = assemblyLabel(direction === "toHg19" ? "hg19" : "hg38");

  const run = useCallback(() => {
    setStatus("loading");
    setResult(null);
    const endPerf = perfStart("liftover conversion");
    liftOver(location.chrom, location.start, location.end, direction)
      .then((r) => {
        endPerf();
        setResult(r);
        setStatus("done");
      })
      .catch(() => setStatus("error"));
  }, [location.chrom, location.start, location.end, direction]);

  const copyResult = async () => {
    if (!result || !result.outputChrom) return;
    if (await copyText(`${result.outputChrom}:${result.outputStart}-${result.outputEnd}`)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <Caption>Coordinate conversion</Caption>
        <span className="font-mono text-[10.5px] text-faint">Ensembl</span>
      </div>

      <p className="text-[11.5px] leading-snug text-ink2">
        Conversion is never automatic. Choose a direction; the result is computed by the Ensembl
        assembly converter and reported with its provenance.
      </p>

      <div className="flex items-center gap-2">
        <span className="tnum border border-line2 bg-panel2 px-2 py-1 font-mono text-[11px] text-ink">{fromLabel}</span>
        <button
          type="button"
          onClick={() => setDirection((d) => (d === "toHg19" ? "toHg38" : "toHg19"))}
          aria-label={`Reverse conversion direction (currently ${fromLabel} to ${toLabel})`}
          className="flex h-[26px] w-[26px] items-center justify-center border border-line2 bg-panel text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
        >
          <SwapIcon size={13} />
        </button>
        <span className="tnum border border-line2 bg-panel2 px-2 py-1 font-mono text-[11px] text-ink">{toLabel}</span>
      </div>

      <div className="border border-line bg-panel2/60 px-3 py-2">
        <p className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-faint">Input · {fromLabel}</p>
        <p className="tnum mt-0.5 font-mono text-[12px] text-ink">
          {location.chrom}:{formatInt(location.start)}–{formatInt(location.end)}
        </p>
      </div>

      {status === "idle" ? (
        <button
          type="button"
          onClick={run}
          className="w-full border border-accent bg-panel px-3 py-2 text-[12.5px] font-semibold text-accent-deep transition-colors duration-100 hover:bg-accent hover:text-panel"
        >
          Convert to {toLabel}
        </button>
      ) : null}

      {status === "loading" ? <LoadingState label="Converting coordinates…" className="py-5" /> : null}

      {status === "error" ? (
        <ErrorState
          title="Coordinate conversion failed."
          hint="The Ensembl conversion service could not be reached. Check your connection and retry."
          actionLabel="Retry"
          onAction={run}
          className="py-5"
        />
      ) : null}

      {status === "done" && result ? (
        <div className="space-y-2">
          <div
            className={`border px-3 py-2 ${
              result.status === "converted" ? "border-good/40 bg-good/5" : "border-warn/40 bg-warn/5"
            }`}
          >
            <p className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-faint">
              Output · {toLabel} — {result.status}
            </p>
            {result.status === "converted" || result.status === "partial" ? (
              <p className="tnum mt-0.5 font-mono text-[12px] text-ink">
                {result.outputChrom}:{formatInt(result.outputStart ?? 0)}–{formatInt(result.outputEnd ?? 0)}
              </p>
            ) : (
              <p className="mt-0.5 text-[11.5px] text-ink2">
                {result.note ?? "No mapping available for this region."}
              </p>
            )}
          </div>

          {result.note && result.status === "partial" ? (
            <p className="text-[10.5px] leading-snug text-warn">{result.note}</p>
          ) : null}

          <p className="text-[10.5px] leading-snug text-faint">Resource: {result.resource}</p>

          {result.status !== "failed" ? (
            <button
              type="button"
              onClick={copyResult}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-[4px] font-mono text-[11px] transition-colors duration-100 ${
                copied ? "border-good/50 bg-good/10 text-good" : "border-line2 bg-panel text-ink2 hover:border-accent hover:text-accent-deep"
              }`}
            >
              {copied ? <CheckIcon size={12} /> : null}
              {copied ? "Copied" : "Copy converted coordinates"}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
