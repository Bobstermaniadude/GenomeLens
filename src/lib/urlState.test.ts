import { describe, expect, it } from "vitest";
import { DEFAULT_VISIBILITY } from "../config";
import type { GenomeLocation, TrackVisibility } from "../config";
import { locationToHash, parseHash, stateToHash } from "./urlState";

const LOC: GenomeLocation = {
  assembly: "GRCh38",
  chrom: "chr17",
  start: 7_660_000,
  end: 7_680_000,
};

const CUSTOM_TRACKS: TrackVisibility = {
  ...DEFAULT_VISIBILITY,
  gencode: true,
  refseq: true,
  dnase: true,
  clinvar: false,
};

describe("location → URL", () => {
  it("encodes assembly and locus unambiguously", () => {
    expect(locationToHash(LOC)).toBe("#/genome/GRCh38/chr17:7660000-7680000");
  });

  it("omits tracks/mode for the default state (short shareable URLs)", () => {
    expect(stateToHash(LOC, DEFAULT_VISIBILITY, "gene")).toBe(
      "#/genome/GRCh38/chr17:7660000-7680000"
    );
    expect(stateToHash(LOC)).toBe("#/genome/GRCh38/chr17:7660000-7680000");
  });

  it("encodes non-default tracks in registry order", () => {
    const hash = stateToHash(LOC, CUSTOM_TRACKS);
    expect(hash).toContain("tracks=gencode,refseq,dbsnp,dnase");
    expect(hash).not.toContain("clinvar");
  });

  it("encodes a non-default mode", () => {
    expect(stateToHash(LOC, DEFAULT_VISIBILITY, "regulation")).toBe(
      "#/genome/GRCh38/chr17:7660000-7680000?mode=regulation"
    );
  });
});

describe("URL → state", () => {
  it("round-trips full state (locus + tracks + mode)", () => {
    const hash = stateToHash(LOC, CUSTOM_TRACKS, "regulation");
    const parsed = parseHash(hash);
    expect(parsed?.location).toEqual(LOC);
    expect(parsed?.tracks?.refseq).toBe(true);
    expect(parsed?.tracks?.clinvar).toBe(false);
    expect(parsed?.mode).toBe("regulation");
  });

  it("stays backward-compatible with locus-only URLs", () => {
    const parsed = parseHash("#/genome/GRCh38/chr17:7661779-7687546");
    expect(parsed?.location).toEqual({
      assembly: "GRCh38",
      chrom: "chr17",
      start: 7_661_779,
      end: 7_687_546,
    });
    expect(parsed?.tracks).toBeUndefined();
  });

  it("ignores unknown track ids and modes instead of failing", () => {
    const state = parseHash(
      "#/genome/GRCh38/chr17:7660000-7680000?tracks=gencode,bogus&mode=notamode"
    );
    expect(state?.tracks?.gencode).toBe(true);
    expect(state?.tracks?.dbsnp).toBe(false);
    expect(state?.mode).toBeUndefined();
  });

  it("rejects other assemblies rather than mixing them", () => {
    expect(parseHash("#/genome/hg19/chr17:7660000-7680000")).toBeNull();
    expect(parseHash("#/genome/GRCh37/chr17:7660000-7680000")).toBeNull();
  });

  it("rejects malformed paths", () => {
    expect(parseHash("#/genome/GRCh38")).toBeNull();
    expect(parseHash("#/genome/GRCh38/chr17")).toBeNull();
    expect(parseHash("#/genome/GRCh38/chr17:abc-def")).toBeNull();
    expect(parseHash("#/genome/GRCh38/chr99:100-200")).toBeNull();
    expect(parseHash("#/genome/GRCh38/chr17:200-100")).toBeNull();
    expect(parseHash("")).toBeNull();
  });
});
