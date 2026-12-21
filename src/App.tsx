import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_LOCATION,
  GENOME_ASSEMBLY,
  INVESTIGATION_MODES,
  TRACK_DATA_URLS,
  TRACKS,
  toIgvTrackConfig,
  type ActiveGene,
  type DetailContent,
  type FeatureSelection,
  type GenomeLocation,
  type InvestigationMode,
  type ManagedTrack,
  type TrackDef,
  type UserTrack,
} from "./config";
import { useGenomeState } from "./hooks/useGenomeState";
import { userTrackIgvConfig } from "./lib/userTracks";
import { clampRegion, formatLocusCopy, formatLocusDisplay, formatSpan } from "./lib/coordinates";
import { GenomeViewer, type ViewerStatus } from "./components/GenomeViewer";
import { SearchBar, type SearchSubmitPayload } from "./components/SearchBar";
import { TrackSelector } from "./components/TrackSelector";
import { ImportDialog } from "./components/ImportDialog";
import {
  DetailPanel,
  geneDetail,
  variantDetail,
  trackDetail,
  userFeatureDetail,
} from "./components/DetailPanel";
import { ResearchToolsPanel, type ToolId } from "./components/ResearchTools";
import { AssistantPanel, buildGenomeContext } from "./components/Assistant";
import {
  ChevronDownIcon,
  CrosshairIcon,
  DnaIcon,
  LayersIcon,
  LogoMark,
  PlusIcon,
  SparkIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./components/icons";
import { Badge, Caption, IconButton, LoadingState, ErrorState, copyText } from "./components/ui";

const VARIANT_TRACKS = new Set(["dbsnp", "clinvar"]);
const GENE_TRACKS = new Set(["gencode", "refseq"]);

export default function App() {
  const state = useGenomeState(DEFAULT_LOCATION);
  const {
    location,
    tracks,
    trackRuntime,
    mode,
    userTracks,
    activeGene,
    navigate,
    toggleTrack,
    enterMode,
    setActiveGene,
    retryTrackById,
    markTrackUnavailable,
    addUserTrack,
    removeUserTrack,
    toggleUserTrack,
    renameUserTrack,
  } = state;

  const [detail, setDetail] = useState<DetailContent | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<ToolId>("share");
  const [viewerStatus, setViewerStatus] = useState<ViewerStatus>("loading");
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [modeNote, setModeNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  /* ——— managed tracks: registry + user, as IGV configs ——— */
  const managedTracks: ManagedTrack[] = useMemo(() => {
    const registry = TRACKS.filter((def) => def.kind === "igv" && tracks[def.id])
      .map((def) => {
        const url = trackRuntime[def.id]?.url ?? TRACK_DATA_URLS[def.id]?.[0];
        if (!url) return null;
        return { id: def.id, url, config: toIgvTrackConfig(def, url) };
      })
      .filter((t): t is ManagedTrack => t !== null);
    const user = userTracks
      .filter((t) => t.visible)
      .map((t) => ({
        id: `user:${t.id}`,
        url: t.origin === "local" ? (t.file?.name ?? t.id) : (t.url ?? t.id),
        config: userTrackIgvConfig(t),
      }));
    return [...registry, ...user];
  }, [tracks, trackRuntime, userTracks]);

  /* ——— search → navigation ——— */
  const handleSearchSubmit = useCallback(
    (payload: SearchSubmitPayload) => {
      const [chromPart, coords] = payload.locus.split(":");
      const [s, e] = (coords ?? "").split("-").map((n: string) => Number(n));
      if (!chromPart || !Number.isFinite(s) || !Number.isFinite(e)) return;
      if (payload.gene) {
        setActiveGene({
          symbol: payload.gene.symbol,
          ensemblId: payload.gene.ensemblId,
          chrom: payload.gene.chrom,
          start: payload.gene.start,
          end: payload.gene.end,
          strand: payload.gene.strand,
        });
      }
      setDetail(null);
      navigate({ assembly: "GRCh38", chrom: chromPart, start: s, end: e }, { push: true });
    },
    [navigate, setActiveGene]
  );

  /* ——— viewer locus changes (pan/zoom) → shared state, no history spam ——— */
  const handleLocusChange = useCallback(
    (loc: GenomeLocation) => {
      navigate(loc, { push: false });
      setActiveGene((g) => {
        if (!g) return g;
        const overlaps = g.chrom === loc.chrom && loc.start < g.end && loc.end > g.start;
        return overlaps ? g : null;
      });
    },
    [navigate, setActiveGene]
  );

  /* ——— gene quick actions ——— */
  const geneActions = useCallback(
    (gene: ActiveGene) => [
      {
        label: "Zoom to gene",
        run: () =>
          navigate(
            clampRegion({ assembly: "GRCh38", chrom: gene.chrom, start: gene.start, end: gene.end }),
            { push: true }
          ),
      },
      {
        label: "±10 kb context",
        run: () =>
          navigate(
            clampRegion({
              assembly: "GRCh38",
              chrom: gene.chrom,
              start: gene.start - 10_000,
              end: gene.end + 10_000,
            }),
            { push: true }
          ),
      },
    ],
    [navigate]
  );

  /* ——— feature click → detail panel ——— */
  const handleFeatureClick = useCallback(
    (feature: FeatureSelection) => {
      if (GENE_TRACKS.has(feature.trackId)) {
        const gene: ActiveGene =
          activeGene && activeGene.symbol === feature.name
            ? activeGene
            : {
                symbol: feature.name,
                chrom: feature.chrom,
                start: feature.start,
                end: feature.end,
                strand: typeof feature.strand === "number" ? feature.strand : undefined,
              };
        setActiveGene(gene);
        setDetail(geneDetail(feature, gene, geneActions(gene)));
      } else if (VARIANT_TRACKS.has(feature.trackId)) {
        const overlap =
          activeGene &&
          activeGene.chrom === feature.chrom &&
          feature.start <= activeGene.end &&
          feature.end >= activeGene.start
            ? activeGene
            : null;
        const regulationVisible = Boolean(tracks.dnase || tracks.h3k27ac);
        setDetail(variantDetail(feature, overlap, regulationVisible));
      } else if (feature.trackId.startsWith("user:")) {
        const track = userTracks.find((t) => `user:${t.id}` === feature.trackId);
        if (track) setDetail(userFeatureDetail(track, feature));
      }
      setAssistantOpen(false);
      setToolsOpen(false);
    },
    [activeGene, tracks, userTracks, geneActions, setActiveGene]
  );

  /* ——— track info ——— */
  const handleTrackInfo = useCallback((def: TrackDef) => {
    const content = trackDetail(def.id);
    if (content) setDetail(content);
  }, []);

  /* ——— research assistant context + commands ——— */
  const visibleTrackIds = useMemo(() => TRACKS.filter((t) => tracks[t.id]).map((t) => t.id), [tracks]);
  const genomeContext = useMemo(
    () =>
      buildGenomeContext({
        location,
        activeGene,
        visibleTrackIds,
        userTracks,
        mode,
      }),
    [location, activeGene, visibleTrackIds, userTracks, mode]
  );

  const handleCommand = useCallback(
    (cmd: { type: string; trackIds?: string[]; label?: string }) => {
      if (cmd.type === "SHOW_TRACKS" && cmd.trackIds) {
        for (const id of cmd.trackIds) {
          if (!tracks[id]) toggleTrack(id);
        }
        setModeNote(`Enabled: ${(cmd.trackIds as string[]).map((id) => TRACKS.find((t) => t.id === id)?.name ?? id).join(", ")}.`);
      } else if (cmd.type === "HIDE_TRACKS" && cmd.trackIds) {
        for (const id of cmd.trackIds) {
          if (tracks[id]) toggleTrack(id);
        }
      }
    },
    [tracks, toggleTrack]
  );

  /* ——— keyboard: "/" focuses search, Esc dismisses top layer ——— */
  useEffectKey(() => {
    if (detail) setDetail(null);
    else if (assistantOpen) setAssistantOpen(false);
    else if (toolsOpen) setToolsOpen(false);
    else if (selectorOpen) setSelectorOpen(false);
    else if (importOpen) setImportOpen(false);
  }, [detail, assistantOpen, toolsOpen, selectorOpen, importOpen]);

  const activeCount = TRACKS.filter((t) => tracks[t.id]).length;
  const currentMode = INVESTIGATION_MODES.find((m) => m.id === mode)!;
  const span = location.end - location.start;

  const copyCoords = async () => {
    if (await copyText(formatLocusCopy(location))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };

  const openTools = (tool: ToolId) => {
    setDetail(null);
    setAssistantOpen(false);
    setSelectorOpen(false);
    setActiveTool(tool);
    setToolsOpen((v) => (activeTool === tool ? !v : true));
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-paper text-ink">
      {/* ——— app header ——— */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel px-3 sm:px-4">
        <div className="flex items-center gap-2">
          <span className="text-accent"><LogoMark size={20} /></span>
          <span className="font-display text-[16px] font-extrabold tracking-tight text-ink">
            GenomeLens
          </span>
        </div>
        <div className="flex min-w-0 flex-1 justify-center px-2">
          <SearchBar inputRef={searchInputRef} onSubmit={handleSearchSubmit} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge tone="accent" className="hidden sm:inline-flex">{GENOME_ASSEMBLY.id}/{GENOME_ASSEMBLY.alias}</Badge>
          <IconButton
            label="Research assistant"
            active={assistantOpen}
            onClick={() => {
              setAssistantOpen((v) => !v);
              setToolsOpen(false);
              setDetail(null);
            }}
          >
            <SparkIcon size={14} />
          </IconButton>
        </div>
      </header>

      {/* ——— context header: where am I? ——— */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line bg-panel px-3 py-2 sm:px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate font-display text-[18px] font-extrabold leading-none tracking-tight text-ink">
              {activeGene ? activeGene.symbol : "Genomic region"}
            </h1>
            <Badge tone="neutral">{GENOME_ASSEMBLY.id}</Badge>
          </div>
          <p className="tnum mt-1 font-mono text-[11.5px] leading-none text-mute" aria-live="polite">
            {formatLocusDisplay(location)}
            <span className="mx-1.5 text-line2">·</span>
            {formatSpan(span)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <ModeSelector mode={mode} onEnter={(m) => { enterMode(m); setModeNote(`${m.label} mode: showing ${m.tracks.map((id) => TRACKS.find((t) => t.id === id)?.name ?? id).join(", ")}.`); }} />
          <button
            type="button"
            onClick={copyCoords}
            className={`h-[26px] border px-2 font-mono text-[11px] transition-colors duration-100 ${
              copied ? "border-good/50 bg-good/10 text-good" : "border-line2 bg-panel text-ink2 hover:border-accent hover:text-accent-deep"
            }`}
            aria-label="Copy current coordinates"
          >
            {copied ? "copied" : "copy"}
          </button>
          <button
            type="button"
            onClick={() => openTools("sequence")}
            className="inline-flex h-[26px] items-center gap-1.5 border border-line2 bg-panel px-2 text-[12px] font-medium text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
          >
            <DnaIcon size={12} /> <span className="hidden sm:inline">Sequence</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportOpen(true);
              setDetail(null);
              setSelectorOpen(false);
            }}
            className="inline-flex h-[26px] items-center gap-1.5 border border-accent bg-panel px-2 text-[12px] font-semibold text-accent-deep transition-colors duration-100 hover:bg-accent hover:text-panel"
          >
            <PlusIcon size={12} /> Add data
          </button>
        </div>
      </div>

      {/* mode note */}
      {modeNote ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-accent-soft/50 px-3 py-1.5 sm:px-4">
          <p className="text-[11.5px] text-accent-deep">{modeNote}</p>
          <button
            type="button"
            aria-label="Dismiss mode note"
            onClick={() => setModeNote(null)}
            className="shrink-0 text-mute transition-colors duration-100 hover:text-ink"
          >
            ✕
          </button>
        </div>
      ) : null}

      {/* ——— genome viewer ——— */}
      <main className="flex min-h-0 flex-1 flex-col p-2.5 sm:p-3">
        <section
          aria-label="Genome viewer"
          className="flex min-h-0 flex-1 flex-col border border-line2 bg-panel"
        >
          {/* toolbar */}
          <div className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-line px-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Caption>Genome viewer</Caption>
              <Badge tone="accent">{GENOME_ASSEMBLY.id}</Badge>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <span className="tnum hidden font-mono text-[11px] text-mute md:block">
                span {formatSpan(span)} · {span.toLocaleString("en-US")} bp
              </span>
              <ViewerControls location={location} onNavigate={navigate} />
            </div>
          </div>

          {/* IGV surface */}
          <div className="relative min-h-0 flex-1">
            <GenomeViewer
              key={attempt}
              location={location}
              tracks={managedTracks}
              reloadToken={reloadToken}
              onLocusChange={handleLocusChange}
              onFeatureClick={handleFeatureClick}
              onTrackUnavailable={markTrackUnavailable}
              onStatus={(s, detail) => {
                setViewerStatus(s);
                if (detail) setStatusDetail(detail);
              }}
            />
            {viewerStatus === "loading" ? (
              <div className="absolute inset-0 z-10 bg-panel">
                <LoadingState label={statusDetail ?? "Initializing genome viewer · fetching GRCh38 reference…"} />
              </div>
            ) : null}
            {viewerStatus === "error" ? (
              <div className="absolute inset-0 z-10 bg-panel">
                <ErrorState
                  title="Genome viewer couldn't be initialized."
                  hint="None of the GRCh38 reference mirrors could be reached from this network. Retry, or check that external data hosts aren't blocked."
                  actionLabel="Retry"
                  onAction={() => {
                    setStatusDetail(null);
                    setAttempt((a) => a + 1);
                    setViewerStatus("loading");
                  }}
                />
              </div>
            ) : null}
          </div>

          {/* status bar */}
          <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-t border-line bg-panel2/60 px-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSelectorOpen((v) => !v);
                  setDetail(null);
                  setToolsOpen(false);
                  setAssistantOpen(false);
                }}
                className="flex items-center gap-2 text-[12.5px] text-ink2 transition-colors duration-100 hover:text-accent-deep"
                aria-label={`Tracks — ${activeCount} active. Open track list`}
              >
                <span className="text-mute"><LayersIcon size={14} /></span>
                <span className="hidden sm:inline">Tracks</span>
                <span className="tnum font-mono text-[11px] text-mute">{activeCount} of {TRACKS.length}</span>
              </button>
              {userTracks.length > 0 ? (
                <span className="tnum hidden font-mono text-[11px] text-faint sm:inline">
                  · your data: {userTracks.filter((t) => t.visible).length}
                </span>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => openTools("records")}
                className="h-[24px] border border-line2 bg-panel px-2 font-mono text-[10.5px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
              >
                Records
              </button>
              <button
                type="button"
                onClick={() => openTools("liftover")}
                className="h-[24px] border border-line2 bg-panel px-2 font-mono text-[10.5px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
              >
                LiftOver
              </button>
              <button
                type="button"
                onClick={() => openTools("share")}
                className="h-[24px] border border-line2 bg-panel px-2 font-mono text-[10.5px] text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
              >
                Share
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* provenance footer */}
      <footer className="flex h-6 shrink-0 items-center justify-between gap-4 border-t border-line bg-panel px-3 sm:px-4">
        <span className="truncate font-mono text-[9.5px] uppercase tracking-[0.08em] text-faint">
          indexed BigBed/BigWig · region-based retrieval · {GENOME_ASSEMBLY.id} only
        </span>
        <span className="hidden shrink-0 font-mono text-[9.5px] text-faint md:block">
          mode: {currentMode.label}
        </span>
      </footer>

      {/* ——— overlays ——— */}
      <TrackSelector
        open={selectorOpen}
        tracks={tracks}
        trackRuntime={trackRuntime}
        userTracks={userTracks}
        onToggle={toggleTrack}
        onTrackInfo={handleTrackInfo}
        onRetry={(id) => {
          setReloadToken((t) => t + 1);
          retryTrackById(id);
        }}
        onToggleUser={toggleUserTrack}
        onRemoveUser={removeUserTrack}
        onRenameUser={renameUserTrack}
        onOpenImport={() => {
          setSelectorOpen(false);
          setImportOpen(true);
        }}
        onClose={() => setSelectorOpen(false)}
      />

      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onAdd={(track: UserTrack) => {
          addUserTrack(track);
          setModeNote(
            track.origin === "local"
              ? `${track.name} added — local files live in this browser session only.`
              : `${track.name} added — fetched from your remote URL.`
          );
        }}
      />

      <AssistantPanel
        open={assistantOpen}
        context={genomeContext}
        onCommand={handleCommand}
        onClose={() => setAssistantOpen(false)}
      />

      <ResearchToolsPanel
        open={toolsOpen}
        tool={activeTool}
        location={location}
        tracks={tracks}
        mode={mode}
        userTracks={userTracks}
        onToolChange={setActiveTool}
        onClose={() => setToolsOpen(false)}
      />

      {detail ? (
        <DetailPanel
          content={detail}
          onClose={() => setDetail(null)}
          expressionEnabled={Boolean(tracks.gtex)}
        />
      ) : null}
    </div>
  );
}

/* ——— small helpers ——— */

function useEffectKey(handler: () => void, deps: unknown[]) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handlerRef.current();
      if (e.key === "/" && !e.ctrlKey && !e.metaKey) {
        const el = document.activeElement;
        const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
        if (!typing) {
          e.preventDefault();
          const input = document.getElementById("genome-search") as HTMLInputElement | null;
          input?.focus();
          input?.select();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

function ModeSelector({
  mode,
  onEnter,
}: {
  mode: string;
  onEnter: (m: InvestigationMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = INVESTIGATION_MODES.find((m) => m.id === mode)!;
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-[26px] items-center gap-1.5 border px-2 transition-colors duration-100 ${
          open ? "border-accent bg-accent-soft" : "border-line2 bg-panel hover:bg-panel2"
        }`}
      >
        <Caption>{current.label}</Caption>
        <ChevronDownIcon size={11} className={`text-mute transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <ul
          role="listbox"
          aria-label="Investigation mode"
          className="anim-pop absolute right-0 top-full z-50 mt-1.5 w-[250px] border border-line2 bg-panel shadow-[0_10px_24px_-16px_rgba(22,28,35,0.5)]"
        >
          {INVESTIGATION_MODES.map((m) => (
            <li key={m.id} role="option" aria-selected={m.id === mode}>
              <button
                type="button"
                onClick={() => {
                  onEnter(m);
                  setOpen(false);
                }}
                className={`w-full border-b border-line/70 px-3 py-2 text-left transition-colors duration-75 last:border-b-0 ${
                  m.id === mode ? "bg-accent-soft/70" : "hover:bg-panel2"
                }`}
              >
                <span className="block font-display text-[12.5px] font-bold leading-tight text-ink">{m.label}</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-mute">{m.description}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ViewerControls({
  location,
  onNavigate,
}: {
  location: GenomeLocation;
  onNavigate: (loc: GenomeLocation, opts?: { push?: boolean }) => void;
}) {
  const span = location.end - location.start;
  const zoom = (factor: number) => {
    const center = (location.start + location.end) / 2;
    const newSpan = Math.min(Math.max(span * factor, 1_000), 250_000_000);
    onNavigate(
      clampRegion({
        assembly: "GRCh38",
        chrom: location.chrom,
        start: Math.round(center - newSpan / 2),
        end: Math.round(center + newSpan / 2),
      }),
      { push: false }
    );
  };
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Viewer navigation">
      <IconButton label="Zoom out" onClick={() => zoom(2)}>
        <ZoomOutIcon size={13} />
      </IconButton>
      <IconButton label="Zoom in" onClick={() => zoom(0.5)}>
        <ZoomInIcon size={13} />
      </IconButton>
      <IconButton
        label="Return to the TP53 starting locus"
        title="Reset — TP53 starting locus"
        onClick={() => onNavigate(DEFAULT_LOCATION, { push: true })}
      >
        <CrosshairIcon size={13} />
      </IconButton>
    </div>
  );
}
