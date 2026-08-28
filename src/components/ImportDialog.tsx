import { useCallback, useEffect, useRef, useState } from "react";
import { GENOME_ASSEMBLY, FORMATS, type UserTrackFormat } from "../config";
import { makeUserTrackId } from "../lib/userTracks";
import {
  defaultTrackName,
  detectFormat,
  requiredIndexExt,
  sniffAssemblyFromFile,
  validateRemoteUrl,
  formatFromUrl,
  type AssemblyVerdict,
} from "../lib/userTracks";
import type { UserTrack } from "../config";
import { AlertIcon, CheckIcon, FileIcon, PlusIcon, XIcon } from "./icons";
import { Badge, Caption, IconButton } from "./ui";

/**
 * Import dialog (§9 Phase 5): one restrained surface for adding user
 * data. Local files stay in the browser; remote URLs are fetched
 * directly by IGV from the user's browser — GenomeLens never proxies
 * the bytes and never persists local file paths (§14).
 */

type Tab = "local" | "remote";

interface Check {
  state: "ok" | "warn" | "block" | "idle";
  label: string;
  detail?: string;
}

function formatSize(bytes: number): string {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

async function readHead(file: File, n = 4096): Promise<Uint8Array> {
  const buf = await file.slice(0, n).arrayBuffer();
  return new Uint8Array(buf);
}

function CheckRow({ check }: { check: Check }) {
  const color =
    check.state === "ok"
      ? "text-good"
      : check.state === "warn"
        ? "text-warn"
        : check.state === "block"
          ? "text-bad"
          : "text-faint";
  const glyph =
    check.state === "ok" ? <CheckIcon size={12} /> : check.state === "idle" ? <span className="inline-block h-[5px] w-[5px] rounded-full bg-line2" /> : <AlertIcon size={12} />;
  return (
    <p className={`flex items-start gap-1.5 text-[11.5px] leading-snug ${color}`}>
      <span className="mt-[2px] shrink-0">{glyph}</span>
      <span>
        {check.label}
        {check.detail ? <span className="block text-[10.5px] text-mute">{check.detail}</span> : null}
      </span>
    </p>
  );
}

export function ImportDialog({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (track: UserTrack) => void;
}) {
  const [tab, setTab] = useState<Tab>("local");
  const [file, setFile] = useState<File | null>(null);
  const [indexFile, setIndexFile] = useState<File | null>(null);
  const [format, setFormat] = useState<UserTrackFormat | null>(null);
  const [assembly, setAssembly] = useState<AssemblyVerdict>("unknown");
  const [name, setName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [remoteIndexUrl, setRemoteIndexUrl] = useState("");
  const [remoteFormat, setRemoteFormat] = useState<UserTrackFormat | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const indexRef = useRef<HTMLInputElement>(null);

  /* reset on open */
  useEffect(() => {
    if (open) {
      setTab("local");
      setFile(null);
      setIndexFile(null);
      setFormat(null);
      setAssembly("unknown");
      setName("");
      setRemoteUrl("");
      setRemoteIndexUrl("");
      setRemoteFormat(null);
    }
  }, [open]);

  /* local file: detect format + sniff assembly */
  useEffect(() => {
    if (!file) {
      setFormat(null);
      setAssembly("unknown");
      return;
    }
    let cancelled = false;
    (async () => {
      const head = await readHead(file);
      const fmt = detectFormat(file.name, head);
      if (cancelled) return;
      setFormat(fmt);
      setName(defaultTrackName(file.name));
      setIndexFile(null);
      if (fmt) {
        const verdict = await sniffAssemblyFromFile(file, fmt);
        if (!cancelled) setAssembly(verdict);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  /* remote: infer format from URL path */
  useEffect(() => {
    setRemoteFormat(remoteUrl.trim() ? formatFromUrl(remoteUrl.trim()) : null);
  }, [remoteUrl]);

  const pickFile = useCallback((f: File | null) => setFile(f), []);

  if (!open) return null;

  /* ——— validation state ——— */
  const checks: Check[] = [];
  let canAdd = false;

  if (tab === "local") {
    if (!file) {
      checks.push({ state: "idle", label: "Choose a file to begin." });
    } else {
      checks.push({
        state: "ok",
        label: `File selected · ${formatSize(file.size)}`,
        detail: file.name,
      });
      if (!format) {
        checks.push({
          state: "block",
          label: "This file format isn't supported.",
          detail: "Supported: BED · VCF · bigWig · BAM · CRAM",
        });
      } else {
        checks.push({ state: "ok", label: `${FORMATS.find((f) => f.id === format)?.label} format detected` });

        const idxExt = requiredIndexExt(format);
        if (idxExt) {
          if (indexFile) {
            checks.push({ state: "ok", label: `Index provided (${indexFile.name})` });
          } else {
            checks.push({
              state: "warn",
              label: `Index file not provided`,
              detail: `${FORMATS.find((f) => f.id === format)?.label} viewing requires a .${idxExt} index. Add one below.`,
            });
          }
        }

        if (assembly === "GRCh38") {
          checks.push({ state: "ok", label: "GRCh38 detected · compatible" });
        } else if (assembly === "GRCh37") {
          checks.push({
            state: "block",
            label: "This file uses GRCh37/hg19.",
            detail: "GenomeLens displays GRCh38 and never silently converts coordinates.",
          });
        } else {
          checks.push({
            state: "warn",
            label: "Assembly could not be determined.",
            detail: "Adding assumes GRCh38 — verify your file's build first.",
          });
        }

        canAdd = assembly !== "GRCh37" && !(idxExt && !indexFile);
      }
    }
  } else {
    const v = validateRemoteUrl(remoteUrl);
    if (!remoteUrl.trim()) {
      checks.push({ state: "idle", label: "Enter a remote file URL to begin." });
    } else if (!v.ok) {
      checks.push({ state: "block", label: v.reason });
    } else {
      checks.push({ state: "ok", label: "Valid URL", detail: v.url });
      if (!remoteFormat) {
        checks.push({
          state: "warn",
          label: "Format could not be inferred from the URL.",
          detail: "The URL should end in .bed, .vcf(.gz), .bw, .bam or .cram.",
        });
      } else {
        checks.push({
          state: "ok",
          label: `${FORMATS.find((f) => f.id === remoteFormat)?.label} inferred from URL`,
        });
        const idxExt = requiredIndexExt(remoteFormat);
        if (idxExt && !remoteIndexUrl.trim()) {
          checks.push({
            state: "warn",
            label: `No index URL provided`,
            detail: `Indexed access needs a .${idxExt} served alongside the file.`,
          });
        }
      }
      checks.push({
        state: "warn",
        label: "Remote assembly is assumed GRCh38.",
        detail: "GenomeLens fetches this URL from your browser and never converts coordinates.",
      });
      canAdd = v.ok && remoteFormat !== null;
    }
  }

  const add = () => {
    if (!canAdd) return;
    if (tab === "local" && file && format) {
      onAdd({
        id: makeUserTrackId(),
        name: name.trim() || defaultTrackName(file.name),
        originalFileName: file.name,
        format,
        assembly: GENOME_ASSEMBLY.id,
        origin: "local",
        file,
        indexFile: indexFile ?? undefined,
        visible: true,
        addedAt: Date.now(),
      });
    } else if (tab === "remote" && remoteFormat) {
      const v = validateRemoteUrl(remoteUrl);
      if (!v.ok) return;
      const fname = v.url.split("/").pop()?.split("?")[0] || "remote";
      onAdd({
        id: makeUserTrackId(),
        name: name.trim() || defaultTrackName(fname),
        originalFileName: fname,
        format: remoteFormat,
        assembly: GENOME_ASSEMBLY.id,
        origin: "remote",
        url: v.url,
        indexUrl: remoteIndexUrl.trim() || undefined,
        visible: true,
        addedAt: Date.now(),
      });
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add your data"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="anim-pop flex max-h-[86vh] w-[440px] max-w-full flex-col border border-line2 bg-panel shadow-[0_20px_50px_-24px_rgba(22,28,35,0.55)]">
        <div className="flex shrink-0 items-center justify-between border-b border-line bg-panel2 px-4 py-2.5">
          <div className="flex items-baseline gap-2.5">
            <span className="font-display text-[15px] font-extrabold tracking-tight text-ink">
              Add your data
            </span>
            <Badge tone="neutral">session only</Badge>
          </div>
          <IconButton label="Close import" onClick={onClose}>
            <XIcon size={13} />
          </IconButton>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {/* tabs */}
          <div className="flex gap-1" role="tablist" aria-label="Import method">
            {(
              [
                { id: "local", label: "Local file" },
                { id: "remote", label: "Remote URL" },
              ] as { id: Tab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`border px-3 py-1.5 text-[12.5px] font-semibold transition-colors duration-100 ${
                  tab === t.id
                    ? "border-accent bg-accent-soft text-accent-deep"
                    : "border-line2 bg-panel text-ink2 hover:bg-panel2"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "local" ? (
            <div className="mt-3 space-y-3">
              <div>
                <input
                  ref={fileRef}
                  type="file"
                  className="sr-only"
                  id="import-file"
                  accept=".bed,.vcf,.vcf.gz,.bw,.bigwig,.bam,.cram"
                  onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full items-center gap-2.5 border border-dashed border-line2 bg-panel2/50 px-3 py-3 text-left transition-colors duration-100 hover:border-accent"
                >
                  <FileIcon size={16} className="shrink-0 text-mute" />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-ink">
                      {file ? file.name : "Choose file"}
                    </span>
                    <span className="block text-[11px] text-mute">
                      {file ? formatSize(file.size) : "BED · VCF · bigWig · BAM · CRAM"}
                    </span>
                  </span>
                </button>
              </div>

              {format && requiredIndexExt(format) ? (
                <div>
                  <input
                    ref={indexRef}
                    type="file"
                    className="sr-only"
                    id="import-index"
                    accept={`.${requiredIndexExt(format)}`}
                    onChange={(e) => setIndexFile(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    onClick={() => indexRef.current?.click()}
                    className="flex w-full items-center gap-2 border border-dashed border-line2 bg-panel2/50 px-3 py-2 text-left transition-colors duration-100 hover:border-accent"
                  >
                    <span className="text-[12px] font-medium text-ink2">
                      {indexFile ? indexFile.name : `Add .${requiredIndexExt(format)} index (required for viewing)`}
                    </span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              <div>
                <label htmlFor="remote-url" className="mb-1 block">
                  <Caption>File URL</Caption>
                </label>
                <input
                  id="remote-url"
                  value={remoteUrl}
                  onChange={(e) => setRemoteUrl(e.target.value)}
                  placeholder="https://example.org/data/sample.bam"
                  className="w-full border border-line2 bg-panel px-2.5 py-1.5 font-mono text-[12px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  spellCheck={false}
                />
              </div>
              {remoteFormat && requiredIndexExt(remoteFormat) ? (
                <div>
                  <label htmlFor="remote-index-url" className="mb-1 block">
                    <Caption>Index URL</Caption>
                  </label>
                  <input
                    id="remote-index-url"
                    value={remoteIndexUrl}
                    onChange={(e) => setRemoteIndexUrl(e.target.value)}
                    placeholder={`https://example.org/data/sample.${requiredIndexExt(remoteFormat)}`}
                    className="w-full border border-line2 bg-panel px-2.5 py-1.5 font-mono text-[12px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                    spellCheck={false}
                  />
                </div>
              ) : null}
              <p className="text-[10.5px] leading-snug text-faint">
                GenomeLens reads this URL from your browser. The URL is kept for this session
                only and is never placed in a shareable link.
              </p>
            </div>
          )}

          {/* track name */}
          <div className="mt-3">
            <label htmlFor="track-name" className="mb-1 block">
              <Caption>Track name</Caption>
            </label>
            <input
              id="track-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my_experiment"
              className="w-full border border-line2 bg-panel px-2.5 py-1.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
            />
          </div>

          {/* validation checklist */}
          <div className="mt-3 space-y-1.5 border border-line bg-panel2/50 px-3 py-2.5">
            {checks.map((c, i) => (
              <CheckRow key={i} check={c} />
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-panel2 px-4 py-2.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
            Assembly · {GENOME_ASSEMBLY.id}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="border border-line2 bg-panel px-3 py-1.5 text-[12.5px] font-medium text-ink2 transition-colors duration-100 hover:bg-panel2"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={add}
              disabled={!canAdd}
              className="inline-flex items-center gap-1.5 border border-accent bg-accent px-3 py-1.5 text-[12.5px] font-semibold text-panel transition-colors duration-100 hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-40"
            >
              <PlusIcon size={12} /> Add track
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
