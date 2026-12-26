"use client";

import { X } from "lucide-react";

/**
 * The strip above the bottom menu after a bar was dragged: where it landed,
 * a day either way (a day is only two or three pixels on a year's timeline),
 * and Undo.
 */
export function MovedBar({
  title,
  when,
  detail,
  error,
  busy,
  canGoLater,
  onNudge,
  onUndo,
  onClose,
}: {
  title: string;
  when: string;
  detail: string;
  error: string | null;
  busy: boolean;
  canGoLater: boolean;
  onNudge: (days: 1 | -1) => void;
  onUndo: (() => void) | null;
  onClose: () => void;
}) {
  const button =
    "min-h-[44px] rounded-lg border border-farm-dark/15 px-3 text-sm font-medium text-farm-dark whitespace-nowrap disabled:opacity-40";
  return (
    <div
      role="region"
      aria-label="Moved planting"
      className="print-hide fixed inset-x-3 z-30 mx-auto max-w-md rounded-2xl border border-farm-dark/10 bg-white p-3 shadow-lg"
      style={{ bottom: "calc(var(--admin-nav-h, 4rem) + env(safe-area-inset-bottom) + 0.5rem)" }}
    >
      <div className="flex items-start justify-between gap-2">
        <p role="status" className="min-w-0 text-sm text-farm-dark">
          <span className="block font-semibold truncate">{title}</span>
          <span className="block tabular-nums">
            {when} <span className="text-farm-muted">· {busy ? "Saving…" : detail}</span>
          </span>
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mr-1 -mt-1 flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center text-farm-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          Not moved. {error}
        </p>
      )}
      <div className="mt-2 grid grid-cols-3 gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => onNudge(-1)}>
          − 1 day
        </button>
        <button type="button" className={button} disabled={busy || !canGoLater} onClick={() => onNudge(1)}>
          + 1 day
        </button>
        <button type="button" className={button} disabled={busy || !onUndo} onClick={() => onUndo?.()}>
          Undo
        </button>
      </div>
    </div>
  );
}
