"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { MILESTONE_META, MILESTONE_ORDER, plantingLabel, plantingWhere } from "@/lib/planting-calendar";
import type { PlantingEvent, PlantingRow } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";
import { shortDate } from "./format";
import type { FieldTask } from "./types";

const DAY_HEADERS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface Props {
  year: number;
  month: number;
  todayIso: string;
  events: Record<string, PlantingEvent[]>;
  tasks: Record<string, FieldTask[]>;
  plantings: Map<string, PlantingRow>;
  selected: string | null;
  onSelect: (date: string | null) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onOpen: (plantingId: string) => void;
  onAdd: (date: string) => void;
}

/**
 * Month grid of planting milestones — sow, transplant, first harvest, pull
 * out — with the open sow / transplant tasks from the task list alongside.
 * Tapping a day narrows the list under the grid to that day and offers
 * "add a planting" starting then.
 */
export function PlantingMonth({
  year,
  month,
  todayIso,
  events,
  tasks,
  plantings,
  selected,
  onSelect,
  onPrev,
  onNext,
  onToday,
  onOpen,
  onAdd,
}: Props) {
  const key = `${year}-${String(month).padStart(2, "0")}`;
  const isCurrentMonth = todayIso.startsWith(key);

  const cells = useMemo(() => {
    const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const out: Array<{ key: string; iso: string | null }> = [];
    for (let i = 0; i < firstDay; i++) out.push({ key: `pad-${i}`, iso: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${key}-${String(d).padStart(2, "0")}`;
      out.push({ key: iso, iso });
    }
    return out;
  }, [year, month, key]);

  const agendaDates = useMemo(() => {
    const dates = new Set<string>();
    for (const d of Object.keys(events)) if (d.startsWith(key)) dates.add(d);
    for (const d of Object.keys(tasks)) if (d.startsWith(key)) dates.add(d);
    const all = Array.from(dates).sort();
    return selected ? all.filter((d) => d === selected) : all;
  }, [events, tasks, key, selected]);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden select-none">
        <div className="flex items-center justify-between px-2 py-2 border-b border-farm-dark/5 bg-farm-cream/40">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous month"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-farm-muted hover:text-farm-dark rounded-xl"
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={2} />
          </button>
          <div className="text-center flex items-center gap-2">
            <p className="font-display text-lg text-farm-dark leading-none">
              {MONTH_LABELS[month - 1]} {year}
            </p>
            {!isCurrentMonth && (
              <button
                type="button"
                onClick={onToday}
                className="text-[10px] tracking-[0.18em] uppercase text-farm-green hover:underline min-h-[32px] px-1"
              >
                Today
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next month"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-farm-muted hover:text-farm-dark rounded-xl"
          >
            <ChevronRight className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        <div className="grid grid-cols-7 border-b border-farm-dark/5">
          {DAY_HEADERS.map((label, i) => (
            <div key={i} className="text-[10px] tracking-[0.18em] uppercase text-farm-muted font-semibold text-center py-2">
              {label}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7" role="grid">
          {cells.map((cell) => {
            if (!cell.iso) {
              return <div key={cell.key} className="min-h-[56px] sm:min-h-[76px] border-r border-b border-farm-dark/5 bg-farm-cream/20" />;
            }
            const iso = cell.iso;
            const dayEvents = events[iso] ?? [];
            const dayTasks = tasks[iso] ?? [];
            const kinds = MILESTONE_ORDER.filter((k) => dayEvents.some((e) => e.kind === k));
            const isToday = iso === todayIso;
            const isSelected = iso === selected;
            const late = iso < todayIso && dayEvents.some((e) => !e.done);
            const count = dayEvents.length + dayTasks.length;
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => onSelect(isSelected ? null : iso)}
                aria-pressed={isSelected}
                aria-label={`${shortDate(iso)}${count ? `, ${count} planting item${count === 1 ? "" : "s"}` : ""}`}
                className={cn(
                  "relative min-h-[56px] sm:min-h-[76px] border-r border-b border-farm-dark/5 p-1 sm:p-1.5 flex flex-col items-stretch gap-0.5 text-left transition-colors",
                  "hover:bg-farm-cream/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-farm-green/50",
                  isSelected && "bg-farm-green/5 ring-2 ring-inset ring-farm-green/60",
                  !isSelected && isToday && "bg-farm-cream/40",
                )}
              >
                <span
                  className={cn(
                    "text-xs leading-none inline-flex items-center justify-center w-6 h-6 rounded-full",
                    isToday ? "bg-farm-green text-white font-bold" : count ? "text-farm-dark font-medium" : "text-farm-muted/80",
                  )}
                >
                  {Number(iso.slice(8, 10))}
                </span>

                {/* Phone: dots. sm+: one chip per kind. */}
                <span className="mt-auto flex flex-wrap gap-0.5 sm:hidden">
                  {late && <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-600" title="Not done yet" />}
                  {kinds.map((k) => (
                    <span key={k} className={cn("inline-block w-1.5 h-1.5 rounded-full", MILESTONE_META[k].dot)} title={MILESTONE_META[k].label} />
                  ))}
                  {dayTasks.length > 0 && (
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-white ring-1 ring-farm-dark/50" title="On the task list" />
                  )}
                </span>
                <span className="mt-auto hidden sm:flex flex-col gap-0.5">
                  {kinds.slice(0, 3).map((k) => {
                    const n = dayEvents.filter((e) => e.kind === k).length;
                    return (
                      <span key={k} className={cn("px-1 py-0.5 rounded text-[9px] leading-tight truncate", MILESTONE_META[k].chip)}>
                        {MILESTONE_META[k].label}
                        {n > 1 ? ` ×${n}` : ""}
                      </span>
                    );
                  })}
                  {dayTasks.length > 0 && (
                    <span className="px-1 py-0.5 rounded text-[9px] leading-tight truncate bg-farm-cream text-farm-dark">
                      {dayTasks.length} task{dayTasks.length === 1 ? "" : "s"}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className="px-3 py-2 border-t border-farm-dark/5 bg-farm-cream/30 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-farm-muted uppercase tracking-wider">
          {MILESTONE_ORDER.map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className={cn("inline-block w-1.5 h-1.5 rounded-full", MILESTONE_META[k].dot)} />
              {MILESTONE_META[k].label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-white ring-1 ring-farm-dark/50" /> Task list
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-600" /> Not done yet
          </span>
        </div>
      </div>

      <section>
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold">
            {selected ? shortDate(selected, true) : `${MONTH_LABELS[month - 1]} at a glance`}
          </h3>
          {selected && (
            <button type="button" onClick={() => onSelect(null)} className="text-xs font-medium text-farm-green hover:underline min-h-[32px]">
              Whole month
            </button>
          )}
        </div>

        {agendaDates.length === 0 ? (
          <p className="text-sm text-farm-muted/80 italic px-1">
            {selected ? "Nothing planned for this day." : "No sowing, transplanting, first harvests or pull-outs this month."}
          </p>
        ) : (
          <ul className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm divide-y divide-farm-dark/5 overflow-hidden">
            {agendaDates.map((date) => (
              <li key={date} className="px-4 py-3 flex gap-3">
                <span className={cn("w-[74px] flex-shrink-0 text-xs font-medium pt-1", date === todayIso ? "text-farm-green" : "text-farm-dark")}>
                  {shortDate(date)}
                </span>
                <span className="min-w-0 flex-1 space-y-1.5">
                  {[...(events[date] ?? [])]
                    .sort((a, b) => MILESTONE_ORDER.indexOf(a.kind) - MILESTONE_ORDER.indexOf(b.kind))
                    .map((e) => {
                    const p = plantings.get(e.plantingId);
                    if (!p) return null;
                    const where = plantingWhere(p);
                    const overdue = !e.done && date < todayIso;
                    return (
                      <button
                        key={`${e.plantingId}-${e.kind}`}
                        type="button"
                        onClick={() => onOpen(p.id)}
                        className="w-full min-h-[44px] text-left flex items-start gap-2 rounded-lg -mx-1 px-1 hover:bg-farm-cream/50"
                      >
                        <span className={cn("mt-1 px-1.5 py-0.5 rounded text-[10px] leading-tight whitespace-nowrap", MILESTONE_META[e.kind].chip)}>
                          {MILESTONE_META[e.kind].label}
                        </span>
                        <span className="min-w-0 flex-1 py-0.5">
                          <span className={cn("block text-sm truncate", e.done ? "text-farm-muted" : "text-farm-dark font-medium")}>
                            {plantingLabel(p)}
                          </span>
                          <span className="block text-[11px] text-farm-muted truncate">
                            {where ?? "No location yet"}
                            {overdue && <span className="text-red-700 font-medium"> · not done yet</span>}
                          </span>
                        </span>
                        {e.done && <Check className="w-4 h-4 text-farm-green mt-1 flex-shrink-0" aria-label="Done" />}
                      </button>
                    );
                  })}
                  {(tasks[date] ?? []).map((t) => (
                    <Link
                      key={t.id}
                      href={`/admin/tasks/${t.id}`}
                      className="min-h-[44px] flex items-start gap-2 rounded-lg -mx-1 px-1 hover:bg-farm-cream/50"
                    >
                      <span className="mt-1 px-1.5 py-0.5 rounded text-[10px] leading-tight whitespace-nowrap bg-farm-cream text-farm-dark border border-farm-dark/10">
                        Task list
                      </span>
                      <span className="min-w-0 flex-1 py-0.5">
                        <span className="block text-sm text-farm-dark truncate">{t.title}</span>
                        {t.where && <span className="block text-[11px] text-farm-muted truncate">{t.where}</span>}
                      </span>
                    </Link>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}

        {selected && (
          <button
            type="button"
            onClick={() => onAdd(selected)}
            className="mt-3 btn-secondary w-full inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" /> Add a planting sown {shortDate(selected)}
          </button>
        )}
      </section>
    </div>
  );
}
