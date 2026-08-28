import { describe, expect, it } from "vitest";
import {
  clampRegion,
  expandPosition,
  formatLocusDisplay,
  formatSpan,
  normalizeChrom,
  parseLocus,
  strandLabel,
  toIgvLocus,
} from "./coordinates";

describe("parseLocus — region queries", () => {
  it("parses chr-prefixed coordinates without separators", () => {
    expect(parseLocus("chr17:7660000-7680000")).toEqual({
      kind: "region",
      chrom: "chr17",
      start: 7_660_000,
      end: 7_680_000,
    });
  });

  it("parses comma-separated coordinates", () => {
    expect(parseLocus("chr17:7,660,000-7,680,000")).toEqual({
      kind: "region",
      chrom: "chr17",
      start: 7_660_000,
      end: 7_680_000,
    });
  });

  it("parses coordinates without the chr prefix", () => {
    expect(parseLocus("17:7660000-7680000")).toEqual({
      kind: "region",
      chrom: "chr17",
      start: 7_660_000,
      end: 7_680_000,
    });
  });

  it("normalizes sex chromosomes and MT", () => {
    expect(parseLocus("X:100000-200000")).toMatchObject({ kind: "region", chrom: "chrX" });
    expect(parseLocus("chrMT:100-200")).toMatchObject({ kind: "region", chrom: "chrM" });
  });

  it("rejects reversed coordinates", () => {
    expect(parseLocus("chr17:10-5")).toMatchObject({ kind: "invalid" });
  });

  it("rejects coordinates beyond chromosome length", () => {
    expect(parseLocus("chr17:1-999999999")).toMatchObject({ kind: "invalid" });
  });
});

describe("parseLocus — positions and genes", () => {
  it("parses a chr position", () => {
    expect(parseLocus("chr17:7661000")).toEqual({
      kind: "position",
      chrom: "chr17",
      position: 7_661_000,
    });
  });

  it("classifies symbols as gene queries", () => {
    expect(parseLocus("TP53")).toEqual({ kind: "gene", symbol: "TP53" });
    expect(parseLocus("BRCA1")).toEqual({ kind: "gene", symbol: "BRCA1" });
    expect(parseLocus("TP53-AS1")).toEqual({ kind: "gene", symbol: "TP53-AS1" });
  });
});

describe("parseLocus — invalid input", () => {
  it("rejects a bare chromosome colon", () => {
    expect(parseLocus("chr17:")).toMatchObject({ kind: "invalid" });
  });
  it("rejects non-numeric coordinates", () => {
    expect(parseLocus("chr17:abc")).toMatchObject({ kind: "invalid" });
  });
  it("rejects unknown chromosomes", () => {
    expect(parseLocus("chr99:1000-2000")).toMatchObject({ kind: "invalid" });
  });
  it("rejects empty input", () => {
    expect(parseLocus("   ")).toMatchObject({ kind: "invalid" });
  });
});

describe("normalizeChrom", () => {
  it("maps accepted spellings to chr-prefixed keys", () => {
    expect(normalizeChrom("17")).toBe("chr17");
    expect(normalizeChrom("chr17")).toBe("chr17");
    expect(normalizeChrom("CHR17")).toBe("chr17");
    expect(normalizeChrom("MT")).toBe("chrM");
    expect(normalizeChrom("chrM")).toBe("chrM");
    expect(normalizeChrom("30")).toBeNull();
  });
});

describe("region construction and formatting", () => {
  it("clamps to chromosome bounds and enforces minimum span", () => {
    const loc = clampRegion({ assembly: "GRCh38", chrom: "chrM", start: -50, end: 30 });
    expect(loc.start).toBeGreaterThanOrEqual(1);
    expect(loc.end).toBeLessThanOrEqual(16_569);
    expect(loc.end - loc.start).toBeGreaterThanOrEqual(1_000);
  });

  it("expands a position into a centered window", () => {
    const loc = expandPosition("chr17", 7_661_000);
    expect(loc.end - loc.start).toBe(2_000);
    expect(loc.start).toBeLessThan(7_661_000);
    expect(loc.end).toBeGreaterThan(7_661_000);
  });

  it("formats display, IGV and span strings without mixing conventions", () => {
    const loc = { assembly: "GRCh38" as const, chrom: "chr17", start: 7_660_000, end: 7_680_000 };
    expect(formatLocusDisplay(loc)).toBe("chr17:7,660,000\u20137,680,000");
    expect(toIgvLocus(loc)).toBe("chr17:7660000-7680000");
    expect(formatSpan(20_000)).toBe("20 kb");
    expect(formatSpan(1_500_000)).toBe("1.5 Mb");
  });
});

describe("strandLabel", () => {
  it("labels strands without relying on color", () => {
    expect(strandLabel(1)).toBe("Forward (+)");
    expect(strandLabel(-1)).toBe("Reverse (\u2212)");
    expect(strandLabel("-")).toBe("Reverse (\u2212)");
    expect(strandLabel(undefined)).toBe("Unknown");
  });
});
