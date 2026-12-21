import { describe, expect, it } from "vitest";
import {
  extractTissues,
  interpretLiftResponse,
  isRsId,
  normalizeRecord,
  parseMyGeneResponse,
  parseVariantDocs,
} from "./api";

describe("parseMyGeneResponse — gene search resolution", () => {
  it("resolves hits to GRCh38 gene locations", () => {
    const results = parseMyGeneResponse({
      hits: [
        {
          _id: "7157",
          symbol: "TP53",
          name: "tumor protein p53",
          genomic_pos_hg38: { chr: "17", start: 7_661_779, end: 7_687_546, strand: -1 },
          ensembl: { gene: "ENSG00000141510" },
        },
      ],
    });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      symbol: "TP53",
      chrom: "chr17",
      start: 7_661_779,
      end: 7_687_546,
      strand: -1,
      ensemblId: "ENSG00000141510",
    });
  });

  it("skips hits without GRCh38 coordinates — never mixes assemblies", () => {
    const results = parseMyGeneResponse({
      hits: [
        { _id: "1", symbol: "HG19ONLY" },
        {
          _id: "2",
          symbol: "TP53",
          genomic_pos_hg38: { chr: "17", start: 7_661_779, end: 7_687_546 },
        },
      ],
    });
    expect(results.map((r) => r.symbol)).toEqual(["TP53"]);
  });

  it("handles multi-position genes by choosing a known chromosome", () => {
    const results = parseMyGeneResponse({
      hits: [
        {
          _id: "9",
          symbol: "MULTI",
          genomic_pos_hg38: [
            { chr: "GL000220.1", start: 100, end: 200 },
            { chr: "X", start: 1000, end: 2000 },
          ],
        },
      ],
    });
    expect(results[0]).toMatchObject({ chrom: "chrX", start: 1000, end: 2000 });
  });

  it("returns an empty list for an empty payload", () => {
    expect(parseMyGeneResponse({})).toEqual([]);
    expect(parseMyGeneResponse({ hits: [] })).toEqual([]);
  });
});

describe("parseVariantDocs — rsID resolution", () => {
  it("resolves hg38 variants only", () => {
    const results = parseVariantDocs([
      { _id: "rs121913343", dbsnp: { rsid: "rs121913343" }, hg38: { chr: "17", start: 7_674_197, end: 7_674_197 } },
      { _id: "rsOLD", dbsnp: { rsid: "rsOLD" } }, // no hg38 → skipped
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ rsId: "rs121913343", chrom: "chr17", start: 7_674_197 });
  });

  it("recognizes rsID patterns", () => {
    expect(isRsId("rs121913343")).toBe(true);
    expect(isRsId("RS123")).toBe(true);
    expect(isRsId("TP53")).toBe(false);
    expect(isRsId("rs")).toBe(false);
  });
});

describe("extractTissues — GTEx baselineExpression (current schema)", () => {
  it("extracts per-biosample median TPM rows", () => {
    const payload = {
      data: {
        target: {
          approvedSymbol: "TP53",
          baselineExpression: {
            rows: [
              { tissueBiosample: { biosampleName: "Whole Blood" }, median: 12.4, unit: "TPM", datasourceId: "gtex" },
              { tissueBiosample: { biosampleName: "Liver" }, median: 8.1, unit: "TPM", datasourceId: "gtex" },
              { tissueBiosample: { biosampleName: "T cell" }, median: 3.0, unit: "TPM", datasourceId: "tabula_sapiens" },
            ],
          },
        },
      },
    };
    // GTEx rows are preferred over single-cell when datasourceId present
    const tissues = extractTissues(payload);
    expect(tissues.map((t) => t.tissue)).toEqual(["Whole Blood", "Liver"]);
    expect(tissues[0]).toMatchObject({ value: 12.4, unit: "TPM" });
  });

  it("falls back to all rows when no GTEx datasource is present", () => {
    const payload = {
      rows: [
        { tissueBiosample: { biosampleName: "A" }, median: 5, unit: "TPM" },
        { tissueBiosample: { biosampleName: "B" }, median: 2, unit: "TPM" },
      ],
    };
    expect(extractTissues(payload)).toHaveLength(2);
  });

  it("returns empty for malformed payloads", () => {
    expect(extractTissues({})).toEqual([]);
    expect(extractTissues(null)).toEqual([]);
    expect(extractTissues({ rows: [{ median: "not-a-number" }] })).toEqual([]);
  });
});

describe("interpretLiftResponse — Ensembl /map", () => {
  const resource = "Ensembl assembly converter · GRCh38 → GRCh37";

  it("reports a single-segment conversion", () => {
    const r = interpretLiftResponse(
      {
        mappings: [
          { mapped: { seq_region_name: "17", start: 7_571_720, end: 7_590_868, strand: 1 } },
        ],
      },
      "chr17",
      7_668_402,
      7_687_550,
      "GRCh37",
      resource
    );
    expect(r.status).toBe("converted");
    expect(r.outputChrom).toBe("chr17");
    expect(r.outputStart).toBe(7_571_720);
    expect(r.outputEnd).toBe(7_590_868);
  });

  it("reports partial when a region splits into multiple segments", () => {
    const r = interpretLiftResponse(
      {
        mappings: [
          { mapped: { seq_region_name: "17", start: 100, end: 200 } },
          { mapped: { seq_region_name: "17", start: 500, end: 600 } },
        ],
      },
      "chr17",
      1,
      1000,
      "GRCh37",
      resource
    );
    expect(r.status).toBe("partial");
    expect(r.note).toContain("2 segments");
  });

  it("reports failed when nothing maps", () => {
    const r = interpretLiftResponse({ mappings: [] }, "chr17", 1, 100, "GRCh37", resource);
    expect(r.status).toBe("failed");
    expect(r.note).toContain("could not be mapped");
  });

  it("converts Ensembl MT to chrM", () => {
    const r = interpretLiftResponse(
      { mappings: [{ mapped: { seq_region_name: "MT", start: 10, end: 20 } }] },
      "chrM",
      10,
      20,
      "GRCh37",
      resource
    );
    expect(r.outputChrom).toBe("chrM");
  });
});

describe("normalizeRecord — region records (UCSC 0-based → 1-based)", () => {
  it("converts chromStart/chromEnd with the +1 convention", () => {
    const rec = normalizeRecord("dbSNP", { chrom: "chr17", chromStart: 7_660_000, chromEnd: 7_660_001, name: "rs1" }, "variant");
    expect(rec).toMatchObject({ source: "dbSNP", chrom: "chr17", start: 7_660_001, end: 7_660_001, id: "rs1" });
  });

  it("handles genePred txStart/txEnd and name2", () => {
    const rec = normalizeRecord("GENCODE", { chrom: "chr17", txStart: 7_668_401, txEnd: 7_687_550, name2: "TP53" }, "gene/transcript");
    expect(rec).toMatchObject({ start: 7_668_402, end: 7_687_550, id: "TP53" });
  });

  it("returns null for rows missing coordinates", () => {
    expect(normalizeRecord("dbSNP", { chrom: "chr17" }, "variant")).toBeNull();
  });
});
