"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { SPROUT_DAYS, STAGE_META, greenhouseWeeks, parseGreenhouseRacks, rackSpaces, traysToSow } from "@/lib/planting-calendar";
import type { GreenhouseBatch, GreenhouseRack, GreenhouseWeek, TraySpaces } from "@/lib/planting-calendar";
import ShelfPlan from "./ShelfPlan";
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
      <button type="button" onClick={() => onOpen(b.plantingIds[0]!)} className="w-full px-4 py-2 text-left hover:bg-farm-cream/40">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium text-farm-dark">{b.label}</span>
          {b.started ? (
            <span className="flex-shrink-0 text-xs text-farm-green">{b.traysNow ? `${plural(b.traysNow, "tray")} growing` : "Sown"}</span>
          ) : b.sowCells !== null ? (
            <span className="flex-shrink-0 text-sm font-semibold tabular-nums text-farm-dark">Sow {b.sowCells}</span>
          ) : null}
        </span>
        <span className="block text-xs text-farm-muted">
          {b.started
            ? `Sown ${monthDayYear(b.sow, year)}`
            : b.sowCells !== null
              ? `${b.plants} plants needed, ${extraText(b)}, ${cells}-cell trays`
              : "Plant count or tray size not entered"}
          {b.pots && `. ${monthDayYear(b.pots.date, year)}: ${b.pots.count} to ${b.pots.inch} in pots${b.pots.outside ? ", outside" : ""}`}
        </span>
        <span className="block text-xs text-farm-dark">
          Out {monthDayYear(b.out, year)}
          {b.where.length > 0 && ` to ${b.where.join(", ")}`}, after {stay(b.days)}
        </span>
        {b.timing && b.rule && (
          <span className="block text-xs text-amber-800">
            {b.timing === "long" ? "Longer" : "Shorter"} than usual. {b.crop} is normally inside {weeksRange(...b.rule.days)}.
          </span>
        )}
      </button>
    </li>
  );
}

/** "Jan 11 (4 over), Jan 18 (2 over) and 3 more". */
function weekList(weeks: GreenhouseWeek[], year: number, by: (over: number) => string): string {
  const first = weeks.slice(0, 6).map((w) => `${monthDayYear(w.start, year)} (${by(w.over)})`).join(", ");
  return weeks.length > 6 ? `${first} and ${weeks.length - 6} more` : first;
}

type RackDraft = { shelves:string; dark:string; trays:string; use:"starts"|"holding"|"spare" };
function RacksForm({ racks, onSaved, onCancel, practice }: {
  racks: GreenhouseRack[]; onSaved: (racks: GreenhouseRack[]) => void; onCancel: () => void; practice:boolean;
}) {
  const [draft,setDraft] = useState<RackDraft[]>(()=>racks.map(r=>({
    trays:String(r.trays),shelves:String(r.shelves),dark:String(r.dark),use:r.use??"starts"
  })));
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  function change(i:number,patch:Partial<RackDraft>){
    setDraft(list=>list.map((r,j)=>i===j?{...r,...patch}:r));
    setError("");
  }
  function count(value:string){return /^\d+$/.test(value)?Number(value):null;}
  async function save(){
    const value=JSON.stringify(draft.map(r=>({shelves:count(r.shelves),dark:count(r.dark),
      trays:count(r.trays),...(r.use!=="starts" && {use:r.use})})));
    const next=parseGreenhouseRacks(value);
    if(!next.length || next.some(r=>!r.shelves)){
      setError("Enter 1 to 50 shelves, 0 to 100 trays per shelf and no more dark shelves than total shelves.");
      return;
    }
    if(practice){onSaved(next);return;}
    setBusy(true);
    setError("");
    try{
      const res=await fetch("/api/settings",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({settings:{greenhouse_racks:value},previousRacks:racks}),
      });
      const json=await res.json().catch(()=>({}));
      if(!res.ok || !json.success) throw new Error(json.error || "Refresh and verify your racks before retrying.");
      onSaved(next);
    }catch(err){
      setError(err instanceof Error?err.message:"Check your racks before retrying.");
      setBusy(false);
    }
  }
  return <fieldset className="my-3 min-w-0 space-y-3 text-sm" disabled={busy}>
    <legend className="font-semibold">Tray spaces by rack</legend>
    {draft.map((r,i)=><div key={i} className="rounded-xl bg-farm-cream p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Rack {i+1}</strong>
        <button type="button" className="min-h-11 underline" onClick={()=>setDraft(list=>list.filter((_,j)=>j!==i))}>
          Remove rack {i+1}
        </button>
      </div>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <label>Use
          <select className="input-field mt-1 w-full" value={r.use}
            onChange={e=>change(i,{use:e.target.value as RackDraft["use"]})}>
            <option value="starts">Starts and microgreens</option>
            <option value="holding">Ready microgreens</option>
            <option value="spare">Equipment</option>
          </select>
        </label>
        {(["shelves","dark","trays"] as const).map(key=><label key={key}>
          {key==="shelves"?"Total shelves":key==="dark"?"Dark shelves":"Rack "+(i+1)+" trays per shelf"}
          <input type="number" inputMode="numeric" min={key==="shelves"?1:0} max={key==="trays"?100:50}
            className="input-field mt-1 block w-full" value={r[key]} onChange={e=>change(i,{[key]:e.target.value})}/>
        </label>)}
      </div>
    </div>)}
    <button type="button" disabled={draft.length>=50} className="min-h-11 underline" onClick={()=>
      setDraft([...draft,{shelves:"",dark:"0",trays:"",use:"starts"}])}>Add rack</button>
    {practice && <p>Preview only. Reload to restore the original racks.</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!draft.length} onClick={save} className="btn-primary inline-flex min-h-11 items-center gap-2">
        {busy && <Loader2 className="h-4 w-4 animate-spin"/>}{practice?"Try capacity":"Save"}
      </button>
      <button type="button" className="btn-ghost min-h-11" onClick={onCancel}>Cancel</button>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </fieldset>;
}

export function Room({
  batches,
  racks,
  microgreens,
  todayIso,
  year,
  onSaved,
  practice,
}: {
  practice:boolean;
  batches: GreenhouseBatch[];
  racks: GreenhouseRack[];
  microgreens: TraySpaces | null;
  todayIso: string;
  year: number;
  onSaved: (racks: GreenhouseRack[]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const room = useMemo(() => rackSpaces(racks), [racks]);
  const alone = useMemo(() => greenhouseWeeks(batches, todayIso, room), [batches, todayIso, room]);
  const shared = useMemo(() => (microgreens ? greenhouseWeeks(batches, todayIso, room, microgreens) : null), [batches, todayIso, room, microgreens]);
  const others = microgreens ? microgreens.lit + microgreens.dark : 0;
  const all = room.lit + room.dark;
  const starting = racks.filter((r) => !r.use).length;
  // The fullest week of each month.
  const months = useMemo(() => {
    const out = new Map<string, GreenhouseWeek>();
    for (const w of shared ?? alone) {
      const key = w.start.slice(0, 7);
      const best = out.get(key);
      const fuller = !best || w.over > best.over || (w.over === best.over && w.lit + w.dark > best.lit + best.dark) ? w : best;
      out.set(key, { ...fuller, potsOutside: Math.max(w.potsOutside, best?.potsOutside ?? 0) });
    }
    return Array.from(out.values());
  }, [alone, shared]);
  const scale = Math.max(all, 1, ...months.map((m) => m.lit + m.dark + others));
  const incomplete=batches.some(b=>b.out>todayIso && (b.review || (!b.traysNow && !(b.rule && b.sowCells))));
  const line = (label: string, weeks: GreenhouseWeek[], by: (over: number) => string) => {
    const over = weeks.filter((w) => w.over > 0);
    return (
      <p className={cn("mt-1 text-xs", over.length > 0 ? "text-red-700" : "text-farm-dark")}>
        <strong>{label}:</strong> {over.length === 0 ? incomplete ? "check missing counts and dates before relying on this estimate." : "every week fits." : `too full in ${plural(over.length, "week")}: ${weekList(over, year, by)}.`}
      </p>
    );
  };

  return (
    <section aria-label="Room in the greenhouse" className={cn(CARD, "p-4")}>
      <h3 className={HEADING}>Room</h3>
      {racks.length === 0 ? (
        <p className="mt-1 text-xs text-farm-dark">The racks are not entered, so full weeks cannot be marked.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-farm-dark">
            {plural(starting, "rack")} for starts, {all} trays: {room.lit} under lights and {room.dark} on the bottom shelves for sprouting.
            {room.holding > 0 && ` Microgreens ready to harvest have their own rack (${room.holding} trays).`}
            {room.spare > 0 && ` The equipment rack could take ${room.spare} more trays, but it has no lights, so only sprouting ones.`}
          </p>
          {line("Starts alone", alone, (n) => `${n} over`)}
          {shared && line(`With the ${plural(others, "microgreen tray")} growing now`, shared, (n) => (n > others ? "no room for microgreens" : `grow ${n} fewer`))}
        </>
      )}
      {editing ? (
        <RacksForm practice={practice} racks={racks} onSaved={(next) => { onSaved(next); setEditing(false); }} onCancel={() => setEditing(false)} />
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="min-h-[44px] text-sm text-farm-green underline underline-offset-2">
          {racks.length ? "Change the racks" : "Set up racks"}
        </button>
      )}
      <ul className="mt-1 space-y-1.5">
        {months.map((m) => {
          const starts = m.lit + m.dark;
          const full = racks.length > 0 && m.over > 0;
          return (
            <li key={m.start} className="grid grid-cols-[56px_1fr_auto] items-center gap-2 text-xs">
              <span className="text-farm-muted">{new Date(`${m.start}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })}</span>
              <span aria-hidden="true" className="flex h-3 overflow-hidden rounded-sm bg-farm-dark/[0.05]">
                <span className={cn("h-3", full ? "bg-red-700" : "bg-farm-green")} style={{ width: `${(100 * starts) / scale}%` }} />
                <span className={cn("h-3", full ? "bg-red-700/40" : "bg-farm-green/30")} style={{ width: `${(100 * others) / scale}%` }} />
              </span>
              <span className={cn("tabular-nums", full ? "text-red-700" : "text-farm-dark")}>
                {starts}{others > 0 && ` + ${others}`}
                {m.potsOutside > 0 && <span className="text-farm-muted">, {m.potsOutside} pots outside</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className={cn(SMALL, "mt-3")}>
        Each bar is the fullest week of the month: starts{others > 0 && ", then microgreens in the paler shade, taken as the same number every week; ready ones are not counted"}. One space is a standard 10
        by 20 inch tray, or the pots that stand on one. A new sowing is counted on the bottom shelves for its first {SPROUT_DAYS} days, then under lights.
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
  racks,
  microgreens,
  todayIso,
  onOpen,
  onRacksSaved,
  rackPractice=false,
}: {
  rackPractice?:boolean;
  /** What the search and filters leave. */
  batches: GreenhouseBatch[];
  /** Everything: the room is always counted for the whole greenhouse. */
  allBatches: GreenhouseBatch[];
  racks: GreenhouseRack[];
  /** Microgreen trays growing on the shared racks today, ready ones left out; null when they could not be read. */
  microgreens: TraySpaces | null;
  todayIso: string;
  onOpen: (id: string) => void;
  onRacksSaved: (racks: GreenhouseRack[]) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const year = Number(todayIso.slice(0, 4));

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
      <ShelfPlan batches={allBatches} racks={racks} microgreens={microgreens} todayIso={todayIso}/>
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
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 bg-farm-cream/60 px-4 py-1.5">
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

      <Room batches={allBatches} racks={racks} microgreens={microgreens} todayIso={todayIso} year={year} onSaved={onRacksSaved} practice={rackPractice} />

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
