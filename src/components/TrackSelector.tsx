import { useEffect, useRef, useState } from "react";
import {
  TRACK_CATEGORIES,
  TRACKS,
  type TrackDef,
  type TrackRuntimeState,
  type TrackVisibility,
  type UserTrack,
} from "../config";
import { formatSpec } from "../lib/userTracks";
import { AlertIcon, FileIcon, InfoIcon, PlusIcon, TrashIcon, XIcon } from "./icons";
import { Badge, Caption, IconButton, Switch } from "./ui";

/**
 * Track management. Public groups (Genes/Variation/Regulation/Expression)
 * with toggle + provenance + "what is this?" affordance; user tracks in
 * a separate "Your data" section — always visually distinct (§3 Phase 5).
 */
export function TrackSelector({
  open,
  tracks,
  trackRuntime,
  userTracks,
  onToggle,
  onTrackInfo,
  onRetry,
  onToggleUser,
  onRemoveUser,
  onRenameUser,
  onOpenImport,
  onClose,
}: {
  open: boolean;
  tracks: TrackVisibility;
  trackRuntime: Record<string, TrackRuntimeState>;
  userTracks: UserTrack[];
  onToggle: (id: string) => void;
  onTrackInfo: (def: TrackDef) => void;
  onRetry: (id: string) => void;
  onToggleUser: (id: string) => void;
  onRemoveUser: (id: string) => void;
  onRenameUser: (id: string, name: string) => void;
  onOpenImport: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const activeCount = TRACKS.filter((t) => tracks[t.id]).length;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Tracks"
      className="anim-pop fixed bottom-12 right-3 z-40 flex max-h-[72vh] w-[360px] max-w-[94vw] flex-col border border-line2 bg-panel shadow-[0_14px_30px_-18px_rgba(22,28,35,0.5)]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-line bg-panel2 px-3 py-2">
        <div className="flex items-baseline gap-2.5">
          <Caption>Tracks</Caption>
          <span className="tnum font-mono text-[10.5px] text-mute">
            {activeCount} of {TRACKS.length} on
          </span>
        </div>
        <IconButton label="Close tracks" onClick={onClose}>
          <XIcon size={12} />
        </IconButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {TRACK_CATEGORIES.map((cat) => {
          const defs = TRACKS.filter((t) => t.category === cat.id);
          if (defs.length === 0) return null;
          return (
            <div key={cat.id} className="border-b border-line/70 last:border-b-0">
              <div className="bg-paper/60 px-3 py-1.5 font-display text-[12px] font-extrabold uppercase tracking-wide text-ink">
                {cat.label}
              </div>
              <ul>
                {defs.map((def) => (
                  <PublicTrackRow
                    key={def.id}
                    def={def}
                    on={Boolean(tracks[def.id])}
                    runtime={trackRuntime[def.id]}
                    onToggle={() => onToggle(def.id)}
                    onInfo={() => onTrackInfo(def)}
                    onRetry={() => onRetry(def.id)}
                  />
                ))}
              </ul>
            </div>
          );
        })}

        {/* Your data — separate section, never mixed with public sources */}
        <div className="border-b border-line/70">
          <div className="flex items-center justify-between bg-paper/60 px-3 py-1.5">
            <span className="font-display text-[12px] font-extrabold uppercase tracking-wide text-ink">
              Your data
            </span>
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold text-accent-deep transition-colors duration-100 hover:text-accent"
            >
              <PlusIcon size={11} /> add
            </button>
          </div>
          {userTracks.length === 0 ? (
            <p className="px-3 py-2.5 text-[11.5px] leading-snug text-mute">
              No user tracks. Import BED, VCF, bigWig, BAM or CRAM to compare your data against
              the public reference.
            </p>
          ) : (
            <ul>
              {userTracks.map((t) => (
                <UserTrackRow
                  key={t.id}
                  track={t}
                  onToggle={() => onToggleUser(t.id)}
                  onRemove={() => onRemoveUser(t.id)}
                  onRename={(name) => onRenameUser(t.id, name)}
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="shrink-0 border-t border-line bg-panel2 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
        All tracks GRCh38 · provenance per row · failures are isolated
      </p>
    </div>
  );
}

function statusBadge(status: string | undefined, kind: TrackDef["kind"]) {
  if (kind === "gene-panel") return <Badge tone="accent">panel</Badge>;
  if (status === "ready") return <Badge tone="good">live</Badge>;
  if (status === "unavailable") return <Badge tone="bad">unavailable</Badge>;
  return <Badge>checking</Badge>;
}

function PublicTrackRow({
  def,
  on,
  runtime,
  onToggle,
  onInfo,
  onRetry,
}: {
  def: TrackDef;
  on: boolean;
  runtime?: TrackRuntimeState;
  onToggle: () => void;
  onInfo: () => void;
  onRetry: () => void;
}) {
  const unavailable = def.kind === "igv" && runtime?.status === "unavailable";
  return (
    <li className="flex items-start gap-2.5 border-b border-line/50 px-3 py-2.5 transition-colors duration-100 last:border-b-0 hover:bg-accent-soft/40">
      {def.kind === "igv" ? (
        <span
          aria-hidden
          className="mt-[5px] h-[10px] w-[10px] shrink-0 border border-black/10"
          style={{ backgroundColor: def.color }}
        />
      ) : (
        <span aria-hidden className="mt-[5px] h-[10px] w-[10px] shrink-0 border border-dashed border-line2" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[13px] font-semibold leading-tight text-ink">{def.name}</p>
          {statusBadge(runtime?.status, def.kind)}
        </div>
        <p className="mt-0.5 text-[11.5px] leading-snug text-mute">{def.description}</p>
        <p className="tnum mt-1 font-mono text-[10.5px] text-faint">
          {def.source} · {def.assembly}
          {def.version ? ` · ${def.version}` : ""}
          {def.biosample ? ` · ${def.biosample}` : ""}
        </p>
        {unavailable ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-1 inline-flex items-center gap-1 border border-warn/50 bg-warn/10 px-1.5 py-[2px] font-mono text-[10.5px] text-warn transition-colors duration-100 hover:bg-warn/20"
          >
            <AlertIcon size={10} /> retry source
          </button>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 pt-[2px]">
        <button
          type="button"
          aria-label={`What is the ${def.name} track?`}
          title={def.whatIsThis}
          onClick={onInfo}
          className="text-mute transition-colors duration-100 hover:text-accent-deep"
        >
          <InfoIcon size={14} />
        </button>
        <Switch checked={on} onChange={onToggle} label={`Toggle ${def.name} track`} />
      </div>
    </li>
  );
}

function UserTrackRow({
  track,
  onToggle,
  onRemove,
  onRename,
}: {
  track: UserTrack;
  onToggle: () => void;
  onRemove: () => void;
  onRename: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(track.name);
  const spec = formatSpec(track.format);

  const commit = () => {
    onRename(draft);
    setEditing(false);
  };

  return (
    <li className="flex items-start gap-2.5 border-b border-line/50 px-3 py-2.5 last:border-b-0">
      <span aria-hidden className="mt-[5px] h-[10px] w-[10px] shrink-0 border border-ink/40 bg-t-user" />
      <div className="min-w-0 flex-1">
        {editing ? (
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") {
                setDraft(track.name);
                setEditing(false);
              }
            }}
            autoFocus
            aria-label={`Rename track ${track.name}`}
            className="h-[22px] w-full border border-accent bg-panel px-1.5 text-[12.5px] font-semibold text-ink focus:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            title="Click to rename"
            className="block max-w-full truncate text-left text-[13px] font-semibold leading-tight text-ink hover:text-accent-deep"
          >
            {track.name}
          </button>
        )}
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-snug text-mute">
          <FileIcon size={11} />
          <span className="truncate">{track.originalFileName}</span>
        </p>
        <p className="tnum mt-1 font-mono text-[10.5px] text-faint">
          {spec.label} · {track.assembly} · {track.origin === "local" ? "local file" : "remote URL"}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 pt-[2px]">
        <IconButton label={`Remove ${track.name}`} onClick={onRemove} className="h-[22px] w-[22px]">
          <TrashIcon size={12} />
        </IconButton>
        <Switch checked={track.visible} onChange={onToggle} label={`Toggle ${track.name}`} />
      </div>
    </li>
  );
}
