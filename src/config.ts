/**
 * Central configuration (Phase 0 §2: one authoritative place).
 * Everything source/assembly/version-related lives here so no literal
 * is scattered through components.
 */

export type AssemblyId = "GRCh38";

export interface AssemblyConfig {
  id: AssemblyId;
  alias: "hg38";
  organism: string;
  label: string;
}

export const GENOME_ASSEMBLY: AssemblyConfig = {
  id: "GRCh38",
  alias: "hg38",
  organism: "Homo sapiens",
  label: "Human · GRCh38/hg38",
};

/* ——— coordinate model (§27: 1-based inclusive everywhere) ——— */

export interface GenomeLocation {
  assembly: AssemblyId;
  chrom: string;
  start: number;
  end: number;
}

export const DEFAULT_LOCATION: GenomeLocation = {
  assembly: "GRCh38",
  chrom: "chr17",
  start: 7_656_000,
  end: 7_690_000,
};

/**
 * GRCh38 reference sources, tried in order during IGV initialization.
 * Source 1 is IGV.js's built-in registry (canonical Broad S3 files) —
 * kept first because it is the configuration proven to work on
 * restrictive networks. Explicit mirrors follow as fallbacks.
 */
export interface ReferenceSource {
  label: string;
  genome: string | Record<string, unknown>;
}

const broadGenome = (label: string): Record<string, unknown> => ({
  id: "GRCh38",
  name: GENOME_ASSEMBLY.label,
  fastaURL: "https://s3.amazonaws.com/igv.broadinstitute.org/genomes/seq/hg38/hg38.fa",
  indexURL: "https://s3.amazonaws.com/igv.broadinstitute.org/genomes/seq/hg38/hg38.fa.fai",
  cytobandURL:
    "https://s3.amazonaws.com/igv.broadinstitute.org/annotations/hg38/cytoBandIdeo.txt.gz",
  aliasURL:
    "https://s3.amazonaws.com/igv.broadinstitute.org/genomes/seq/hg38/hg38_alias.tab",
});

export const REFERENCE_SOURCES: ReferenceSource[] = [
  { label: "IGV registry (Broad S3)", genome: "hg38" },
  { label: "Broad S3 (pinned)", genome: broadGenome("Broad S3") },
  {
    label: "igv.org mirror",
    genome: {
      id: "GRCh38",
      name: GENOME_ASSEMBLY.label,
      fastaURL: "https://igv.org/genomes/data/hg38/hg38.fa",
      indexURL: "https://igv.org/genomes/data/hg38/hg38.fa.fai",
      cytobandURL: "https://igv.org/genomes/data/hg38/cytoBandIdeo.txt.gz",
      aliasURL: "https://igv.org/genomes/data/hg38/hg38_alias.tab",
    },
  },
];

/* ——— track registry ——— */

export type TrackCategory = "genes" | "variation" | "regulation" | "expression";
export type TrackKind = "igv" | "gene-panel";

export interface TrackDef {
  id: string;
  name: string;
  category: TrackCategory;
  kind: TrackKind;
  description: string;
  source: string;
  assembly: "GRCh38";
  version?: string;
  biosample?: string;
  color?: string;
  defaultVisible: boolean;
  whatIsThis: string;
  learnMore?: { label: string; href: string };
}

export const TRACK_CATEGORIES: { id: TrackCategory; label: string }[] = [
  { id: "genes", label: "Genes" },
  { id: "variation", label: "Variation" },
  { id: "regulation", label: "Regulation" },
  { id: "expression", label: "Expression" },
];

export const TRACKS: TrackDef[] = [
  {
    id: "gencode",
    name: "GENCODE",
    category: "genes",
    kind: "igv",
    description: "Gene and transcript annotation",
    source: "GENCODE · UCSC BigBed",
    assembly: "GRCh38",
    version: "v48→v44 (first available)",
    color: "var(--gl-t-gene)",
    defaultVisible: true,
    whatIsThis:
      "Comprehensive gene models: transcripts and exon structure, with coding regions distinguished. This is the primary annotation layer.",
    learnMore: { label: "GENCODE", href: "https://www.gencodegenes.org/human/" },
  },
  {
    id: "refseq",
    name: "RefSeq",
    category: "genes",
    kind: "igv",
    description: "Independent gene annotation (NCBI)",
    source: "NCBI RefSeq · UCSC BigBed",
    assembly: "GRCh38",
    version: "ncbiRefSeqCurated",
    color: "var(--gl-t-cons)",
    defaultVisible: false,
    whatIsThis:
      "NCBI's curated gene models. Enable it alongside GENCODE to compare two independent annotation systems.",
    learnMore: { label: "RefSeq", href: "https://www.ncbi.nlm.nih.gov/refseq/" },
  },
  {
    id: "dbsnp",
    name: "dbSNP",
    category: "variation",
    kind: "igv",
    description: "Known genetic variants",
    source: "NCBI dbSNP · UCSC BigBed",
    assembly: "GRCh38",
    version: "build 151",
    color: "var(--gl-t-var)",
    defaultVisible: true,
    whatIsThis:
      "Catalogued human variation. A dbSNP entry means the variant has been reported — it says nothing by itself about clinical significance.",
    learnMore: { label: "dbSNP", href: "https://www.ncbi.nlm.nih.gov/snp/" },
  },
  {
    id: "clinvar",
    name: "ClinVar",
    category: "variation",
    kind: "igv",
    description: "Variants with submitted clinical interpretation",
    source: "NCBI ClinVar · UCSC BigBed",
    assembly: "GRCh38",
    version: "clinvarMain",
    color: "var(--gl-t-path)",
    defaultVisible: true,
    whatIsThis:
      "Clinical interpretations submitted to ClinVar, shown with their review status. Conflicting submissions are reported as such; GenomeLens never collapses them into a single verdict.",
    learnMore: { label: "ClinVar", href: "https://www.ncbi.nlm.nih.gov/clinvar/" },
  },
  {
    id: "dnase",
    name: "Chromatin accessibility",
    category: "regulation",
    kind: "igv",
    description: "DNase-seq signal · relatively accessible chromatin",
    source: "ENCODE · bigWig",
    assembly: "GRCh38",
    version: "ENCFF356YES",
    biosample: "GM12878",
    color: "var(--gl-t-reg)",
    defaultVisible: false,
    whatIsThis:
      "DNase-seq signal measuring regions of chromatin that are relatively accessible to regulatory machinery in GM12878 cells. High signal is evidence of accessibility — it does not by itself identify an enhancer or promoter.",
    learnMore: {
      label: "ENCODE file",
      href: "https://www.encodeproject.org/files/ENCFF356YES/",
    },
  },
  {
    id: "h3k27ac",
    name: "H3K27ac",
    category: "regulation",
    kind: "igv",
    description: "Signal associated with active regulatory chromatin",
    source: "ENCODE · bigWig",
    assembly: "GRCh38",
    version: "ENCFF384EHA",
    biosample: "GM12878",
    color: "var(--gl-t-path)",
    defaultVisible: false,
    whatIsThis:
      "H3K27ac ChIP-seq signal in GM12878 cells — a histone mark associated with active regulatory chromatin. A peak is not automatically a confirmed enhancer.",
    learnMore: {
      label: "ENCODE file",
      href: "https://www.encodeproject.org/files/ENCFF384EHA/",
    },
  },
  {
    id: "gtex",
    name: "GTEx expression",
    category: "expression",
    kind: "gene-panel",
    description: "Median TPM per tissue for the selected gene",
    source: "GTEx · Open Targets API",
    assembly: "GRCh38",
    version: "per-biosample median TPM",
    color: "var(--gl-t-exp)",
    defaultVisible: true,
    whatIsThis:
      "Gene-level expression, shown in the gene details panel rather than as a genomic track. Median TPM per GTEx tissue, retrieved only when a gene is selected.",
    learnMore: { label: "GTEx Portal", href: "https://gtexportal.org/home/" },
  },
];

export function trackById(id: string): TrackDef | undefined {
  return TRACKS.find((t) => t.id === id);
}

export const DEFAULT_VISIBILITY: Record<string, boolean> = Object.fromEntries(
  TRACKS.map((t) => [t.id, t.defaultVisible])
);

/* Track data URLs — UCSC serves gbdb from two mirrored hosts; GENCODE
   chains releases newest→oldest so drift is absorbed automatically. */
const UCSC_HOSTS = [
  "https://hgdownload.gi.ucsc.edu/gbdb",
  "https://hgdownload.soe.ucsc.edu/gbdb",
];
const ucsc = (path: string): string[] => UCSC_HOSTS.map((h) => `${h}/${path}`);

export const TRACK_DATA_URLS: Record<string, string[]> = {
  gencode: [
    ...ucsc("hg38/gencode/v48/gencodeV48.bb"),
    ...ucsc("hg38/gencode/v47/gencodeV47.bb"),
    ...ucsc("hg38/gencode/v46/gencodeV46.bb"),
    ...ucsc("hg38/gencode/v45/gencodeV45.bb"),
    ...ucsc("hg38/gencode/v44/gencodeV44.bb"),
  ],
  refseq: ucsc("hg38/ncbiRefSeq/ncbiRefSeqCurated.bb"),
  dbsnp: ucsc("hg38/snp/snp151.bb"),
  clinvar: ucsc("hg38/clinvar/clinvarMain.bb"),
  dnase: ["https://www.encodeproject.org/files/ENCFF356YES/@@download/ENCFF356YES.bigWig"],
  h3k27ac: ["https://www.encodeproject.org/files/ENCFF384EHA/@@download/ENCFF384EHA.bigWig"],
};

/** IGV track type per category — annotation vs discrete vs signal */
export const TRACK_IGV_TYPE: Record<string, string> = {
  gencode: "annotation",
  refseq: "annotation",
  dbsnp: "annotation",
  clinvar: "annotation",
  dnase: "wig",
  h3k27ac: "wig",
};

export function toIgvTrackConfig(def: TrackDef, url: string): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: def.id,
    name: def.name,
    url,
    color: def.color,
    removable: false,
  };
  if (TRACK_IGV_TYPE[def.id] === "wig") {
    return { ...base, format: "bigwig", autoscale: true, height: 70, windowFunction: "mean" };
  }
  return { ...base, format: "bigbed", displayMode: "EXPANDED", height: 90 };
}

/* ——— investigation modes — presets, never locks ——— */

export type InvestigationModeId = "gene" | "variant" | "regulation" | "expression";

export interface InvestigationMode {
  id: InvestigationModeId;
  label: string;
  description: string;
  tracks: string[];
}

export const INVESTIGATION_MODES: InvestigationMode[] = [
  {
    id: "gene",
    label: "Gene",
    description: "Structure, variation and constraint around a gene",
    tracks: ["gencode", "dbsnp", "clinvar"],
  },
  {
    id: "variant",
    label: "Variant",
    description: "Clinical and population evidence for a variant",
    tracks: ["gencode", "dbsnp", "clinvar", "dnase", "h3k27ac"],
  },
  {
    id: "regulation",
    label: "Regulation",
    description: "Accessibility and active-mark signal in this region",
    tracks: ["gencode", "dnase", "h3k27ac"],
  },
  {
    id: "expression",
    label: "Expression",
    description: "Where the selected gene is expressed (GTEx panel)",
    tracks: ["gencode", "dbsnp", "gtex"],
  },
];

export const DEFAULT_MODE: InvestigationModeId = "gene";

/* ——— user data formats (§27 Phase 5) ——— */

export type UserTrackFormat = "bed" | "vcf" | "bigwig" | "bam" | "cram";

export interface FormatSpec {
  id: UserTrackFormat;
  label: string;
  dataType: string;
  extensions: string[];
  igvFormat: string;
  indexExt?: string;
  wholeFile?: boolean;
  color: string;
}

export const FORMATS: FormatSpec[] = [
  {
    id: "bed",
    label: "BED",
    dataType: "Genomic intervals",
    extensions: ["bed"],
    igvFormat: "bed",
    wholeFile: true,
    color: "var(--gl-t-user)",
  },
  {
    id: "vcf",
    label: "VCF",
    dataType: "Variants",
    extensions: ["vcf", "vcf.gz"],
    igvFormat: "vcf",
    wholeFile: true,
    color: "var(--gl-accent-deep)",
  },
  {
    id: "bigwig",
    label: "bigWig",
    dataType: "Continuous signal",
    extensions: ["bw", "bigwig"],
    igvFormat: "bigwig",
    color: "var(--gl-accent)",
  },
  {
    id: "bam",
    label: "BAM",
    dataType: "Alignments",
    extensions: ["bam"],
    igvFormat: "bam",
    indexExt: "bai",
    color: "#445061",
  },
  {
    id: "cram",
    label: "CRAM",
    dataType: "Alignments (compressed)",
    extensions: ["cram"],
    igvFormat: "cram",
    indexExt: "crai",
    color: "#445061",
  },
];

/* ——— shared domain types ——— */

export type TrackVisibility = Record<string, boolean>;

export type TrackLoadStatus = "validating" | "ready" | "unavailable";

export interface TrackRuntimeState {
  status: TrackLoadStatus;
  url?: string;
  note?: string;
}

export interface ManagedTrack {
  id: string;
  url: string;
  config: Record<string, unknown>;
}

export interface ActiveGene {
  symbol: string;
  ensemblId?: string;
  chrom: string;
  start: number;
  end: number;
  strand?: number;
}

export interface FeatureSelection {
  trackId: string;
  name: string;
  chrom: string;
  start: number;
  end: number;
  strand?: number | string;
  fields: Record<string, string | number | undefined>;
}

export interface UserTrack {
  id: string;
  name: string;
  originalFileName: string;
  format: UserTrackFormat;
  assembly: AssemblyId;
  origin: "local" | "remote";
  /** local File handle (never persisted) */
  file?: File;
  indexFile?: File;
  url?: string;
  indexUrl?: string;
  visible: boolean;
  addedAt: number;
}

export interface DetailRow {
  label: string;
  value: string;
  mono?: boolean;
}

export interface DetailLink {
  label: string;
  href: string;
}

export interface DetailContent {
  kind: "Gene" | "Variant" | "Track" | "Feature";
  title: string;
  subtitle?: string;
  rows: DetailRow[];
  note?: string;
  links?: DetailLink[];
  gene?: ActiveGene;
  actions?: { label: string; run: () => void }[];
}

export interface GeneSearchResult {
  id: string;
  symbol: string;
  name?: string;
  chrom: string;
  start: number;
  end: number;
  strand: number;
  ensemblId?: string;
  source: string;
}

export interface VariantSearchResult {
  id: string;
  rsId: string;
  chrom: string;
  start: number;
  end: number;
  source: string;
}

export interface ExpressionTissue {
  tissue: string;
  value: number;
  unit: string;
}

export interface ExpressionData {
  ensemblId: string;
  symbol: string;
  metric: string;
  source: string;
  release: string;
  tissues: ExpressionTissue[];
}
