import { useMemo, useState } from "react";
import Link from "next/link";
import { addDays } from "@/lib/forecasting/dates";
import { extendedHarvest, recipe, sowings, type Balance, type PlanningData } from "@/lib/planning/plan";
import { WEEKS } from "@/lib/planning/supply";
import { fieldYields, repeatTarget } from "@/lib/planning/succession";
import Succession from "./Succession";
import type { SowInput } from "@/lib/planning/scheduling";
import { day, control, qty, unitName, weekLabel } from "./format";

type Source = { data: PlanningData; estimates:boolean; trials:Record<string,string>;
  suggested?:{target:number;weeks:number;first:string} };
function Schedule({ data, row, estimates, trials, suggested }: Source & { row: Balance }) {
  const base = recipe(row, data.crops);
  const shortage = row.supply == null ? null : Math.max(0, row.need - row.supply);
  const [target, setTarget] = useState(suggested ? String(suggested.target) : shortage == null ? "" : String(Math.ceil(shortage * 100 - 1e-8) / 100));
  const [rate, setRate] = useState(base.rate ? String(base.rate) : "");
  const [days, setDays] = useState(base.days ? String(base.days) : "");
  const [span, setSpan] = useState(base.harvestDays ? String(base.harvestDays) : "");
  const [weeks, setWeeks] = useState(suggested?.weeks??1);
  const [first, setFirst] = useState(suggested?.first??row.by);
  const unit = unitName(row.unit);
  const trial = Array.from({ length: weeks }, (_, i) => trials[(row.week + i) + "/" + row.id]).some(Boolean);
  const trays = base.method === "trays";
  const [method, setMethod] = useState<SowInput["method"] | "">(
    trays ? "trays" : row.item.sow_method === "transplant" || row.item.sow_method === "direct_seed" ? row.item.sow_method : ""
  );
  const [onlyRow, setOnlyRow] = useState("");
  const [indoor, setIndoor] = useState(String(row.item.indoor_start_weeks ?? ""));
  const indoorWeeks = method === "transplant" ? Number(indoor) : 0;
  const fieldDays = Number(days) - indoorWeeks * 7;
  const timingIssue = trays ? null : !method ? "Choose a starting method to check row space." :
    method === "transplant" && (!Number.isInteger(indoorWeeks) || indoorWeeks < 1 || indoorWeeks > 52) ?
      "Enter 1 to 52 whole weeks in trays." :
      fieldDays < 1 || fieldDays > 730 ? "Allow 1 to 730 days in the field before the first harvest. Include tray time in the total days." : null;
  const event = row.demand.some(d => d.eventQty > 0);
  const repeats = useMemo(()=>repeatTarget(data,row,estimates,trials),[data,row,estimates,trials]);
  const yields = trays ? [] : fieldYields(row,data.succession);
  const runs = first && first >= data.today && first <= addDays(data.today, 365)
    ? sowings(first, row.unit, Number(target), weeks, { ...base, days: Number(days), rate: Number(rate), harvestDays: Number(span) })
    : [];
  const extension = !trays && runs.length ? extendedHarvest(first, weeks, Number(span)) : null;
  return (
    <section className="mt-4 space-y-4 border-t border-stone-200 pt-4">
      <h3 className="text-lg font-semibold">{row.item.name} · {unit}</h3>
      <p>Week of {day(row.start)} · All kitchens · {estimates ? "Includes estimates" : "Confirmed orders"}</p>
      <dl aria-label="Weekly balance" className="grid gap-2 rounded-xl bg-stone-50 p-3 sm:grid-cols-3">
        <div><dt>Weekly demand</dt><dd className="text-lg font-semibold">{qty(row.need)} {row.unit.toUpperCase()}</dd></div>
        <div><dt>{trials[row.week + "/" + row.id] ? "Trial harvest" : "Projected harvest"}</dt>
          <dd className="text-lg font-semibold">{row.supply == null ? "Unknown" : qty(row.supply) + " " + row.unit.toUpperCase()}</dd></div>
        <div><dt>Anticipated shortage</dt>
          <dd className={"text-lg font-semibold " + (shortage ? "text-amber-900" : "text-farm-green-dark")}>
            {shortage == null ? "Check the field" : qty(shortage) + " " + row.unit.toUpperCase()}
          </dd></div>
      </dl>
      <p className="rounded-xl bg-amber-50 p-3 text-amber-950">
        {row.supply == null ? "Check what is already growing, then enter only the additional amount needed. " : "Review the weekly gap before using it as a target. "}
        {event && "This includes an event. Repeat only if you expect the same need again. "}
        {base.note}
      </p>
      {!trays && !base.rate && <div className="rounded-lg bg-farm-cream p-3">
        <p>Enter the total {unit.toLowerCase()} yield from one row foot over the entire picking period. Use a measured rate for this crop, size and pack.</p>
        {!data.demo && <Link href={"/admin/items/" + row.item.id} prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline">
          Set yield per row foot and pack unit in Items →
        </Link>}
      </div>}
      {repeats && <div className="space-y-2 rounded-xl bg-farm-green-light p-3">
        <h4 className="font-bold text-farm-green-dark">Repeat shortage · {repeats.weeks} consecutive weeks</h4>
        <p>The smallest gap is {repeats.amount} {row.unit.toUpperCase()} per week across all kitchens.
          {" "}{estimates ? "Includes estimates." : "Based on confirmed orders."} Verify delivery days and any larger gaps.</p>
        <button type="button" className="min-h-11 rounded-xl bg-farm-green-dark px-4 font-semibold text-white"
          onClick={()=>{setFirst(repeats.first); setTarget(String(repeats.amount)); setWeeks(repeats.weeks);}}>Try this weekly amount</button>
      </div>}
      {!!yields.length && <div className="rounded-xl border border-stone-200 p-3">
        <h4 className="font-semibold">Measured Yountville yields</h4>
        <p>Choose a matching variety to try its median per foot.</p>
        {yields.map(y=><button type="button" key={y.variety} onClick={()=>setRate(String(y.perFoot))}
          className="mt-2 block min-h-11 rounded-xl bg-farm-green-light px-3 py-2 text-left font-semibold text-farm-green-dark">
          Use {qty(y.perFoot)} {y.unit.toUpperCase()} · {y.variety || "Variety unrecorded"} · {y.size} · {y.plantings} finished plantings</button>)}
      </div>}
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0">Additional {unit} per week
          <input type="number" min="0" step="any" inputMode="decimal" className={control} placeholder="Enter extra needed" value={target} onChange={e => setTarget(e.target.value)} />
        </label>
        <label className="min-w-0">Yield per {trays ? "tray" : "row foot"} ({unit})
          <input type="number" min="0" step="any" inputMode="decimal" className={control} placeholder="Enter your yield" value={rate} onChange={e => setRate(e.target.value)} />
        </label>
        {!trays && <label className="min-w-0">How will you start the crop?
          <select className={control} value={method} onChange={e => setMethod(e.target.value === "transplant" ? "transplant" :
            e.target.value === "direct_seed" ? "direct_seed" : "")}>
            <option value="">Choose how to sow</option>
            <option value="direct_seed">Sow in the field</option>
            <option value="transplant">Start in trays, transplant later</option>
          </select>
        </label>}
        {method === "transplant" && <label className="min-w-0">Weeks in trays before transplanting
          <input type="number" min={1} max={52} step={1} inputMode="numeric" className={control} value={indoor}
            onChange={e => setIndoor(e.target.value)} />
        </label>}
        <label className="min-w-0">Days from sowing to harvest
          <input type="number" min="1" max="1095" inputMode="numeric" className={control} placeholder="Enter days" value={days} onChange={e => setDays(e.target.value)} />
        </label>
        {!trays && <label className="min-w-0">Days you can pick each sowing
          <input type="number" min="1" max="730" inputMode="numeric" className={control} placeholder="Enter harvest length" value={span} onChange={e => setSpan(e.target.value)} />
        </label>}
        <label className="min-w-0">First harvest needed
          <input type="date" min={data.today} max={addDays(data.today,365)} className={control} value={first} onChange={e => setFirst(e.target.value)} />
        </label>
        <label className="min-w-0">Repeat this target for
          <select className={control} value={weeks} onChange={e => setWeeks(Number(e.target.value))}>
            {Array.from({ length: WEEKS }, (_, i) => <option key={i} value={i+1}>{i+1} {i === 0 ? "week" : "weeks"}</option>)}
          </select>
        </label>
      </div>
      <div aria-live="polite" className="rounded-xl bg-stone-50 p-4">
        {!runs.length ? <p>{target === "0" ? "No additional planting indicated for this amount." : "Enter positive quantities, whole days and a harvest date in the next year to see sow dates."}</p> : <>
          <h3 className="font-bold text-farm-green-dark">Estimated schedule · {runs.length} {runs.length === 1 ? "sowing" : "sowings"}</h3>
          {timingIssue ? <p className="mt-2 font-semibold text-amber-900">{timingIssue}</p> :
            method === "transplant" && <p className="mt-1">{indoorWeeks * 7} days in trays and {fieldDays} {fieldDays === 1 ? "day" : "days"} in the field before harvest. Check that the total growing time suits this crop.</p>}
          {runs[0].sow < data.today && <>
            <p className="mt-2 font-semibold text-amber-900">Too late to sow for the first date. Check standing crops or discuss a substitute with the kitchen.</p>
            {Number(days)<=365 && <button type="button" className="min-h-11 font-semibold text-farm-green-dark underline"
              onClick={()=>setFirst(addDays(data.today,Number(days)))}>Try sowing today for harvest {day(addDays(data.today,Number(days)))}</button>}
          </>}
          <ol className="mt-2 divide-y divide-stone-200">{runs.map(r => (
            <li key={r.sow} className="flex flex-wrap justify-between gap-1 py-3">
              <div><b>{r.sow < data.today ? "Missed " : "Sow "}<time dateTime={r.sow}>{day(r.sow)}, {r.sow.slice(0,4)}</time></b><p>For harvest {day(r.harvest)}</p></div>
              <b>{r.amount} {trays && r.amount === 1 ? "tray" : base.method}</b>
            </li>
          ))}</ol>
          {!trays && <p className="mb-2">The estimate spreads each sowing’s yield evenly across {span} picking {span === "1" ? "day" : "days"}.</p>}
          {extension && <p className="mb-2 font-semibold text-amber-900">{extension}</p>}
          <p className="text-stone-600">Rounded up per sowing. Check field space, season and other pack sizes before adding a planting.</p>
        </>}
      </div>
      {!!runs.length && runs[0].sow >= data.today && method && !timingIssue &&
        <Succession key={method} data={data} row={row} runs={runs} method={method} indoorWeeks={indoorWeeks} extension={extension}
          onlyRow={onlyRow} setOnlyRow={setOnlyRow} trays={trays} duration={Number(span)} weeks={weeks} target={Number(target)} rate={Number(rate)}
          estimates={estimates} trial={trial}/>}
      {!data.demo && <Link href={trays ? "/admin/microgreens" : "/admin/crop-plan"} className="inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline">Review {trays ? "microgreens" : "the planting calendar"} →</Link>}
    </section>
  );
}

export default function SowPanel({ data, options, initial, estimates, trials, suggested }: Source & { options: Balance[]; initial: string }) {
  const [selection, setSelection] = useState(initial);
  const row = options.find(r => r.id === selection) ?? options[0];
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
      <h2 className="text-xl font-semibold">Plan a sowing</h2>
      <p className="my-2 text-stone-600">Try a weekly target for {weekLabel(data.today, row?.week ?? 0)}. Estimates reset when you leave. Only a separate manager approval can schedule work.</p>
      {row ? <>
        <label>Crop and pack size
          <select className={control} value={row.id} onChange={e => setSelection(e.target.value)}>
            {options.map(r => <option key={r.id} value={r.id}>{r.item.name} · {unitName(r.unit)}</option>)}
          </select>
        </label>
        <Schedule key={row.id} suggested={row.id===initial?suggested:undefined} data={data} row={row} estimates={estimates} trials={trials} />
      </> : <p>No demand for this selection. Choose another week or include estimates.</p>}
    </div>
  );
}
