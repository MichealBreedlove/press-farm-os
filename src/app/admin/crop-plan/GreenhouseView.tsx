"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { STAGE_META, greenhouseWeeks, parseGreenhouseRoom, traysToSow } from "@/lib/planting-calendar";
import type { GreenhouseBatch, GreenhouseWeek } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";
import { monthDay, monthDayYear, shortDate } from "./format";

/** Sowing days listed before "Show all". */
const FIRST_DAYS = 8;

const CARD = "bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden";
const HEADING = "font-display text-lg text-farm-dark leading-tight";
const SMALL = "text-[11px] text-farm-muted leading-relaxed";

function plural(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? "" : "s"}`;
}

/** "9 weeks", or "19 days" for a short stay. */
function stay(days: number): string {
  return days < 21 ? `${days} days` : plural(Math.round(days / 7), "week");
}

function weeksRange(low: number, high: number): string {
  const [a, b] = [Math.round(low / 7), Math.round(high / 7)];
  return a === b ? plural(a, "week") : `${a} to ${b} weeks`;
}

function extraText(b: GreenhouseBatch): string {
  if (!b.rule || b.sowCells === null || b.plants === null) return "";
  return `${b.sowCells - b.plants} extra`;
}

/** What the greenhouse timeline's colours mean. */
export function GreenhouseLegend() {
  return (
    <ul aria-label="Color key" className="flex flex-wrap gap-x-5 gap-y-1.5 border-b border-farm-dark/5 px-3 py-2.5 text-xs text-farm-dark">
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className={cn("h-3.5 w-6 rounded-sm", STAGE_META.tray.bar)} /> In trays
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className={cn("h-3.5 w-6 rounded-sm", STAGE_META.growing.bar)} /> Moved to pots
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className="h-3.5 w-6 rounded-sm border border-dashed border-farm-green" /> Not sown yet
      </li>
    </ul>
  );
}

function BatchRow({ batch: b, year, onOpen }: { batch: GreenhouseBatch; year: number; onOpen: (id: string) => void }) {
  const cells = b.rule?.cells;
  return (
    <li>
      <button type="button" onClick={() => onOpen(b.plantingIds[0]!)} className="w-full px-4 py-3 text-left hover:bg-farm-cream/40">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium text-farm-dark">{b.label}</span>
          {b.started ? (
            <span className="flex-shrink-0 text-xs text-farm-green">{b.traysNow ? `${plural(b.traysNow, "tray")} growing` : "Sown"}</span>
          ) : b.sowCells !== null ? (
            <span className="flex-shrink-0 text-sm font-semibold tabular-nums text-farm-dark">Sow {b.sowCells}</span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-xs text-farm-muted">
          {b.started
            ? `Sown ${monthDayYear(b.sow, year)}`
            : b.sowCells !== null
              ? `${b.plants} plants needed, ${extraText(b)}, ${cells}-cell trays`
              : "Plant count or tray size not entered"}
        </span>
        {b.pots && (
          <span className="mt-0.5 block text-xs text-farm-muted">
            {monthDayYear(b.pots.date, year)}: move {b.pots.count} to {b.pots.inch} in pots{b.pots.outside ? ", kept outside" : ""}
          </span>
        )}
        <span className="mt-0.5 block text-xs text-farm-dark">
          Out {monthDayYear(b.out, year)}
          {b.where.length > 0 && ` to ${b.where.join(", ")}`}, after {stay(b.days)}
        </span>
        {b.timing && b.rule && (
          <span className="mt-1 block text-xs text-amber-800">
            {b.timing === "long" ? "Longer" : "Shorter"} than usual. {b.crop} is normally inside {weeksRange(...b.rule.days)}.
          </span>
        )}
      </button>
    </li>
  );
}

function Room({ weeks, room, year, onSaved }: { weeks: GreenhouseWeek[]; room: number | null; year: number; onSaved: (room: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The fullest week of each month.
  const months = useMemo(() => {
    const out = new Map<string, GreenhouseWeek>();
    for (const w of weeks) {
      const key = w.start.slice(0, 7);
      const best = out.get(key);
      if (!best || w.spaces > best.spaces) out.set(key, { ...w, potsOutside: Math.max(w.potsOutside, best?.potsOutside ?? 0) });
      else if (w.potsOutside > best.potsOutside) out.set(key, { ...best, potsOutside: w.potsOutside });
    }
    return Array.from(out.values());
  }, [weeks]);
  const over = room === null ? [] : weeks.filter((w) => w.spaces > room);
  const scale = Math.max(room ?? 0, 1, ...months.map((m) => m.spaces));

  async function save() {
    const next = parseGreenhouseRoom(draft);
    if (next === null) {
      setError("Enter a whole number of trays.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { greenhouse_room: String(next) } }),
      });
      const json = await res.json().catch(() => ({}));
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || !json.success) throw new Error(json.error ?? "That didn't save. Sign in again if this keeps happening.");
      onSaved(next);
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the room.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Room in the greenhouse" className={cn(CARD, "p-4")}>
      <h3 className={HEADING}>Room</h3>
      <p className={cn("mt-1 text-xs", over.length > 0 ? "text-red-700" : "text-farm-dark")}>
        {room === null
          ? "Enter how many trays fit to see which weeks are too full."
          : over.length === 0
            ? `Every week fits in ${plural(room, "tray space")}.`
            : `Over ${plural(room, "tray space")} in ${plural(over.length, "week")}: ${over.slice(0, 6).map((w) => `${monthDayYear(w.start, year)} (${w.spaces})`).join(", ")}${over.length > 6 ? ` and ${over.length - 6} more` : ""}.`}
      </p>
      {draft === null ? (
        <button type="button" onClick={() => setDraft(room === null ? "" : String(room))} className="min-h-[44px] text-xs text-farm-green underline underline-offset-2">
          {room === null ? "Enter the room" : "Change the room"}
        </button>
      ) : (
        <div className="my-2 space-y-2">
          <label className="form-label" htmlFor="pc-greenhouse-room">Trays that fit, not counting microgreens</label>
          <div className="flex gap-2">
            <input id="pc-greenhouse-room" type="number" inputMode="numeric" min={1} value={draft} onChange={(e) => setDraft(e.target.value)} className="input-field w-24" />
            <button type="button" onClick={save} disabled={busy} className="btn-primary inline-flex items-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save
            </button>
            <button type="button" onClick={() => { setDraft(null); setError(null); }} className="btn-ghost min-h-[44px]">Cancel</button>
          </div>
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </div>
      )}
      <ul className="space-y-1.5">
        {months.map((m) => (
          <li key={m.start} className="grid grid-cols-[56px_1fr_auto] items-center gap-2 text-xs">
            <span className="text-farm-muted">{new Date(`${m.start}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })}</span>
            <span aria-hidden="true" className="h-3 rounded-sm bg-farm-dark/[0.05]">
              <span
                className={cn("block h-3 rounded-sm", room !== null && m.spaces > room ? "bg-red-700" : "bg-farm-green")}
                style={{ width: `${(100 * m.spaces) / scale}%` }}
              />
            </span>
            <span className="tabular-nums text-farm-dark">
              {m.spaces}
              {m.potsOutside > 0 && <span className="text-farm-muted"> + {m.potsOutside} pots outside</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className={cn(SMALL, "mt-3")}>
        Each bar is the fullest week of the month. One space is a standard 10 by 20 inch tray, or the pots that stand on one. Microgreen trays are not counted.
      </p>
    </section>
  );
}

/**
 * The greenhouse, under its timeline: what is in there now, what to sow on
 * which day and how many, whether it all fits, and how long each crop takes.
 * Read from the plantings (`greenhouseBatches`), so moving a row's dates on
 * the calendar changes this. Never printed.
 */
export function GreenhouseView({
  batches,
  allBatches,
  room,
  todayIso,
  onOpen,
  onRoomSaved,
}: {
  /** What the search and filters leave. */
  batches: GreenhouseBatch[];
  /** Everything: the room is always counted for the whole greenhouse. */
  allBatches: GreenhouseBatch[];
  room: number | null;
  todayIso: string;
  onOpen: (id: string) => void;
  onRoomSaved: (room: number) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const year = Number(todayIso.slice(0, 4));
  const weeks = useMemo(() => greenhouseWeeks(allBatches, todayIso), [allBatches, todayIso]);

  const inside = batches.filter((b) => b.started && b.out >= todayIso);
  const days = useMemo(() => {
    const by = new Map<string, GreenhouseBatch[]>();
    for (const b of batches) if (!b.started && b.out >= todayIso) by.set(b.sow, [...(by.get(b.sow) ?? []), b]);
    return Array.from(by);
  }, [batches, todayIso]);

  const crops = useMemo(() => {
    const by = new Map<string, GreenhouseBatch[]>();
    for (const b of batches) if (b.out >= todayIso && b.rule) by.set(b.crop, [...(by.get(b.crop) ?? []), b]);
    return Array.from(by).sort(([a], [b]) => a.localeCompare(b));
  }, [batches, todayIso]);

  return (
    <div className="print-hide space-y-6">
      {inside.length > 0 && (
        <section aria-label="In the greenhouse now" className={CARD}>
          <h3 className={cn(HEADING, "px-4 pt-4 pb-1")}>In the greenhouse now</h3>
          <ul className="divide-y divide-farm-dark/5">
            {inside.map((b) => <BatchRow key={b.key} batch={b} year={year} onOpen={onOpen} />)}
          </ul>
        </section>
      )}

      <section aria-label="What to sow">
        <h3 className={HEADING}>What to sow, by day</h3>
        <p className={cn(SMALL, "mt-1")}>More is sown than the rows need, because not every seed comes up. Dates follow the planting calendar.</p>
        {days.length === 0 && <p className="mt-3 text-sm text-farm-muted">Nothing left to sow in trays.</p>}
        <div className="mt-3 space-y-3">
          {(showAll ? days : days.slice(0, FIRST_DAYS)).map(([sow, list]) => {
            const trays = traysToSow(list);
            const late = sow < todayIso;
            return (
              <div key={sow} data-sowing-day={sow} className={CARD}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 bg-farm-cream/60 px-4 py-2.5">
                  <p className={cn("text-sm font-semibold", late ? "text-red-700" : "text-farm-dark")}>
                    {shortDate(sow, true)}{late && " (late)"}
                  </p>
                  <p className="text-xs text-farm-dark">{trays.map((t) => `${plural(t.trays, "tray")} of ${t.cells}`).join(" + ")}</p>
                </div>
                <ul className="divide-y divide-farm-dark/5">
                  {list.map((b) => <BatchRow key={b.key} batch={b} year={year} onOpen={onOpen} />)}
                </ul>
              </div>
            );
          })}
        </div>
        {days.length > FIRST_DAYS && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 min-h-[44px] text-xs text-farm-green underline underline-offset-2">
            {showAll ? "Show fewer" : `Show all ${days.length} sowing days, through ${monthDay(days[days.length - 1]![0])} ${days[days.length - 1]![0].slice(0, 4)}`}
          </button>
        )}
      </section>

      <Room weeks={weeks} room={room} year={year} onSaved={onRoomSaved} />

      {crops.length > 0 && (
        <section aria-label="How long each crop takes" className={CARD}>
          <h3 className={cn(HEADING, "px-4 pt-4 pb-1")}>How long each crop takes</h3>
          <ul className="divide-y divide-farm-dark/5">
            {crops.map(([crop, list]) => {
              const planned = list.map((b) => b.days);
              const notes = Array.from(new Set(list.map((b) => b.rule!)));
              return (
                <li key={crop}>
                  <details className="group">
                    <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
                      <span className="text-sm text-farm-dark">{crop}</span>
                      <span className="flex items-center gap-2 text-xs text-farm-muted">
                        {weeksRange(Math.min(...planned), Math.max(...planned))}
                        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                      </span>
                    </summary>
                    {notes.map((r) => (
                      <p key={`${r.crop.join()}${r.variety?.join() ?? ""}`} className="px-4 pb-3 text-xs leading-relaxed text-farm-muted">
                        Usually {weeksRange(...r.days)} from sowing to planting out, in {r.cells}-cell trays.
                        {r.pots && ` Moved to ${r.pots.inch} in pots around day ${r.pots.day} when it stays longer than ${r.pots.over} days.`}
                        {r.warmth && ` ${r.warmth}.`}
                        {r.note && ` ${r.note}`}
                      </p>
                    ))}
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
