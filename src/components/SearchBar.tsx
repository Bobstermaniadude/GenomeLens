import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  GENE_SEARCH_SOURCE,
  VARIANT_SEARCH_SOURCE,
  isRsId,
  searchGenes,
  searchVariant,
} from "../lib/api";
import {
  expandPosition,
  formatInt,
  formatSpan,
  padGeneRegion,
  parseLocus,
} from "../lib/coordinates";
import { SearchIcon, XIcon } from "./icons";
import { Badge, Kbd, type Tone } from "./ui";

/**
 * Universal search. Responsible ONLY for resolving a query into a
 * navigation payload — rendering and navigation live upstream:
 *
 *   SearchBar → parseLocus / searchGenes / searchVariant → onQuerySubmit
 *
 * Debounced (250 ms), stale requests aborted, resolved genes cached.
 */

export interface SearchSubmitPayload {
  locus: string;
  gene?: { symbol: string; ensemblId?: string; chrom: string; start: number; end: number; strand: number };
}

type Item =
  | { kind: "region"; label: string; detail: string; locus: string }
  | {
      kind: "gene";
      label: string;
      detail: string;
      locus: string;
      symbol: string;
      ensemblId?: string;
      strand: number;
    }
  | { kind: "variant"; label: string; detail: string; locus: string };

const KIND_TONE: Record<Item["kind"], Tone> = {
  region: "warn",
  gene: "accent",
  variant: "bad",
};

const KIND_LABEL: Record<Item["kind"], string> = {
  region: "Region",
  gene: "Gene",
  variant: "Variant",
};

export function SearchBar({
  inputRef,
  onSubmit,
}: {
  inputRef: RefObject<HTMLInputElement>;
  onSubmit: (payload: SearchSubmitPayload) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  /* debounced resolution; each keystroke aborts the previous request
     so the final query always wins (no racing stale responses) */
  useEffect(() => {
    abortRef.current?.abort();
    const q = query.trim();
    if (!q) {
      setItems([]);
      setError(null);
      setBusy(false);
      return;
    }

    const parsed = parseLocus(q);

    if (parsed.kind === "region") {
      setItems([
        {
          kind: "region",
          label: q,
          detail: `${formatSpan(parsed.end - parsed.start)}`,
          locus: `${parsed.chrom}:${parsed.start}-${parsed.end}`,
        },
      ]);
      setError(null);
      setBusy(false);
      return;
    }

    if (parsed.kind === "position") {
      const loc = expandPosition(parsed.chrom, parsed.position);
      setItems([
        {
          kind: "region",
          label: q,
          detail: `position · ${loc.chrom}:${formatInt(loc.start)}–${formatInt(loc.end)} shown`,
          locus: `${loc.chrom}:${loc.start}-${loc.end}`,
        },
      ]);
      setError(null);
      setBusy(false);
      return;
    }

    if (parsed.kind === "invalid" && q.includes(":")) {
      setItems([]);
      setError("That genomic coordinate is not valid for GRCh38.");
      setBusy(false);
      return;
    }

    /* gene / variant path — needs the network */
    if (q.length < 2) {
      setItems([]);
      setError(null);
      setBusy(false);
      return;
    }

    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const timer = window.setTimeout(async () => {
      try {
        let next: Item[] = [];

        if (isRsId(q)) {
          const v = await searchVariant(q, controller.signal);
          if (controller.signal.aborted) return;
          if (v) {
            const loc = padGeneRegion(v.chrom, v.start, v.end, 0.5);
            next = [
              {
                kind: "variant",
                label: v.rsId,
                detail: `${v.chrom}:${formatInt(v.start)} · ${VARIANT_SEARCH_SOURCE}`,
                locus: `${loc.chrom}:${loc.start}-${loc.end}`,
              },
            ];
          } else {
            setItems([]);
            setError(`No matching variant found for “${q}”.`);
            setBusy(false);
            return;
          }
        } else {
          const genes = await searchGenes(q, controller.signal);
          if (controller.signal.aborted) return;
          if (genes.length === 0) {
            setItems([]);
            setError(`No matching gene found for “${q}”.`);
            setBusy(false);
            return;
          }
          next = genes.map((g) => {
            const loc = padGeneRegion(g.chrom, g.start, g.end);
            return {
              kind: "gene" as const,
              label: g.symbol,
              detail: `${g.chrom} · ${formatInt(g.start)}–${formatInt(g.end)}${g.name ? ` · ${g.name}` : ""}`,
              locus: `${loc.chrom}:${loc.start}-${loc.end}`,
              symbol: g.symbol,
              ensemblId: g.ensemblId,
              strand: g.strand,
            };
          });
        }

        setItems(next);
        setError(null);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setItems([]);
        setError(
          "We couldn't resolve that query right now. Try a genomic coordinate instead."
        );
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  /* close on outside click */
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const parsedPreview = useMemo(() => parseLocus(query), [query]);

  const pick = (item: Item) => {
    const payload: SearchSubmitPayload = { locus: item.locus };
    if (item.kind === "gene") {
      payload.gene = {
        symbol: item.symbol,
        ensemblId: item.ensemblId,
        chrom: item.locus.split(":")[0],
        start: Number(item.locus.split(":")[1].split("-")[0]),
        end: Number(item.locus.split(":")[1].split("-")[1]),
        strand: item.strand,
      };
    }
    onSubmit(payload);
    setQuery(item.label);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(items.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      if (items[active]) pick(items[active]);
      else if (parsedPreview.kind === "region" || parsedPreview.kind === "position") {
        const loc =
          parsedPreview.kind === "region"
            ? `${parsedPreview.chrom}:${parsedPreview.start}-${parsedPreview.end}`
            : (() => {
                const l = expandPosition(parsedPreview.chrom, parsedPreview.position);
                return `${l.chrom}:${l.start}-${l.end}`;
              })();
        onSubmit({ locus: loc });
        setOpen(false);
      }
    } else if (e.key === "Escape") {
      setQuery("");
      setOpen(false);
    }
  };

  const showList = open && query.trim().length > 0;

  return (
    <div ref={rootRef} className="relative min-w-0 max-w-[560px] flex-1">
      <label htmlFor="genome-search" className="sr-only">
        Search a gene, variant, or genomic coordinate
      </label>
      <div
        className={`flex h-[30px] items-center gap-2 border bg-panel2 px-2.5 transition-colors duration-100 ${
          showList ? "border-accent" : "border-line2 focus-within:border-accent"
        }`}
      >
        <span className="shrink-0 text-mute">
          <SearchIcon size={13} />
        </span>
        <input
          id="genome-search"
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={showList}
          aria-controls="genome-search-list"
          aria-autocomplete="list"
          placeholder="Search a gene, variant, or genomic coordinate"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-ink placeholder:font-sans placeholder:text-faint focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="shrink-0 text-mute transition-colors duration-100 hover:text-ink"
          >
            <XIcon size={12} />
          </button>
        ) : (
          <span className="hidden shrink-0 sm:block">
            <Kbd>/</Kbd>
          </span>
        )}
      </div>

      {showList ? (
        <div
          id="genome-search-list"
          role="listbox"
          className="anim-pop absolute left-0 right-0 top-full z-50 mt-1 border border-line2 bg-panel shadow-[0_10px_24px_-16px_rgba(22,28,35,0.5)]"
        >
          {busy ? (
            <p className="px-3 py-2.5 font-mono text-[11.5px] text-mute" role="status">
              Searching…
            </p>
          ) : null}

          {!busy && error ? (
            <p className="px-3 py-2.5 text-[12px] text-bad" role="alert">
              {error}
            </p>
          ) : null}

          {!busy && !error && items.length === 0 ? (
            <p className="px-3 py-2.5 text-[12px] text-mute">Nothing matches yet.</p>
          ) : null}

          {!busy &&
            items.map((item, i) => (
              <button
                key={item.kind + item.label + i}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(item)}
                className={`flex w-full items-baseline gap-2.5 border-b border-line/70 px-3 py-2 text-left transition-colors duration-75 last:border-b-0 ${
                  i === active ? "bg-accent-soft/70" : "bg-panel"
                }`}
              >
                <span className="w-[170px] shrink-0 truncate font-mono text-[12px] font-semibold text-ink">
                  {item.label}
                </span>
                <Badge tone={KIND_TONE[item.kind]}>{KIND_LABEL[item.kind]}</Badge>
                <span className="tnum min-w-0 flex-1 truncate font-mono text-[11px] text-mute">
                  {item.detail}
                </span>
              </button>
            ))}

          <p className="border-t border-line bg-panel2 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
            {GENE_SEARCH_SOURCE}
          </p>
        </div>
      ) : null}
    </div>
  );
}
