"use client";

import { useMemo, useState } from "react";
import { useBrowserPreference } from "@/hooks/useBrowserPreference";
import { ChevronDown, Loader2 } from "lucide-react";
import {
  COPY_WEEKS,
  MAX_COPY_BATCH,
  MAX_COPY_WEEKS,
  clampCopyWeeks,
  defaultCopyRange,
  isIsoDate,
  plantingLabel,
  plantingWhere,
  seasonCopies,
} from "@/lib/planting-calendar";
import type { PlantingRow, PlantingTaskInfo } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";
import { plantingDateLine } from "./format";
import type { SaveResult } from "./types";

interface Props {
  /** Every planting on the calendar — not the filtered list. */
  plantings: PlantingRow[];
  todayIso: string;
  /** Rows the server saved, and their tasks. */
  onAdded: (rows: PlantingRow[], result?: SaveResult) => void;
}

/** The planting sheet's remembered "Task list" tick; the copy starts from the same choice. */
const TASKS_STORAGE_KEY = "pf-planting-tasks-on";

/**
 * Copy a season (build 6): next year's plan starts as this year's. Pick a
 * stretch of dates; every planting that started in it is offered again a
 * whole number of weeks later, as planned. Tick the ones to keep and they are
 * added in one save. A copy the calendar already holds is marked and left
 * out, so running it twice adds nothing twice.
 */
export function CopySeason({ plantings, todayIso, onAdded }: Props) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(() => defaultCopyRange(todayIso).start);
  const [to, setTo] = useState(() => defaultCopyRange(todayIso).end);
  const [weeks, setWeeks] = useState(COPY_WEEKS);
  const [keepRows, setKeepRows] = useState(true);
  const savedTasks = useBrowserPreference(TASKS_STORAGE_KEY);
  const [taskChoice, setTasksOn] = useState<boolean | null>(null);
  const tasksOn = taskChoice ?? (savedTasks !== "off");
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const thisYear = Number(todayIso.slice(0, 4));
  const rangeOk = isIsoDate(from) && isIsoDate(to) && from <= to;
  const copies = useMemo(
    () => (open && rangeOk && weeks > 0 ? seasonCopies(plantings, { start: from, end: to }, { weeks, keepRows, tasksOn }) : []),
    [open, rangeOk, plantings, from, to, weeks, keepRows, tasksOn],
  );
  const fresh = copies.filter((c) => !c.duplicate);
  const ticked = fresh.filter((c) => !skipped.has(c.sourceId));
  const already = copies.length - fresh.length;

  const toggle = (id: string) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function add() {
    if (ticked.length === 0) return;
    setBusy(true);
    setMessage(null);
    const saved: PlantingRow[] = [];
    const tasks: PlantingTaskInfo[] = [];
    let tasksError: string | null = null;
    let error: string | null = null;
    try {
      // One save per hundred; each is all or none.
      for (let i = 0; i < ticked.length && !error; i += MAX_COPY_BATCH) {
        const res = await fetch("/api/plantings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plantings: ticked.slice(i, i + MAX_COPY_BATCH).map((c) => c.body) }),
        });
        const json = await res.json().catch(() => ({}));
        // A signed-out session answers 200 with the login page, not JSON.
        if (!res.ok || !Array.isArray(json.data)) {
          error = json.error ?? "That didn't save. Sign in again if this keeps happening.";
          break;
        }
        saved.push(...json.data);
        if (Array.isArray(json.tasks)) tasks.push(...json.tasks);
        if (json.tasksError) tasksError = json.tasksError;
      }
    } catch {
      error = "Couldn't reach the server. Check your connection and try again.";
    }
    if (saved.length > 0) onAdded(saved, { tasks, tasksError });
    setBusy(false);
    if (error) {
      setMessage({ tone: "error", text: saved.length > 0 ? `${saved.length} were added, then: ${error}` : error });
      return;
    }
    // What was left unticked stays unticked; what was added now shows as already on the calendar.
    const years = Array.from(new Set(ticked.map((c) => c.startsOn.slice(0, 4)))).sort();
    setMessage({
      tone: "ok",
      text: `Added ${saved.length} planting${saved.length === 1 ? "" : "s"} as planned. Choose ${years.join(" or ")} under Filters to see ${saved.length === 1 ? "it" : "them"} on the timelines.`,
    });
  }

  return (
    <section className="print-hide bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden" aria-label="Copy plantings to another year">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-farm-cream/40"
      >
        <span>
          <span className="block text-sm font-medium text-farm-dark">Copy plantings to next year</span>
          <span className="block text-[11px] text-farm-muted mt-0.5">Start next year&apos;s plan from what was planted this year.</span>
        </span>
        <ChevronDown className={cn("w-4 h-4 text-farm-muted flex-shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div className="border-t border-farm-dark/5">
          <div className="px-4 py-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="form-label" htmlFor="cs-from">Started from</label>
                <input id="cs-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" />
              </div>
              <div>
                <label className="form-label" htmlFor="cs-to">Through</label>
                <input id="cs-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" />
              </div>
            </div>
            <div className="flex items-end gap-3">
              <div className="w-24">
                <label className="form-label" htmlFor="cs-weeks">Weeks later</label>
                <input
                  id="cs-weeks"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_COPY_WEEKS}
                  value={weeks || ""}
                  onChange={(e) => setWeeks(e.target.value === "" ? 0 : clampCopyWeeks(Number(e.target.value)))}
                  className="input-field"
                />
              </div>
              <p className="flex-1 text-[11px] text-farm-muted leading-snug pb-1">
                52 weeks is a year, and every date stays on the same day of the week.
              </p>
            </div>
            <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
              <input type="checkbox" checked={keepRows} onChange={(e) => setKeepRows(e.target.checked)} className="mt-0.5 w-5 h-5 accent-farm-green flex-shrink-0" />
              <span className="text-sm text-farm-dark">
                Same rows
                <span className="block text-[11px] text-farm-muted leading-snug">Untick to add them with no row and place each one later.</span>
              </span>
            </label>
            <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
              <input type="checkbox" checked={tasksOn} onChange={(e) => setTasksOn(e.target.checked)} className="mt-0.5 w-5 h-5 accent-farm-green flex-shrink-0" />
              <span className="text-sm text-farm-dark">
                Task list
                <span className="block text-[11px] text-farm-muted leading-snug">
                  Each one puts its sow, transplant and pull-out on the task list, due on its new dates.
                </span>
              </span>
            </label>
          </div>

          {!rangeOk ? (
            <p role="alert" className="px-4 py-3 text-xs text-red-700 bg-red-50 border-t border-farm-dark/5">
              Pick both days, with the first one on or before the second.
            </p>
          ) : copies.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-farm-muted border-t border-farm-dark/5">
              {weeks > 0 ? "No plantings started in those days." : "Enter how many weeks later the copies start."}
            </p>
          ) : (
            <>
              <p className="px-4 py-2 text-sm text-farm-dark border-t border-farm-dark/5 bg-farm-green/[0.04]">
                <span className="font-medium">
                  {ticked.length} of {fresh.length} ticked
                </span>
                {fresh.length > 0 && (
                  <>
                    <button type="button" onClick={() => setSkipped(new Set())} className="ml-3 text-farm-green hover:underline min-h-[32px]">
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSkipped(new Set(fresh.map((c) => c.sourceId)))}
                      className="ml-3 text-farm-green hover:underline min-h-[32px]"
                    >
                      None
                    </button>
                  </>
                )}
                {already > 0 && <span className="block text-[11px] text-farm-muted">{already} already on the calendar, left out.</span>}
              </p>
              <ul className="divide-y divide-farm-dark/5 border-t border-farm-dark/5">
                {copies.map((c) => (
                  <li key={c.sourceId}>
                    <label
                      className={cn(
                        "flex items-start gap-3 px-4 py-3 min-h-[44px]",
                        c.duplicate ? "opacity-60" : "cursor-pointer hover:bg-farm-cream/40",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={!c.duplicate && !skipped.has(c.sourceId)}
                        disabled={c.duplicate}
                        onChange={() => toggle(c.sourceId)}
                        className="mt-0.5 w-5 h-5 accent-farm-green flex-shrink-0"
                      />
                      <span className="block min-w-0 flex-1">
                        <span className="block text-sm font-medium text-farm-dark break-words">{plantingLabel(c.planting)}</span>
                        <span className="block text-[11px] text-farm-muted mt-0.5">
                          {c.duplicate ? "Already on the calendar" : (plantingWhere(c.planting) ?? "No row yet")}
                        </span>
                        <span className="block text-xs text-farm-dark/80 mt-1 leading-snug">{plantingDateLine(c.planting, thisYear)}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}

          {message && (
            <p
              role={message.tone === "error" ? "alert" : "status"}
              className={cn(
                "px-4 py-2 text-xs border-t border-farm-dark/5",
                message.tone === "error" ? "bg-red-50 text-red-700" : "bg-farm-green/[0.06] text-farm-green",
              )}
            >
              {message.text}
            </p>
          )}

          <div className="px-4 py-3 border-t border-farm-dark/5 space-y-2">
            <button type="button" onClick={add} disabled={busy || ticked.length === 0} className="btn-primary w-full inline-flex items-center justify-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {ticked.length > 0 ? `Add ${ticked.length} as planned` : "Nothing ticked"}
            </button>
            <p className="text-[11px] text-farm-muted leading-snug">
              Copies are added as Planned and can be changed or deleted like any planting. Their harvest dates feed the
              chef calendar and the Monday update when those weeks come.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
