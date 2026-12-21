# GenomeLens

A research-oriented GRCh38 genome browser. Understand a genomic region at a
glance: genes, transcripts, known variation, clinical annotations, regulatory
signal, gene expression — plus your own data — in one coordinated view.

The north star (Phase 0): help researchers reach **"I know what I'm looking
at"** without learning a complicated genome browser.

## What GenomeLens is

A focused investigation tool, not a UCSC replacement. It shows the most
relevant biological evidence for a region by default, with progressive
disclosure for everything else. The genome viewer is the product; every panel
and control supports it.

## Supported assemblies

- **GRCh38 / hg38** — the only assembly displayed. Other assemblies are
  rejected in URLs, search, and imports; coordinates are never silently
  converted. GRCh37 appears only as a LiftOver *target/source* (see below).

## Data sources

All data is fetched at runtime from the sources below. Every track declares
its source, assembly, and release in the UI; a source that can't be verified
for GRCh38 is reported, never substituted.

| Feature | Source | Notes |
|---|---|---|
| Reference sequence | IGV-hosted GRCh38 (Broad S3, primary; igv.org mirror fallback) | Indexed FASTA + `.fai` |
| GENCODE | UCSC BigBed `gencodeV48→v44` (first available) | Primary gene annotation |
| RefSeq | UCSC BigBed `ncbiRefSeqCurated` | Independent annotation |
| dbSNP | UCSC BigBed `snp151` | Catalogued variation (not clinical significance) |
| ClinVar | UCSC BigBed `clinvarMain` | Submitted interpretations + review status |
| Chromatin accessibility | ENCODE DNase-seq GM12878 (`ENCFF356YES.bigWig`) | Relative accessibility, not enhancer calls |
| H3K27ac | ENCODE ChIP-seq GM12878 (`ENCFF384EHA.bigWig`) | Active-regulatory signal |
| GTEx expression | Open Targets GraphQL `baselineExpression` | Per-biosample median TPM, GTEx rows preferred |
| Gene search | MyGene.info (`genomic_pos_hg38` only) | GRCh38-only |
| Variant search | MyVariant.info (hg38 only) | rsID → location |
| Region records | UCSC REST `/getData/track` (GENCODE/dbSNP/ClinVar) | Visible region only |
| LiftOver | Ensembl REST `/map` (GRCh38 ↔ GRCh37) | Authoritative assembly converter |
| Visualization | IGV.js | Indexed, region-based retrieval |

## Supported tracks

GENCODE, RefSeq, dbSNP, ClinVar (default-ish core); DNase accessibility and
H3K27ac (regulation, off by default); GTEx expression panel (gene-level, shown
in the gene details panel).

## User data

Import **BED, VCF, bigWig, BAM, CRAM** as your own tracks, clearly labeled and
kept visually distinct from public sources.

- **Local files** are read by IGV in your browser only. They are never
  uploaded, persisted, or placed in a shareable URL; they exist for the
  session.
- **Remote URLs** are fetched by IGV directly from your browser. The URL is
  kept for the session and is never put in a shareable link.
- **Assembly**: GRCh38 is required. Files detected as GRCh37/hg19 are blocked
  (GenomeLens never silently converts). Undetectable assembly warns and
  assumes GRCh38.
- **Indexes**: BAM needs `.bai`, CRAM needs `.crai`; the importer checks for
  them. bigWig is self-indexed.

## Export

- Region coordinates (copy / download)
- Reference sequence: copy, reverse complement, FASTA download
- Region records: TSV download
- Shareable URL: encodes assembly, region, active tracks, and mode — opening
  it reproduces the view (local user files excluded).

## Coordinate conventions

GenomeLens uses **1-based inclusive** coordinates internally, in the UI, and
in URLs (the UCSC/Ensembl display convention). 0-based half-open systems
(IGV feature geometry, UCSC track rows, BED) are converted at each boundary
(`start + 1`) and the two conventions are never mixed in display strings.

## AI assistant

A contextual panel that answers only from the loaded genomic context: current
region, selected gene, visible tracks, and user tracks. It never invents
coordinates, classifications, or expression values; it reports what a source
*records*, never what it *means*, and says so when information is missing.
State changes are offered as explicit buttons you click — nothing is applied
silently. The engine is deterministic and local; no data is sent to an
external LLM.

## Performance

The viewer initializes from the reference alone and loads tracks
asynchronously and independently, so a slow or blocked track host never stalls
first paint or the gene annotation. Gene search is debounced with stale
requests aborted, and resolved genes are cached. A dev-only instrumentation
hook (`window.__genomelensPerf.report()`) records gene-search, IGV-init,
sequence, records, and LiftOver timings.

## Development

```bash
npm install
npm run dev        # start dev server (port 3000)
npm run build      # production build
npm run typecheck  # TypeScript check
npx vitest run     # unit tests (pure library logic)
```

## Known limitations (honest)

- GTEx values depend on Open Targets' current `baselineExpression` schema;
  the parser is tolerant and surfaces "Expression data unavailable — Retry"
  on drift.
- dbSNP/ClinVar record fields are surfaced when present in the UCSC BigBed
  schema; absent fields read "Not reported", never invented.
- Regulatory tracks use GM12878 signal; they are evidence of accessibility /
  active chromatin, not confirmed enhancers or promoters.
- The assistant is a local, deterministic context explainer — not a
  substitute for curated review, and it makes no clinical conclusions.
