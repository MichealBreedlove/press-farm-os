"use client";

import { useMemo, useState } from "react";
import { Download, Loader2, Printer } from "lucide-react";
import {
  MILESTONE_META,
  SORT_LABELS,
  STATUS_META,
  amountLabel,
  nextAction,
  plantingLabel,
  plantingWhere,
  plantingsCsv,
  shiftPlanting,
  sortPlantings,
  yieldTable,
} from "@/lib/planting-calendar";
import type { PlantingRow, PlantingSort, PlantingStatus, PlantingTaskInfo, YieldTableNumbers } from "@/lib/planting-calendar";
import { defaultYear } from "@/lib/meeting/calendar-sheet";
import { isLeftOff } from "@/lib/meeting/leave-off";
import { cn } from "@/lib/utils";
import { plantingDateLine, relativeDays, shortDate } from "./format";
import type { SaveResult } from "./types";
import { YieldTablePrint } from "./YieldTablePrint";

interface Props {
  plantings: PlantingRow[];
  todayIso: string;
  /** About what each planting should bring in, by planting id. */
  yields: Map<string, string>;
  /** What the yield table printed after the list is worked out from. */
  yieldNumbers: Omit<YieldTableNumbers, "year">;
  /** True when a search or filter is narrowing the list. */
  filtered: boolean;
  /** Words of crops kept off printouts, as on Meeting Documents; null when unreadable, and then nothing prints. */
  leaveOff: string[] | null;
  onOpen: (id: string) => void;
  /** Rows the server saved after a move, and their tasks (which moved with them). */
  onMoved: (rows: PlantingRow[], result?: SaveResult) => void;
}

const SORTS = Object.keys(SORT_LABELS) as PlantingSort[];
const toolButton =
  "min-h-[44px] px-2.5 rounded-xl text-sm text-farm-muted hover:bg-farm-cream hover:text-farm-dark inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40";

function statusOf(p: PlantingRow): PlantingStatus {
  return p.status && p.status in STATUS_META ? (p.status as PlantingStatus) : "planned";
}

/**
 * Every planting as one row: sort it, tick several and move them together,
 * take it away as CSV or on paper. Reads the same filtered plantings as the
 * other views.
 */
export function PlantingList({ plantings, todayIso, yields, yieldNumbers, filtered, leaveOff, onOpen, onMoved }: Props) {
  const [sort, setSort] = useState<PlantingSort>("sow");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveDays, setMoveDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const thisYear = Number(todayIso.slice(0, 4));
  const sorted = useMemo(() => sortPlantings(plantings, sort), [plantings, sort]);
  // Hidden by CSS on paper rather than by the button, so the browser's own print menu obeys the list too.
  const offPaper = useMemo(
    () => new Set(sorted.filter((p) => !leaveOff || isLeftOff(p, leaveOff)).map((p) => p.id)),
    [sorted, leaveOff],
  );
  const printed = sorted.length - offPaper.size;
  const year = defaultYear(todayIso);
  const table = yieldTable(sorted.filter((p) => !offPaper.has(p.id)), { ...yieldNumbers, year });
  // A ticked planting that a filter has since hidden stays out of the move.
  const ticked = useMemo(() => sorted.filter((p) => selected.has(p.id)), [sorted, selected]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  async function move(direction: 1 | -1) {
    const days = Math.abs(Math.trunc(moveDays)) * direction;
    if (!days || ticked.length === 0) return;
    const what = `${ticked.length} planting${ticked.length === 1 ? "" : "s"}`;
    const how = `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ${days > 0 ? "later" : "earlier"}`;
    if (!window.confirm(`Move ${what} ${how}? Every date of each one moves together.`)) return;
    setBusy(true);
    setMessage(null);
    const saved: PlantingRow[] = [];
    const tasks: PlantingTaskInfo[] = [];
    let tasksError: string | null = null;
    let failed = 0;
    for (const p of ticked) {
      try {
        const res = await fetch(`/api/plantings/${p.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(shiftPlanting(p, days)),
        });
        const json = await res.json().catch(() => ({}));
        // A signed-out session answers 200 with the login page, not JSON.
        if (res.ok && json.data?.id) {
          saved.push(json.data);
          if (Array.isArray(json.tasks)) tasks.push(...json.tasks);
          if (json.tasksError) tasksError = json.tasksError;
        } else failed++;
      } catch {
        failed++;
      }
    }
    if (saved.length > 0) onMoved(saved, { tasks, tasksError });
    setBusy(false);
    setMessage(
      failed > 0
        ? {
            tone: "error",
            text: `${failed} of ${ticked.length} didn't save${saved.length > 0 ? "; the rest moved" : ""}. Check your connection, or sign in again if this keeps happening.`,
          }
        : { tone: "ok", text: `Moved ${what} ${how}.` },
    );
  }

  function downloadCsv() {
    // The byte-order mark makes Excel read the file as UTF-8 ("·" and "’" survive).
    const blob = new Blob(["﻿" + plantingsCsv(sorted)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `planting-plan-${todayIso}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="planting-list-print bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden" aria-label="All plantings">
      <div className="print-hide flex items-center justify-between gap-1 px-2 py-2 border-b border-farm-dark/5 bg-farm-cream/40">
        <div className="min-w-0">
          <label className="sr-only" htmlFor="pl-sort">Sort by</label>
          <select
            id="pl-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as PlantingSort)}
            className="min-h-[44px] w-[8.25rem] max-w-full rounded-xl border border-farm-dark/10 bg-white px-2 text-sm text-farm-dark"
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>By {SORT_LABELS[s].toLowerCase()}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center flex-shrink-0">
          <button
            type="button"
            aria-pressed={selecting}
            onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
            disabled={sorted.length === 0}
            className={cn(toolButton, selecting && "bg-farm-cream text-farm-dark")}
          >
            {/* Not "Done": that word marks a step finished everywhere else on this page. */}
            {selecting ? "Close" : "Select"}
          </button>
          <button type="button" onClick={downloadCsv} disabled={sorted.length === 0} className={toolButton}>
            <Download className="w-4 h-4" aria-hidden="true" /> CSV
          </button>
          <button type="button" onClick={() => window.print()} disabled={printed === 0} className={toolButton}>
            <Printer className="w-4 h-4" aria-hidden="true" /> Print
          </button>
        </div>
      </div>

      {selecting && (
        <div className="print-hide px-3 py-3 border-b border-farm-dark/5 bg-farm-green/[0.04] space-y-2">
          <p className="text-sm text-farm-dark">
            <span className="font-medium">{ticked.length} ticked</span>
            <button type="button" onClick={() => setSelected(new Set(sorted.map((p) => p.id)))} className="ml-3 text-farm-green hover:underline min-h-[32px]">
              All
            </button>
            <button type="button" onClick={() => setSelected(new Set())} className="ml-3 text-farm-green hover:underline min-h-[32px]">
              None
            </button>
          </p>
          <div className="flex items-end gap-2">
            <div className="w-24">
              <label className="form-label" htmlFor="pl-days">Days</label>
              <input
                id="pl-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                value={moveDays || ""}
                onChange={(e) => setMoveDays(Number(e.target.value) || 0)}
                className="input-field"
              />
            </div>
            <button type="button" onClick={() => move(-1)} disabled={busy || ticked.length === 0 || !moveDays} className="btn-ghost min-h-[44px] border border-farm-dark/10">
              Earlier
            </button>
            <button type="button" onClick={() => move(1)} disabled={busy || ticked.length === 0 || !moveDays} className="btn-primary inline-flex items-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Later
            </button>
          </div>
          <p className="text-[11px] text-farm-muted leading-snug">
            Every date of each ticked planting moves together, and so do its tasks. Harvest dates feed the chef calendar and the Monday update.
          </p>
        </div>
      )}

      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={cn(
            "print-hide px-4 py-2 text-xs border-b border-farm-dark/5",
            message.tone === "error" ? "bg-red-50 text-red-700" : "bg-farm-green/[0.06] text-farm-green",
          )}
        >
          {message.text}
        </p>
      )}

      {offPaper.size > 0 && (
        <p className="print-hide px-4 py-2 text-xs text-farm-muted border-b border-farm-dark/5">
          {leaveOff
            ? `${offPaper.size} planting${offPaper.size === 1 ? " stays" : "s stay"} off the printout. Change this on the Meeting Documents page.`
            : "Printing is off: the list of crops to keep off printouts could not be read. Reload the page to try again."}
        </p>
      )}

      <h2 className="hidden print:block px-4 pt-3 pb-2 text-base font-semibold text-farm-dark">
        Planting plan · {printed} planting{printed === 1 ? "" : "s"}
        {filtered ? " (filtered)" : ""} · by {SORT_LABELS[sort].toLowerCase()} · printed {shortDate(todayIso, true)}
      </h2>

      {sorted.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-farm-muted">
          {filtered ? "No plantings match. Clear the search or filters to see them all." : "No plantings yet. Add the first one and it is listed here."}
        </p>
      ) : (
        <ul className="divide-y divide-farm-dark/5">
          {sorted.map((p) => {
            const status = statusOf(p);
            const next = nextAction(p, todayIso);
            const where = plantingWhere(p);
            const amount = amountLabel(p.quantity, p.quantity_unit);
            const body = (
              <span className="block min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium text-farm-dark break-words">
                    {plantingLabel(p)}
                    {yields.has(p.id) && <span className="print-hide font-semibold text-farm-green"> {yields.get(p.id)}</span>}
                  </span>
                  <span className={cn(STATUS_META[status].badge, "flex-shrink-0")}>{STATUS_META[status].label}</span>
                </span>
                <span className="block text-[11px] text-farm-muted mt-0.5">
                  {[where ?? "No location yet", amount,
                    p.quantity_unit === "plants" && p.bed_feet ? p.bed_feet + " ft per row" : null].filter(Boolean).join(" · ")}
                </span>
                <span className="block text-xs text-farm-dark/80 mt-1 leading-snug">{plantingDateLine(p, thisYear)}</span>
                {next?.overdue && (
                  <span className="block text-[11px] text-red-700 font-medium mt-0.5">
                    {MILESTONE_META[next.kind].label} {relativeDays(next.inDays)}
                  </span>
                )}
              </span>
            );
            return (
              <li key={p.id} className={cn("print-break-avoid", offPaper.has(p.id) && "print-hide")}>
                {selecting ? (
                  <label className="flex items-start gap-3 px-4 py-3 min-h-[44px] cursor-pointer hover:bg-farm-cream/40">
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={() => toggle(p.id)}
                      className="mt-0.5 w-5 h-5 accent-farm-green flex-shrink-0"
                    />
                    {body}
                  </label>
                ) : (
                  <button type="button" onClick={() => onOpen(p.id)} className="w-full flex text-left px-4 py-3 min-h-[44px] hover:bg-farm-cream/40">
                    {body}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <YieldTablePrint table={table} year={year} filtered={filtered} />
    </section>
  );
}
