import { describe, expect, it } from "vitest";
import type { UserTrack } from "../config";
import {
  defaultTrackName,
  detectFormat,
  filterPersistable,
  formatFromUrl,
  requiredIndexExt,
  sniffAssemblyFromText,
  validateRemoteUrl,
} from "./userTracks";

const te = (s: string) => new TextEncoder().encode(s);

describe("detectFormat — magic bytes win over filenames", () => {
  it("detects BAM by magic even with a misleading extension", () => {
    const head = new Uint8Array([0x42, 0x41, 0x4d, 0x01, 0, 0]);
    expect(detectFormat("mislabeled.bed", head)).toBe("bam");
  });

  it("detects CRAM and bigWig (both endiannesses)", () => {
    expect(detectFormat("x", new Uint8Array([0x43, 0x52, 0x41, 0x4d, 0x03]))).toBe("cram");
    expect(detectFormat("x", new Uint8Array([0x26, 0xfc, 0x8f, 0x88]))).toBe("bigwig");
    expect(detectFormat("x", new Uint8Array([0x88, 0x8f, 0xfc, 0x26]))).toBe("bigwig");
  });

  it("detects VCF and BED from text content", () => {
    expect(detectFormat("a.txt", te("##fileformat=VCFv4.2\n#CHROM\tPOS"))).toBe("vcf");
    expect(detectFormat("a.txt", te("track name=peaks\nchr17\t7660000\t7660500\n"))).toBe("bed");
    expect(detectFormat("a.txt", te("chr17\t7660000\t7660500\tpeak1\t500\t+\n"))).toBe("bed");
  });

  it("falls back to extension, and rejects unsupported formats", () => {
    expect(detectFormat("signal.bw")).toBe("bigwig");
    expect(detectFormat("sample.bam")).toBe("bam");
    expect(detectFormat("sample.cram")).toBe("cram");
    expect(detectFormat("variants.vcf.gz")).toBe("vcf");
    expect(detectFormat("notes.txt")).toBeNull();
    expect(detectFormat("table.csv")).toBeNull();
  });
});

describe("sniffAssemblyFromText", () => {
  it("recognizes GRCh38 from the reference header", () => {
    expect(sniffAssemblyFromText("##fileformat=VCFv4.2\n##reference=GRCh38.p14\n")).toBe("GRCh38");
    expect(sniffAssemblyFromText("##reference=http://x/hg38.fa\n")).toBe("GRCh38");
  });
  it("flags GRCh37/hg19 so incompatible imports are blocked", () => {
    expect(sniffAssemblyFromText("##reference=GRCh37\n")).toBe("GRCh37");
    expect(sniffAssemblyFromText("##reference=hg19\n")).toBe("GRCh37");
  });
  it("reports unknown rather than guessing", () => {
    expect(sniffAssemblyFromText("chr17\t100\t200\n")).toBe("unknown");
    expect(sniffAssemblyFromText("")).toBe("unknown");
  });
});

describe("validateRemoteUrl", () => {
  it("accepts http(s) and rejects other protocols", () => {
    expect(validateRemoteUrl("https://example.org/sample.bam").ok).toBe(true);
    expect(validateRemoteUrl("http://example.org/s.bw").ok).toBe(true);
    expect(validateRemoteUrl("ftp://example.org/s.bam").ok).toBe(false);
    expect(validateRemoteUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateRemoteUrl("not a url").ok).toBe(false);
    expect(validateRemoteUrl("   ").ok).toBe(false);
  });
});

describe("formatFromUrl and requiredIndexExt", () => {
  it("infers format from the URL path", () => {
    expect(formatFromUrl("https://x.org/data/peaks.bed")).toBe("bed");
    expect(formatFromUrl("https://x.org/data/wg.bw?token=1")).toBe("bigwig");
    expect(formatFromUrl("https://x.org/data/s.cram")).toBe("cram");
    expect(formatFromUrl("https://x.org/data/readme.html")).toBeNull();
  });
  it("knows which formats need an index", () => {
    expect(requiredIndexExt("bam")).toBe("bai");
    expect(requiredIndexExt("cram")).toBe("crai");
    expect(requiredIndexExt("bed")).toBeUndefined();
    expect(requiredIndexExt("bigwig")).toBeUndefined();
  });
});

describe("defaultTrackName", () => {
  it("strips known extensions, keeps the rest", () => {
    expect(defaultTrackName("my_experiment_results.bed")).toBe("my_experiment_results");
    expect(defaultTrackName("calls.vcf.gz")).toBe("calls");
    expect(defaultTrackName("sample.bam")).toBe("sample");
    expect(defaultTrackName("weird")).toBe("weird");
  });
});

describe("filterPersistable — privacy guard", () => {
  const mk = (over: Partial<UserTrack>): UserTrack => ({
    id: "u-1",
    name: "n",
    originalFileName: "f.bed",
    format: "bed",
    assembly: "GRCh38",
    origin: "local",
    visible: true,
    addedAt: 1,
    ...over,
  });

  it("never serializes local/blob tracks or non-http URLs", () => {
    const list = [
      mk({ id: "a", origin: "local" }),
      mk({ id: "b", origin: "remote", url: "https://example.org/x.bed" }),
      mk({ id: "c", origin: "remote", url: "file:///etc/passwd" }),
    ];
    expect(filterPersistable(list).map((t) => t.id)).toEqual(["b"]);
  });
});
