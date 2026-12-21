import { useEffect, useMemo, useState } from "react";
import {
  trackById,
  type ActiveGene,
  type DetailContent,
  type DetailRow,
  type FeatureSelection,
  type UserTrack,
} from "../config";
import { getGeneExpression } from "../lib/api";
import { formatInt, formatSpan, strandLabel } from "../lib/coordinates";
import { formatSpec } from "../lib/userTracks";
import { ExternalIcon, XIcon } from "./icons";
import { Badge, Caption, IconButton, ErrorState, LoadingState, type Tone } from "./ui";

/**
 * Reusable contextual side panel — gene, variant, track and user-data
 * feature payloads all flow through the same component. Only fields
 * actually present in the source record are shown; absent values read
 * "Not reported", never invented (§27 Phase 3).
 */

function locus(chrom: string, start: number, end: number): string {
  return `${chrom}:${formatInt(start)}\u2013${formatInt(end)}`;
}

function pick(
  fields: Record<string, string | number | undefined>,
  keys: string[]
): string | undefined {
  for (const k of keys) {
    const v = fields[k];
    if (typeof v === "string" && v.trim()) return v;
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

/* ——— content builders ——— */

export function geneDetail(
  f: FeatureSelection,
  active: ActiveGene,
  actions: { label: string; run: () => void }[]
): DetailContent {
  const fields = f.fields;
  const symbol =
    (typeof fields.name2 === "string" && fields.name2) ||
    (typeof fields.Name === "string" && fields.Name) ||
    active.symbol;
  const transcript =
    typeof fields.name === "string" && fields.name.startsWith("ENST")
      ? fields.name
      : undefined;
  const ensg =
    (typeof fields.geneId === "string" && fields.geneId.startsWith("ENSG") && fields.geneId) ||
    (typeof fields.gene_id === "string" && fields.gene_id.startsWith("ENSG") && fields.gene_id) ||
    active.ensemblId;
  const geneType = pick(fields, ["geneType", "gene_type", "type"]);
  const source = f.trackId === "refseq" ? "NCBI RefSeq · UCSC" : "GENCODE · UCSC";

  const rows: DetailRow[] = [
    { label: "Locus", value: locus(f.chrom, f.start, f.end), mono: true },
    { label: "Strand", value: strandLabel(f.strand ?? fields.strand) },
    { label: "Length", value: formatSpan(f.end - f.start + 1), mono: true },
    { label: "Source", value: source },
  ];
  if (transcript) rows.splice(2, 0, { label: "Transcript", value: transcript, mono: true });
  if (geneType) rows.splice(2, 0, { label: "Gene type", value: geneType });
  if (ensg) rows.push({ label: "Ensembl", value: ensg, mono: true });

  return {
    kind: "Gene",
    title: symbol,
    subtitle: transcript
      ? `Selected transcript ${transcript}`
      : "Selected in the gene annotation track",
    rows,
    note: "Annotation metadata as reported by the track source. Deeper gene context (expression, external records) is linked below.",
    links: [
      ...(ensg
        ? [
            { label: "Ensembl", href: `https://www.ensembl.org/Homo_sapiens/Gene/Summary?g=${ensg}` },
            { label: "Open Targets", href: `https://platform.opentargets.org/target/${ensg}` },
          ]
        : []),
      {
        label: "NCBI Gene",
        href: `https://www.ncbi.nlm.nih.gov/gene/?term=${encodeURIComponent(symbol)}`,
      },
    ],
    gene: { ...active, symbol, ensemblId: ensg ?? active.ensemblId },
    actions,
  };
}

export function variantDetail(
  f: FeatureSelection,
  geneOverlap: ActiveGene | null,
  regulationVisible: boolean
): DetailContent {
  const fields = f.fields;
  const isClinVar = f.trackId === "clinvar";
  const rsId =
    pick(fields, ["rsId", "rsid", "rsID"]) ??
    (typeof fields.name === "string" && /^rs\d+$/i.test(fields.name) ? fields.name : undefined);
  const clinical = pick(fields, ["clinicalSignificance", "clinical_significance", "clinSig"]);
  const review = pick(fields, ["reviewStatus", "review_status", "review"]);
  const phenotype = pick(fields, ["phenotypeList", "phenotypes", "diseaseName", "trait"]);
  const alleles = pick(fields, ["alleles", "observed", "ref", "alt"]);
  const geneSym = pick(fields, ["geneSymbol", "gene", "geneName"]);

  const rows: DetailRow[] = [
    { label: "Position", value: locus(f.chrom, f.start, f.end), mono: true },
    { label: "Assembly", value: "GRCh38 / hg38", mono: true },
    { label: "Source", value: isClinVar ? "NCBI ClinVar · UCSC" : "NCBI dbSNP · UCSC" },
  ];
  if (rsId) rows.splice(0, 0, { label: "rsID", value: rsId, mono: true });
  if (alleles) rows.push({ label: "Alleles", value: alleles, mono: true });
  if (geneSym) rows.push({ label: "Gene", value: geneSym });
  if (isClinVar) {
    rows.push({
      label: "Clinical significance",
      value: clinical ?? "Not reported in this record",
    });
    rows.push({ label: "Review status", value: review ?? "Not reported in this record" });
    if (phenotype) rows.push({ label: "Condition", value: phenotype });
  } else if (clinical) {
    rows.push({ label: "Clinical significance", value: clinical });
  }
  if (geneOverlap) {
    rows.push({
      label: "Gene context",
      value: `Overlaps ${geneOverlap.symbol} (${locus(geneOverlap.chrom, geneOverlap.start, geneOverlap.end)})`,
    });
  }

  const notes: string[] = [];
  if (isClinVar) {
    notes.push(
      "Interpretations are submitter assertions aggregated by ClinVar; review status indicates assertion quality. Conflicting submissions appear as reported."
    );
  } else {
    notes.push(
      "dbSNP records reported variation. Presence here does not indicate clinical significance — see the ClinVar track for submitted interpretations."
    );
  }
  if (regulationVisible) {
    notes.push(
      "Regulatory signal tracks are visible below — spatial overlap can be inspected directly; overlap is positional evidence, not interpretation."
    );
  }

  return {
    kind: "Variant",
    title: rsId ?? f.name,
    subtitle: isClinVar ? "Clinical interpretation record" : "Catalogued variant",
    rows,
    note: notes.join(" "),
    links: rsId
      ? [
          { label: "dbSNP", href: `https://www.ncbi.nlm.nih.gov/snp/${rsId}` },
          { label: "ClinVar", href: `https://www.ncbi.nlm.nih.gov/clinvar/?term=${rsId}` },
        ]
      : [
          {
            label: "ClinVar",
            href: `https://www.ncbi.nlm.nih.gov/clinvar/?term=${encodeURIComponent(f.name)}`,
          },
        ],
  };
}

export function trackDetail(trackId: string): DetailContent | null {
  const def = trackById(trackId);
  if (!def) return null;
  const rows: DetailRow[] = [
    { label: "What is this?", value: def.whatIsThis },
    { label: "Source", value: def.source },
    { label: "Assembly", value: def.assembly, mono: true },
  ];
  if (def.version) rows.push({ label: "Release", value: def.version });
  if (def.biosample) rows.push({ label: "Biosample", value: def.biosample });
  return {
    kind: "Track",
    title: def.name,
    subtitle: def.description,
    rows,
    note: "Track provenance is fixed at load time; a source that cannot be verified for GRCh38 is reported, never substituted.",
    links: def.learnMore ? [def.learnMore] : undefined,
  };
}

export function userFeatureDetail(track: UserTrack, f: FeatureSelection): DetailContent {
  const fields = f.fields;
  const rows: DetailRow[] = [
    { label: "Locus", value: locus(f.chrom, f.start, f.end), mono: true },
    { label: "Assembly", value: track.assembly, mono: true },
  ];

  if (track.format === "vcf") {
    const ref = pick(fields, ["ref", "REF"]);
    const alt = pick(fields, ["alt", "ALT"]);
    if (ref) rows.push({ label: "Reference", value: ref, mono: true });
    if (alt) rows.push({ label: "Alternate", value: alt, mono: true });
    const id = pick(fields, ["id", "ID"]);
    if (id && id !== ".") rows.push({ label: "ID", value: id, mono: true });
    const qual = pick(fields, ["qual", "QUAL", "quality"]);
    if (qual) rows.push({ label: "Quality", value: qual, mono: true });
    const info = pick(fields, ["info", "INFO"]);
    if (info) rows.push({ label: "INFO", value: info, mono: true });
    const gt = pick(fields, ["genotype", "GT", "sample"]);
    if (gt) rows.push({ label: "Genotype", value: gt, mono: true });
  } else {
    if (f.name && f.name !== "Feature") rows.push({ label: "Name", value: f.name });
    const score = pick(fields, ["score"]);
    if (score && score !== "0") rows.push({ label: "Score", value: score, mono: true });
    const strand = pick(fields, ["strand"]);
    if (strand) rows.push({ label: "Strand", value: strandLabel(strand) });
    const extra = Object.entries(fields).filter(
      ([k]) =>
        !["name", "score", "strand", "chr", "chrom", "start", "end", "bpStart", "bpEnd"].includes(k)
    );
    if (extra.length > 0) {
      rows.push({
        label: "Extra fields",
        value: extra.map(([k, v]) => `${k}=${String(v)}`).join(" · "),
        mono: true,
      });
    }
  }

  rows.push({ label: "Source", value: "Your data (user track)" });
  rows.push({
    label: "File",
    value: track.origin === "remote" ? (track.url ?? "") : track.originalFileName,
    mono: true,
  });
  rows.push({ label: "Format", value: formatSpec(track.format).label });
  rows.push({
    label: "Location",
    value: track.origin === "remote" ? "Remote URL" : "Local file · this browser only",
  });

  return {
    kind: "Feature",
    title: track.format === "vcf" ? (pick(fields, ["id", "ID"]) ?? f.name) : f.name,
    subtitle: `${formatSpec(track.format).dataType} · from ${track.name}`,
    rows,
    note:
      "This feature comes from your own file. Overlap with public tracks is positional — GenomeLens does not infer biological meaning from it.",
  };
}

/* ——— GTEx expression section (gene panel) ——— */

const TOP_N = 8;

function ExpressionSection({ gene }: { gene: ActiveGene }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<Awaited<ReturnType<typeof getGeneExpression>> | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    getGeneExpression(gene.symbol, gene.ensemblId)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [gene.symbol, gene.ensemblId, attempt]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const needle = filter.trim().toLowerCase();
    const list = needle
      ? data.tissues.filter((t) => t.tissue.toLowerCase().includes(needle))
      : data.tissues;
    return showAll ? list : list.slice(0, TOP_N);
  }, [data, filter, showAll]);

  const max = useMemo(() => {
    if (!data || data.tissues.length === 0) return 1;
    return Math.max(...data.tissues.map((t) => t.value), 0.0001);
  }, [data]);

  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between gap-2">
        <Caption>Expression · GTEx</Caption>
        {data ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-faint">
            {data.metric}
          </span>
        ) : null}
      </div>

      {status === "loading" ? <LoadingState label="Retrieving GTEx expression…" className="py-4" /> : null}

      {status === "error" ? (
        <ErrorState
          title="Expression data unavailable."
          hint="The GTEx source could not be reached for this gene."
          actionLabel="Retry"
          onAction={() => setAttempt((a) => a + 1)}
          className="py-4"
        />
      ) : null}

      {status === "ready" && data ? (
        <>
          {data.tissues.length > TOP_N ? (
            <div className="mt-2">
              <label htmlFor="tissue-filter" className="sr-only">
                Filter tissues
              </label>
              <input
                id="tissue-filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter tissues…"
                className="h-[24px] w-full border border-line2 bg-panel px-2 text-[12px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
              />
            </div>
          ) : null}

          <ul className="mt-2" aria-label={`${gene.symbol} expression across tissues`}>
            {filtered.length === 0 ? (
              <li className="py-2 text-[12px] text-mute">No tissues match “{filter}”.</li>
            ) : (
              filtered.map((t) => (
                <li key={t.tissue} className="group py-[3px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 flex-1 truncate text-[12px] leading-tight text-ink2">
                      {t.tissue}
                    </span>
                    <span className="tnum shrink-0 font-mono text-[11px] text-ink">
                      {t.value < 10 ? t.value.toFixed(1) : Math.round(t.value)}
                    </span>
                  </div>
                  <div className="mt-[2px] h-[5px] w-full bg-panel2" aria-hidden>
                    <div
                      className="h-full bg-accent transition-[width] duration-300 group-hover:bg-accent-deep"
                      style={{ width: `${Math.max((t.value / max) * 100, 1.5)}%` }}
                    />
                  </div>
                </li>
              ))
            )}
          </ul>

          {data.tissues.length > TOP_N ? (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="mt-2 font-mono text-[11px] text-accent-deep underline-offset-2 transition-colors duration-100 hover:text-accent hover:underline"
            >
              {showAll ? "Show top tissues only" : `Show all ${data.tissues.length} tissues`}
            </button>
          ) : null}

          <div className="mt-3 border-t border-line/70 pt-2">
            <p className="text-[10.5px] leading-relaxed text-faint">
              {data.source} {data.release}. Values are {data.metric} per biosample; bars are
              scaled to the gene's maximum.
            </p>
            {data.ensemblId ? (
              <a
                href={`https://platform.opentargets.org/target/${data.ensemblId}`}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 font-mono text-[10.5px] text-accent-deep transition-colors duration-100 hover:text-accent"
              >
                Open Targets · {data.ensemblId} <ExternalIcon size={10} />
              </a>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

/* ——— the panel ——— */

const KIND_TONE: Record<DetailContent["kind"], Tone> = {
  Gene: "accent",
  /* amber, not red: a variant badge must not imply pathogenicity */
  Variant: "warn",
  Track: "neutral",
  /* user data reads as ink — provenance, not emphasis */
  Feature: "neutral",
};

export function DetailPanel({
  content,
  onClose,
  expressionEnabled,
}: {
  content: DetailContent;
  onClose: () => void;
  expressionEnabled: boolean;
}) {
  return (
    <aside
      key={content.title + content.kind}
      role="dialog"
      aria-label={`${content.kind} details — ${content.title}`}
      className="anim-panel fixed inset-y-0 right-0 z-40 flex w-[360px] max-w-[94vw] flex-col border-l border-line2 bg-panel shadow-[-12px_0_28px_-20px_rgba(22,28,35,0.45)]"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <Badge tone={KIND_TONE[content.kind]}>{content.kind}</Badge>
          <h2 className="mt-1.5 truncate font-display text-[19px] font-extrabold leading-none tracking-tight text-ink">
            {content.title}
          </h2>
          {content.subtitle ? (
            <p className="mt-1 text-[11.5px] leading-snug text-mute">{content.subtitle}</p>
          ) : null}
        </div>
        <IconButton label="Close details" onClick={onClose} autoFocus>
          <XIcon size={13} />
        </IconButton>
      </div>

      {content.actions && content.actions.length > 0 ? (
        <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-line bg-panel2/60 px-4 py-2">
          {content.actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.run}
              className="border border-line2 bg-panel px-2 py-[3px] font-mono text-[10.5px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <dl>
          {content.rows.map((row) => (
            <div key={row.label} className="flex gap-3 border-b border-line/70 py-2 last:border-b-0">
              <dt className="w-[92px] shrink-0 pt-[1px] font-mono text-[10px] font-semibold uppercase tracking-[0.08em] leading-[1.6] text-faint">
                {row.label}
              </dt>
              <dd
                className={`min-w-0 flex-1 break-words text-[12.5px] leading-snug text-ink ${
                  row.mono ? "tnum font-mono text-[12px]" : ""
                }`}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        {content.note ? (
          <p className="mt-3 border border-line border-l-[3px] border-l-accent bg-accent-soft/50 px-3 py-2 text-[11.5px] leading-relaxed text-ink2">
            {content.note}
          </p>
        ) : null}

        {content.kind === "Gene" && content.gene && expressionEnabled ? (
          <ExpressionSection gene={content.gene} />
        ) : null}
        {content.kind === "Gene" && content.gene && !expressionEnabled ? (
          <p className="mt-3 text-[11.5px] leading-snug text-faint">
            GTEx expression is switched off — enable “GTEx expression” under Tracks → Expression
            to see tissue expression here.
          </p>
        ) : null}

        {content.links && content.links.length > 0 ? (
          <div className="mt-4">
            <Caption>External resources</Caption>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {content.links.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 border border-line2 bg-panel px-2 py-[3px] font-mono text-[11px] text-accent-deep transition-colors duration-100 hover:border-accent hover:bg-accent-soft"
                >
                  {l.label}
                  <ExternalIcon size={11} />
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <p className="shrink-0 border-t border-line px-4 py-2 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
        Esc closes · region stays in place
      </p>
    </aside>
  );
}
