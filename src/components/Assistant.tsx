import { useEffect, useMemo, useRef, useState } from "react";
import {
  GENOME_ASSEMBLY,
  TRACKS,
  INVESTIGATION_MODES,
  type ActiveGene,
  type GenomeLocation,
  type InvestigationModeId,
  type TrackVisibility,
  type UserTrack,
} from "../config";
import { formatLocusDisplay } from "../lib/coordinates";
import { SparkIcon, XIcon } from "./icons";
import { Caption, IconButton } from "./ui";

/**
 * Contextual research assistant. It is NOT the product — the genome
 * browser is. The assistant receives a compact, structured context
 * (§24 Phase 6) and answers only from what is actually loaded:
 * current region, selected gene, visible tracks, user tracks.
 *
 * Grounding rules:
 *  - It never invents coordinates, classifications or expression values.
 *  - It reports what a source *records*, never what it *means*.
 *  - If information isn't in the context, it says so.
 *  - State changes are offered as explicit buttons you click (§31).
 */

export interface GenomeContext {
  assembly: string;
  chrom: string;
  start: number;
  end: number;
  selectedGene: ActiveGene | null;
  visibleTracks: string[];
  userTracks: { name: string; format: string }[];
  mode: InvestigationModeId;
}

export function buildGenomeContext(args: {
  location: GenomeLocation;
  activeGene: ActiveGene | null;
  visibleTrackIds: string[];
  userTracks: UserTrack[];
  mode: InvestigationModeId;
}): GenomeContext {
  return {
    assembly: args.location.assembly,
    chrom: args.location.chrom,
    start: args.location.start,
    end: args.location.end,
    selectedGene: args.activeGene,
    visibleTracks: args.visibleTrackIds,
    userTracks: args.userTracks
      .filter((t) => t.visible)
      .map((t) => ({ name: t.name, format: t.format.toUpperCase() })),
    mode: args.mode,
  };
}

export type GenomeCommand =
  | { type: "SHOW_TRACKS"; trackIds: string[]; label: string }
  | { type: "HIDE_TRACKS"; trackIds: string[]; label: string };

interface AssistantReply {
  text: string[];
  commands: GenomeCommand[];
}

const REG_TRACKS = ["dnase", "h3k27ac"];
const VAR_TRACKS = ["dbsnp", "clinvar"];

function trackName(id: string): string {
  return TRACKS.find((t) => t.id === id)?.name ?? id;
}

/** deterministic, evidence-grounded response engine */
export function answerQuestion(ctx: GenomeContext, raw: string): AssistantReply {
  const q = raw.trim().toLowerCase();

  const locus = formatLocusDisplay({
    assembly: ctx.assembly as "GRCh38",
    chrom: ctx.chrom,
    start: ctx.start,
    end: ctx.end,
  });

  const visibleNames = ctx.visibleTracks.map(trackName);
  const hasReg = REG_TRACKS.some((t) => ctx.visibleTracks.includes(t));
  const hasVar = VAR_TRACKS.some((t) => ctx.visibleTracks.includes(t));

  /* "what am I looking at?" / region summary */
  if (/(what|where).*(look|region|viewing|am i)/.test(q) || q.includes("where am i")) {
    const text = [
      `You are viewing ${locus} on assembly ${ctx.assembly}.`,
      ctx.selectedGene
        ? `The selected gene is ${ctx.selectedGene.symbol}.`
        : "No gene is selected — click a gene model to select one.",
      `Visible tracks: ${visibleNames.length ? visibleNames.join(", ") : "none"}.`,
      ctx.userTracks.length
        ? `Your data: ${ctx.userTracks.map((u) => `${u.name} (${u.format})`).join(", ")}.`
        : "No user data is loaded.",
    ];
    return { text, commands: [] };
  }

  /* "what genes are here?" */
  if (q.includes("gene")) {
    if (ctx.selectedGene) {
      return {
        text: [
          `${ctx.selectedGene.symbol} is selected, spanning ${formatLocusDisplay({
            assembly: ctx.assembly as "GRCh38",
            chrom: ctx.selectedGene.chrom,
            start: ctx.selectedGene.start,
            end: ctx.selectedGene.end,
          })}.`,
          ctx.visibleTracks.includes("gencode")
            ? "GENCODE is showing its transcripts and exon structure."
            : "Enable GENCODE to see its transcript structure.",
        ],
        commands: ctx.visibleTracks.includes("gencode")
          ? []
          : [{ type: "SHOW_TRACKS", trackIds: ["gencode"], label: "Enable GENCODE" }],
      };
    }
    return {
      text: [
        "I can't list individual genes from the current context — the gene annotation lives in the GENCODE track.",
        ctx.visibleTracks.includes("gencode")
          ? "GENCODE is visible: click any gene model to select it, and I'll describe it."
          : "Enable GENCODE to see gene models in this region.",
      ],
      commands: ctx.visibleTracks.includes("gencode")
        ? []
        : [{ type: "SHOW_TRACKS", trackIds: ["gencode"], label: "Enable GENCODE" }],
    };
  }

  /* "what variants are visible?" */
  if (q.includes("variant") || q.includes("clinvar") || q.includes("dbsnp")) {
    const text = [
      hasVar
        ? `Variation tracks are visible: ${VAR_TRACKS.filter((t) => ctx.visibleTracks.includes(t))
            .map(trackName)
            .join(", ")}.`
        : "No variation tracks are currently visible.",
      "dbSNP catalogs reported variants; ClinVar shows submitted clinical interpretations with review status.",
      "Click a variant marker to see its record. Presence in dbSNP does not by itself indicate clinical significance.",
    ];
    return {
      text,
      commands: hasVar
        ? []
        : [{ type: "SHOW_TRACKS", trackIds: VAR_TRACKS, label: "Enable dbSNP + ClinVar" }],
    };
  }

  /* "what regulatory evidence is there?" */
  if (q.includes("regulat") || q.includes("atac") || q.includes("dnase") || q.includes("h3k27ac") || q.includes("accessib") || q.includes("enhancer") || q.includes("chromatin")) {
    const text = [
      hasReg
        ? `Regulatory signal is visible: ${REG_TRACKS.filter((t) => ctx.visibleTracks.includes(t))
            .map(trackName)
            .join(", ")}.`
        : "No regulatory tracks are currently visible.",
      "These show chromatin accessibility (DNase) and H3K27ac signal in GM12878 cells. High signal is evidence of accessible/active chromatin — it does not by itself identify a specific enhancer.",
    ];
    return {
      text,
      commands: hasReg
        ? []
        : [{ type: "SHOW_TRACKS", trackIds: REG_TRACKS, label: "Enable regulation tracks" }],
    };
  }

  /* "what tracks are visible?" */
  if (q.includes("track")) {
    return {
      text: [
        visibleNames.length
          ? `Visible: ${visibleNames.join(", ")}.`
          : "No tracks are currently visible.",
        ctx.userTracks.length
          ? `Your data: ${ctx.userTracks.map((u) => u.name).join(", ")}.`
          : "No user data is loaded.",
      ],
      commands: [],
    };
  }

  /* expression */
  if (q.includes("express") || q.includes("gtex") || q.includes("tissue")) {
    if (!ctx.selectedGene) {
      return {
        text: [
          "Expression is shown per gene in the GTEx panel. Select a gene first (click a gene model), then open its details.",
        ],
        commands: [],
      };
    }
    const gtexOn = ctx.visibleTracks.includes("gtex");
    return {
      text: [
        gtexOn
          ? `Open the details panel for ${ctx.selectedGene.symbol} to see GTEx median TPM across tissues.`
          : "The GTEx expression panel is switched off.",
      ],
      commands: gtexOn
        ? []
        : [{ type: "SHOW_TRACKS", trackIds: ["gtex"], label: "Enable GTEx expression" }],
    };
  }

  /* default — honest limitation */
  return {
    text: [
      "I answer from the current GenomeLens context: the region, the selected gene, and the visible tracks.",
      `Right now: ${locus}${ctx.selectedGene ? `, gene ${ctx.selectedGene.symbol}` : ""}, ${visibleNames.length} track${visibleNames.length === 1 ? "" : "s"} visible.`,
      "I don't have enough information to determine that — I won't guess. Try asking about the region, genes, variants, regulation, or expression.",
    ],
    commands: [],
  };
}

export function AssistantPanel({
  open,
  context,
  onCommand,
  onClose,
}: {
  open: boolean;
  context: GenomeContext;
  onCommand: (cmd: GenomeCommand) => void;
  onClose: () => void;
}) {
  const [input, setInput] = useState("");
  const [exchange, setExchange] = useState<{ q: string; reply: AssistantReply }[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  /* context freshness: note the locus the answers were grounded in */
  const contextKey = useMemo(
    () => `${context.chrom}:${context.start}-${context.end}:${context.selectedGene?.symbol ?? ""}`,
    [context]
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [exchange]);

  if (!open) return null;

  const ask = (question: string) => {
    const q = question.trim();
    if (!q) return;
    setExchange((prev) => [...prev, { q, reply: answerQuestion(context, q) }]);
    setInput("");
  };

  const suggestions = [
    "What am I looking at?",
    context.selectedGene ? `Tell me about ${context.selectedGene.symbol}` : "What genes are in this region?",
    "What variants are visible here?",
    "What regulatory evidence is there?",
  ];

  return (
    <aside
      role="dialog"
      aria-label="Research assistant"
      className="anim-panel fixed inset-y-0 right-0 z-40 flex w-[380px] max-w-[94vw] flex-col border-l border-line2 bg-panel shadow-[-12px_0_28px_-20px_rgba(22,28,35,0.45)]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-accent"><SparkIcon size={14} /></span>
          <span className="font-display text-[14px] font-extrabold tracking-tight text-ink">
            Ask about this region
          </span>
        </div>
        <IconButton label="Close assistant" onClick={onClose}>
          <XIcon size={13} />
        </IconButton>
      </div>

      <div className="shrink-0 border-b border-line bg-panel2/60 px-4 py-2">
        <p className="tnum font-mono text-[10.5px] text-mute">
          {formatLocusDisplay({ assembly: "GRCh38", chrom: context.chrom, start: context.start, end: context.end })}
          {context.selectedGene ? ` · ${context.selectedGene.symbol}` : ""}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {exchange.length === 0 ? (
          <div>
            <p className="text-[12px] leading-relaxed text-ink2">
              I answer from the genomic context currently loaded — region, selected gene, and
              visible tracks. I won't invent data I can't see.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => ask(s)}
                  className="border border-line2 bg-panel px-2.5 py-1.5 text-left text-[11.5px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {exchange.map((e, i) => (
              <div key={`${contextKey}-${i}`}>
                <p className="text-right">
                  <span className="inline-block border border-accent/40 bg-accent-soft px-2.5 py-1.5 text-[12px] text-ink">
                    {e.q}
                  </span>
                </p>
                <div className="mt-1.5 space-y-1.5 border-l-2 border-line pl-3">
                  {e.reply.text.map((line, j) => (
                    <p key={j} className="text-[12px] leading-relaxed text-ink2">{line}</p>
                  ))}
                  {e.reply.commands.map((cmd) => (
                    <button
                      key={cmd.label}
                      type="button"
                      onClick={() => onCommand(cmd)}
                      className="inline-flex items-center gap-1.5 border border-accent bg-panel px-2.5 py-1 font-mono text-[11px] font-semibold text-accent-deep transition-colors duration-100 hover:bg-accent hover:text-panel"
                    >
                      {cmd.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <form
        className="flex shrink-0 items-center gap-2 border-t border-line bg-panel2/60 px-3 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <label htmlFor="assistant-input" className="sr-only">Ask about this region</label>
        <input
          id="assistant-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="What would you like to understand?"
          className="h-[30px] min-w-0 flex-1 border border-line2 bg-panel px-2.5 text-[12.5px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
        />
        <button
          type="submit"
          disabled={!input.trim()}
          className="border border-accent bg-accent px-3 py-1.5 text-[12px] font-semibold text-panel transition-colors duration-100 hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-40"
        >
          Ask
        </button>
      </form>
    </aside>
  );
}
