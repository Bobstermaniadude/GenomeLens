import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AlertIcon, LayersIcon } from "./icons";

export type Tone = "neutral" | "accent" | "good" | "warn" | "bad";

const TONE_CLS: Record<Tone, string> = {
  neutral: "border-line2 bg-panel2 text-mute",
  accent: "border-accent/35 bg-accent-soft text-accent-deep",
  good: "border-good/40 bg-good/10 text-good",
  warn: "border-warn/40 bg-warn/10 text-warn",
  bad: "border-bad/40 bg-bad/10 text-bad",
};

/** small mono tag — state is always text + border, never color alone */
export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap border px-1.5 py-[2px] font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] leading-tight ${TONE_CLS[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Caption({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-faint ${className}`}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center border border-line2 bg-panel px-1 font-mono text-[10.5px] font-medium text-mute shadow-[0_1px_0_var(--gl-line2)]">
      {children}
    </kbd>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
}

export function IconButton({
  label,
  active = false,
  className = "",
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={rest.title ?? label}
      className={`inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center border transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-35 ${
        active
          ? "border-accent bg-accent-soft text-accent-deep"
          : "border-line2 bg-panel text-ink2 hover:bg-panel2 hover:text-ink"
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative h-[16px] w-[30px] shrink-0 border transition-colors duration-150 ${
        checked ? "border-accent bg-accent" : "border-line2 bg-panel2"
      }`}
    >
      <span
        aria-hidden
        className={`absolute top-[2px] h-[10px] w-[10px] transition-all duration-150 ${
          checked ? "left-[16px] bg-panel" : "left-[2px] bg-faint"
        }`}
      />
    </button>
  );
}

/* ——— shell-level states: quiet, contextual, never theatrical ——— */

export function EmptyState({
  title,
  hint,
  action,
  className = "",
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 py-5 text-center ${className}`}
    >
      <span className="mb-1 flex h-8 w-8 items-center justify-center border border-line2 bg-panel2 text-faint">
        <LayersIcon size={15} />
      </span>
      <p className="text-[13px] font-semibold text-ink2">{title}</p>
      {hint ? <p className="max-w-[38ch] text-[12px] leading-snug text-mute">{hint}</p> : null}
      {action ? <div className="mt-1.5">{action}</div> : null}
    </div>
  );
}

export function LoadingState({
  label = "Loading…",
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center gap-2.5 px-4 py-5 ${className}`}
      role="status"
    >
      <span className="relative block h-[3px] w-40 overflow-hidden bg-line">
        <span className="anim-load absolute inset-y-0 left-0 w-1/3 bg-accent" />
      </span>
      <span className="font-mono text-[11px] text-mute">{label}</span>
    </div>
  );
}

export function ErrorState({
  title = "Unable to load this resource.",
  hint,
  actionLabel = "Retry",
  onAction,
  className = "",
}: {
  title?: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}) {
  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 py-5 text-center ${className}`}
      role="alert"
    >
      <span className="mb-1 text-bad">
        <AlertIcon size={18} />
      </span>
      <p className="text-[13px] font-semibold text-ink">{title}</p>
      {hint ? <p className="max-w-[40ch] text-[12px] leading-snug text-mute">{hint}</p> : null}
      {onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-1.5 border border-line2 bg-panel px-2.5 py-1 text-[12px] font-medium text-ink2 transition-colors duration-100 hover:border-accent hover:text-accent-deep"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

/* ——— downloads & clipboard ——— */

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 80) || "export"
  );
}
