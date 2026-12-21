/**
 * Pure sequence utilities — deterministic and unit-testable.
 * The actual reference bytes come from IGV's sequence reader
 * (registered in GenomeViewer); nothing here synthesizes sequence.
 */

export function reverseComplement(seq: string): string {
  const map: Record<string, string> = {
    A: "T", T: "A", G: "C", C: "G",
    N: "N", a: "t", t: "a", g: "c", c: "g", n: "n",
  };
  let out = "";
  for (let i = seq.length - 1; i >= 0; i--) {
    out += map[seq[i]] ?? "N";
  }
  return out;
}

export interface SequenceStats {
  length: number;
  gcPercent: number | null;
  ambiguous: number;
}

/** length, GC% (over non-N bases) and ambiguous-base count */
export function sequenceStats(seq: string): SequenceStats {
  let gc = 0;
  let determined = 0;
  let ambiguous = 0;
  for (const ch of seq.toUpperCase()) {
    if (ch === "G" || ch === "C") {
      gc++;
      determined++;
    } else if (ch === "A" || ch === "T") {
      determined++;
    } else {
      ambiguous++;
    }
  }
  return {
    length: seq.length,
    gcPercent: determined > 0 ? (gc / determined) * 100 : null,
    ambiguous,
  };
}

/** FASTA with 60-char lines and a provenance-bearing header */
export function toFasta(header: string, seq: string): string {
  const lines: string[] = [`>${header}`];
  for (let i = 0; i < seq.length; i += 60) {
    lines.push(seq.slice(i, i + 60));
  }
  return lines.join("\n") + "\n";
}

/** fold a long sequence into fixed-width display lines */
export function foldSequence(seq: string, width = 60): string[] {
  const lines: string[] = [];
  for (let i = 0; i < seq.length; i += width) {
    lines.push(seq.slice(i, i + width));
  }
  return lines;
}
