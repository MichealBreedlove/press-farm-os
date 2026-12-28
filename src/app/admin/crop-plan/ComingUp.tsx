"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { MILESTONE_META, diffDays, plantingLabel, plantingWhere } from "@/lib/planting-calendar";
import type { MilestoneKind, PlantingAction, PlantingRow } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";
import { relativeDays, shortDate } from "./format";
import type { FieldTask } from "./types";

const COLLAPSED_COUNT = 5;

type Entry =
  | { key: string; date: string; action: PlantingAction; planting: PlantingRow }
  | { key: string; date: string; task: FieldTask };

/**
 * What needs doing in the field: every planting's next step that is late or
 * due in the next two weeks, plus open sow / transplant tasks from the task
 * list. "Done" records the real date and re-dates what follows.
 */
export function ComingUp({
  actions,
  plantings,
  tasks,
  todayIso,
  onOpen,
  onDone,
}: {
  actions: PlantingAction[];
  plantings: Map<string, PlantingRow>;
  tasks: FieldTask[];
  todayIso: string;
  onOpen: (plantingId: string) => void;
  /** Resolves to an error message, or null when saved. */
  onDone: (planting: PlantingRow, kind: MilestoneKind, date: string) => Promise<string | null>;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [doneOn, setDoneOn] = useState(todayIso);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const entries: Entry[] = [
    ...actions.flatMap((action): Entry[] => {
      const planting = plantings.get(action.plantingId);
      return planting ? [{ key: `${action.plantingId}-${action.kind}`, date: action.date, action, planting }] : [];
    }),
    ...tasks.map((task): Entry => ({ key: `task-${task.id}`, date: task.due_date, task })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const visible = showAll ? entries : entries.slice(0, COLLAPSED_COUNT);
  const lateCount = entries.filter((e) => e.date < todayIso).length;

  async function confirm(entry: Extract<Entry, { action: PlantingAction }>) {
    setSaving(true);
    setError(null);
    const message = await onDone(entry.planting, entry.action.kind, doneOn);
    setSaving(false);
    if (message) setError(message);
    else setConfirming(null);
  }

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold">Coming up · next 14 days</h3>
        {lateCount > 0 && <span className="text-[11px] font-medium text-red-700">{lateCount} late</span>}
      </div>

      {entries.length === 0 ? (
        <p className="text-sm text-farm-muted/80 italic px-1">Nothing to sow, transplant, start harvesting or pull in the next two weeks.</p>
      ) : (
        <ul className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm divide-y divide-farm-dark/5 overflow-hidden">
          {visible.map((entry) => {
            const inDays = diffDays(todayIso, entry.date);
            const when = (
              <span className={cn("block text-[11px] whitespace-nowrap", inDays < 0 ? "text-red-700 font-medium" : "text-farm-muted")}>
                {("task" in entry && entry.task.window) || shortDate(entry.date)} · {relativeDays(inDays)}
              </span>
            );

            if ("task" in entry) {
              return (
                <li key={entry.key}>
                  <Link href={`/admin/tasks/${entry.task.id}`} className="px-4 py-3 min-h-[56px] flex items-start gap-3 hover:bg-farm-cream/40">
                    <span className="mt-0.5 px-1.5 py-0.5 rounded text-[10px] leading-tight whitespace-nowrap bg-farm-cream text-farm-dark border border-farm-dark/10">
                      Task list
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-farm-dark truncate">{entry.task.title}</span>
                      <span className="block text-[11px] text-farm-muted truncate">{entry.task.where ?? "Open the task"}</span>
                      {when}
                    </span>
                  </Link>
                </li>
              );
            }

            const meta = MILESTONE_META[entry.action.kind];
            const isConfirming = confirming === entry.key;
            return (
              <li key={entry.key} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <button type="button" onClick={() => onOpen(entry.planting.id)} className="min-w-0 flex-1 min-h-[44px] flex items-start gap-3 text-left">
                    <span className={cn("mt-0.5 px-1.5 py-0.5 rounded text-[10px] leading-tight whitespace-nowrap", meta.chip)}>{meta.label}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-farm-dark truncate">{plantingLabel(entry.planting)}</span>
                      <span className="block text-[11px] text-farm-muted truncate">{plantingWhere(entry.planting) ?? "No location yet"}</span>
                      {when}
                    </span>
                  </button>
                  {!isConfirming && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirming(entry.key);
                        setDoneOn(todayIso);
                        setError(null);
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-farm-green/60 text-sm font-medium text-farm-green hover:bg-farm-green-light whitespace-nowrap"
                    >
                      Done
                    </button>
                  )}
                </div>

                {isConfirming && (
                  <div className="mt-2 rounded-xl bg-farm-cream/60 p-3 space-y-2">
                    <label className="block">
                      <span className="form-label">{meta.doneLabel} on</span>
                      <input type="date" value={doneOn} max={todayIso} onChange={(e) => setDoneOn(e.target.value || todayIso)} className="input-field bg-white" />
                    </label>
                    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setConfirming(null)} className="btn-ghost flex-1 min-h-[44px]">
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => confirm(entry)}
                        disabled={saving}
                        className="btn-primary flex-[2] inline-flex items-center justify-center gap-2"
                      >
                        {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                        Save
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {entries.length > COLLAPSED_COUNT && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs font-medium text-farm-green hover:underline min-h-[32px]">
          {showAll ? "Show fewer" : `Show all ${entries.length}`}
        </button>
      )}
    </section>
  );
}
