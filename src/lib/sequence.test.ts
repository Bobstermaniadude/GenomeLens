import { describe, expect, it } from "vitest";
import { foldSequence, reverseComplement, sequenceStats, toFasta } from "./sequence";

describe("reverseComplement", () => {
  it("reverse-complements DNA correctly", () => {
    expect(reverseComplement("ATGC")).toBe("GCAT");
    expect(reverseComplement("AAAA")).toBe("TTTT");
    expect(reverseComplement("GCGC")).toBe("GCGC");
  });

  it("preserves N and lower-case", () => {
    expect(reverseComplement("ANT")).toBe("ANT");
    expect(reverseComplement("atgc")).toBe("gcat");
  });

  it("maps unknown symbols to N", () => {
    expect(reverseComplement("AX")).toBe("NT");
  });
});

describe("sequenceStats", () => {
  it("computes length, GC% and ambiguous count", () => {
    const s = sequenceStats("ATGC");
    expect(s.length).toBe(4);
    expect(s.gcPercent).toBeCloseTo(50, 5);
    expect(s.ambiguous).toBe(0);
  });

  it("computes GC over non-N bases", () => {
    const s = sequenceStats("GGN");
    expect(s.gcPercent).toBeCloseTo(100, 5);
    expect(s.ambiguous).toBe(1);
  });

  it("returns null GC for an empty/all-N sequence", () => {
    expect(sequenceStats("NN").gcPercent).toBeNull();
    expect(sequenceStats("").length).toBe(0);
  });
});

describe("toFasta", () => {
  it("wraps at 60 chars with a provenance header", () => {
    const seq = "A".repeat(130);
    const fa = toFasta("GRCh38 chr17:1-130", seq);
    const lines = fa.trim().split("\n");
    expect(lines[0]).toBe(">GRCh38 chr17:1-130");
    expect(lines[1]).toHaveLength(60);
    expect(lines[2]).toHaveLength(60);
    expect(lines[3]).toHaveLength(10);
  });
});

describe("foldSequence", () => {
  it("folds into fixed-width lines", () => {
    expect(foldSequence("A".repeat(10), 4)).toEqual(["AAAA", "AAAA", "AA"]);
  });
});
