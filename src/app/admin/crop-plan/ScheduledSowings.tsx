"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { shortDate } from "./format";

export interface ScheduledSowing {
  /** The recurring sow task. */
  taskId: string;
  crop: string;
  due: string;
  where: string | null;
  /** About when it would first be picked if sown on the due date; null when the crop has no days to maturity. */
  readyAbout: string | null;
}

/**
 * Sowings the schedule expects that are not confirmed. They are NOT on the
 * calendar and nobody else sees them: a sowing becomes a planting — and its
 * harvest reaches the chef calendar and the Monday update — only when
 * "Sowed" is pressed here (or the task is finished on the task list).
 * "Skipped" takes it off the list; nothing is added.
 */
export function ScheduledSowings({ sowings, todayIso }: { sowings: ScheduledSowing[]; todayIso: string }) {
  const [list, setList] = useState(sowings);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (list.length === 0) return null;

  async function act(s: ScheduledSowing, action: "complete" | "cancel") {
    setBusy(s.taskId);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${s.taskId}/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!res.ok) throw new Error();
      if (action === "complete") {
        // The sowing is now a planting; load the calendar again so it shows.
        window.location.reload();
        return;
      }
      setList((prev) => prev.filter((x) => x.taskId !== s.taskId));
    } catch {
      setError("That did not save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-dashed border-farm-dark/25 bg-white px-4 py-3" aria-label="Scheduled sowings to confirm">
      <h3 className="text-sm font-medium text-farm-dark">Scheduled, not confirmed · {list.length}</h3>
      <p className="text-[11px] text-farm-muted leading-snug mt-0.5">
        The schedule expects these sowings. They are not on the calendar, and chefs see nothing from them, until you press Sowed.
      </p>
      <ul className="mt-2 divide-y divide-farm-dark/5">
        {list.map((s) => (
          <li key={s.taskId} className="py-2 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-farm-dark truncate">
                {s.crop}{" "}
                <span className={cn("text-xs", s.due < todayIso ? "text-amber-800" : "text-farm-muted")}>
                  · {s.due < todayIso ? "was due" : "due"} {shortDate(s.due)}
                </span>
              </p>
              <p className="text-[11px] text-farm-muted truncate">{s.where ?? "No place on the task"}</p>
              {s.readyAbout && <p className="text-[11px] text-farm-muted">Ready about {shortDate(s.readyAbout)} if sown then</p>}
            </div>
            <button type="button" disabled={busy === s.taskId} onClick={() => act(s, "complete")} className="min-h-[44px] px-3 rounded-full bg-farm-green text-white text-xs font-medium disabled:opacity-40">
              Sowed
            </button>
            <button type="button" disabled={busy === s.taskId} onClick={() => act(s, "cancel")} className="min-h-[44px] px-3 rounded-full border border-farm-dark/20 text-farm-dark text-xs disabled:opacity-40">
              Skipped
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-red-700 mt-1" role="alert">{error}</p>}
    </section>
  );
}
