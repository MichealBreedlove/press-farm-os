"use client";

import Link from "next/link";
import { useState } from "react";
import { addDays } from "@/lib/forecasting/dates";
import type { Review } from "@/lib/forecast-review/server";

const card = "min-w-0 space-y-3 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5";
const input = "mt-1 block min-h-11 w-full min-w-0 max-w-full rounded-xl border border-stone-300 bg-white px-3 text-base font-normal";
const button = (on = false) => "min-h-11 rounded-xl border px-3 py-2 font-semibold disabled:opacity-50 " +
  (on ? "border-farm-green-dark bg-farm-green-dark text-white" : "border-stone-300 bg-white text-farm-green-dark");
const quantity = (n: number | null) => n === null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const pct = (n: number | null) => n === null ? "Not scored" : Math.round(100*n) + "%";
type FieldData = NonNullable<Review["field"]>;
type Crop = FieldData["crops"][number];

function Trial({ crop }: {crop: Crop}) {
  const [length, setLength] = useState("10");
  const feet = Number(length);
  const unit = crop.unit.toUpperCase();
  return <div className="space-y-2 rounded-xl bg-farm-cream p-3">
    <label className="block font-semibold">Trial row feet
      <input type="number" min="0.01" step="any" inputMode="decimal" className={input}
        value={length} onChange={e => setLength(e.target.value)} />
    </label>
    <div role="status">
      {!(feet > 0 && Number.isFinite(feet)) ? "Enter a positive row length." :
        crop.chosen === null ? "Add a yield rate or record three comparable finished plantings." : <>
          <strong className="text-lg text-farm-green-dark">{quantity(feet * crop.chosen)} {unit} estimated</strong>
          <p>Full harvest for this length. {crop.catalog !== null && "Catalog estimate · " + quantity(feet * crop.catalog) + " " + unit + "."}</p>
          {crop.low !== null && crop.high !== null && <p>Observed range at this length · {quantity(feet*crop.low)}–{quantity(feet*crop.high)} {unit}</p>}
        </>}
    </div>
    <p className="text-xs text-stone-600">This trial leaves measured field lengths unchanged.</p>
  </div>;
}

function CropReview({ field }: {field: FieldData}) {
  const [index, setIndex] = useState(0);
  const { crops, excluded: x } = field;
  const crop = crops[index];
  const unit = crop?.unit.toUpperCase();
  const last = crop?.replay[0];
  return <>
    <div className={card}>
      <h3 className="text-lg font-semibold">Field yield check</h3>
      <p>Compare measured harvests with a forecast rebuilt from earlier rows. These are retrospective checks, using today’s catalog rate for comparison.</p>
      <p className="text-stone-600">Excluded · {x.details} with incomplete dates, lengths or crop details · {x.records} with missing or unverified picks · {x.units} with unclear units · {x.planned} planned only.</p>
      {!crop ? <p className="font-semibold">No comparable plantings yet. Record row feet, site, dates and actual harvest amounts.</p> :
        <label className="block font-semibold">Crop, site, variety, size and unit
          <select className={input} value={index} onChange={e => setIndex(Number(e.target.value))}>
            {crops.map((c,i) => <option key={i} value={i}>{c.label} · {c.unit.toUpperCase()}</option>)}
          </select>
        </label>}
    </div>
    {crop && <section className={card}>
      <div>
        <p className="text-stone-600">{crop.label}</p>
        <h3 className="text-xl font-semibold text-farm-green-dark">{crop.useMeasured ? "Using measured yield" :
          crop.catalog !== null ? "Using catalog yield" : "Insufficient history"}</h3>
        <p>{crop.count} finished plantings · {unit} per row foot</p>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        {([["Catalog", crop.catalog], ["Measured median", crop.learned]] as const).map(([label,value]) =>
          <div key={label} className="rounded-xl bg-stone-50 p-3">
            <dt>{label}</dt><dd className="text-xl font-semibold">{quantity(value)}</dd>
          </div>)}
      </dl>
      {last && <div className="rounded-xl border border-stone-200 p-3">
        <p className="font-semibold">Last harvest · closed {last.closed} · {quantity(last.feet)} ft</p>
        <p>Measured {quantity(last.actual)} {unit} · Rebuilt forecast {quantity(last.predicted)} · Catalog {quantity(last.reference)}</p>
        {last.predicted !== null && <p>{last.actual === last.predicted ? "Matched the forecast" :
          quantity(Math.abs(last.actual - last.predicted)) + " " + unit + (last.actual < last.predicted ? " below forecast" : " above forecast")}</p>}
      </div>}
      <p>{crop.tested} comparable checks · Forecast error {pct(crop.learnedError)} · Catalog error {pct(crop.catalogError)}</p>
      {crop.tested < 3 && <p className="font-semibold text-amber-900">Limited evidence. Three earlier plantings are needed to make each test forecast.</p>}
      <details>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold underline">How the rate is selected</summary>
        <p>Each forecast uses the median yield per foot from up to 12 matching plantings finished before its first harvest.
          The measured rate uses up to 12 recent finished plantings ({crop.recent} available).
          Finished rows need recorded lengths. Standing rows can also use your saved field map.</p>
        <p className="mt-2">The last six comparable checks measure absolute errors divided by total actual harvest.
          A measured rate replaces the catalog estimate here only after at least three checks, at most 45% error and over 10% relative improvement.
          When no catalog rate exists, three measured rows suffice for a provisional estimate.</p>
      </details>
      {crop.learnedError !== null && crop.learnedError > 0.45 &&
        <p className="font-semibold text-amber-900">Measured rates have varied widely. Check this crop in the field before promising a quantity.</p>}
      <Trial key={index} crop={crop} />
      <h4 className="font-semibold">Standing rows · harvest windows open in the next 12 weeks</h4>
      {!crop.next.length && <p>No verified standing rows in this group.</p>}
      {crop.next.map((p,i) => <div key={i} className="border-t pt-2">
        <strong>{p.start} – {p.through} · {quantity(p.feet)} ft</strong>
        <p>{quantity(p.picked)} {unit} picked · {p.remaining === null ? "Yield unknown" : quantity(p.remaining)+" "+unit+" estimated remaining"}</p>
        {p.reference !== null && <p>Catalog remaining · {quantity(p.reference)} {unit}</p>}
      </div>)}
      <p className="text-xs text-stone-600">Remaining yield covers the rest of each harvest window. Earlier picks cap availability. Late days do not roll forward.</p>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold underline">Predicted and actual harvests · latest {crop.replay.length}</summary>
        {!crop.replay.length && <p>No verified finished harvests.</p>}
        {crop.replay.map((p,i) => <div className="border-t py-2" key={i}>
          <p className="font-semibold">Closed {p.closed} · {quantity(p.feet)} ft · {p.examples} prior rows</p>
          <p>Predicted {quantity(p.predicted)} · Actual {quantity(p.actual)} · Catalog {quantity(p.reference)} {unit}</p>
        </div>)}
      </details>
    </section>}
  </>;
}

function KitchenReview({ today, data }: { today: string; data: NonNullable<Review["demand"]> }) {
  const [index, setIndex] = useState(0);
  const [week, setWeek] = useState(0);
  const [filter, setFilter] = useState("");
  const [visible, setVisible] = useState(12);
  const kitchen = data[index];
  const start = addDays(today, week * 7);
  const rows = kitchen.rows.filter(r => [r.name,r.unit,r.variant].join(" ").toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a,b) => Number(b.weeks[week].ordered > 0) - Number(a.weeks[week].ordered > 0) ||
      Number(b.weeks[week].extra > 0) - Number(a.weeks[week].extra > 0));
  return <>
    <section className={card}>
      <div className="grid grid-cols-2 gap-2">{data.map((k,i) =>
        <button type="button" key={k.name} className={button(index===i)} aria-pressed={index===i}
          onClick={() => { setIndex(i); setVisible(12); }}>{k.name}</button>)}</div>
      <p aria-live="polite" className="text-center text-base font-semibold">{start} – {addDays(start,6)}</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={week===0} className={button()} onClick={() => setWeek(week-1)}>Previous week</button>
        <button type="button" disabled={week===3} className={button()} onClick={() => setWeek(week+1)}>Next week</button>
      </div>
      <label className="block font-semibold">Find a crop or pack
        <input type="search" className={input} value={filter} onChange={e => { setFilter(e.target.value); setVisible(12); }} />
      </label>
      <p>Totals include booked regular orders or the expected weekly amount, whichever is higher, plus booked events once.
        Use the unbooked amount to discuss likely needs with the chef.</p>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold underline">How confidence is estimated</summary>
        <p>Eight recent weeks include quiet weeks. One exceptional week is capped. Recent repeat orders and a comparable season last year can support a projection.
          Unconfirmed history alone cannot create an order.</p>
        <p className="mt-2">Four earlier weeks test predictions against regular requests using only information from preceding weeks.
          Higher confidence requires orders in at least six recent weeks and at most 25% error. Moderate confidence allows up to 50%.
          Both require at least three checks. Error is total absolute misses divided by regular demand.</p>
      </details>
      {!kitchen.available ? <p role="alert">Cannot identify this kitchen. Verify the restaurant record.</p> :
        kitchen.skipped > 0 ? <p role="alert">{kitchen.skipped} lines have missing or uncertain details. Only verified bookings are shown. Review orders before planning.</p> :
        !rows.length && <p>No matching recent orders or upcoming bookings.</p>}
    </section>
    {rows.slice(0,visible).map((row,i) => {
      const w = row.weeks[week], unit = row.unit.toUpperCase();
      return <article key={index+"-"+week+"-"+row.name+row.variant+unit+i} className={card}>
        <h3 className="text-base font-semibold">{row.name}{row.variant && " · " + row.variant}</h3>
        <p className="text-xl font-semibold text-farm-green-dark">{kitchen.name} · {quantity(w.total)} {unit}</p>
        <p><b>{quantity(w.ordered)} booked</b> ({quantity(w.events)} events) · <b>{quantity(w.extra)} unbooked estimate</b></p>
        <p className="font-semibold">{w.confidence} · {row.active} of 8 weeks with regular requests</p>
        {!w.baseline && <p>Insufficient reliable history for a projection. Confirm any additional needs with this kitchen.</p>}
        {w.days.map(([day,amount]) => <p key={day} className="border-t pt-2">Booked {day} · {quantity(amount)} {unit}</p>)}
        <details>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold underline">Recent demand and accuracy</summary>
          <p>{row.past.map(quantity).join(" · ")} {unit}, oldest to newest. {quantity(row.short)} {unit} marked short in those requests.</p>
          <p>{row.tested} recent checks · Error {pct(row.error)} · Regular forecast {w.baseline ? quantity(w.baseline)+" "+unit : "unavailable"}</p>
        </details>
      </article>;
    })}
    {rows.length > visible && <button type="button" className={button()} onClick={() => setVisible(visible+12)}>Show more crops</button>}
  </>;
}

export default function ForecastReview({ data, sample = false }: {data: Review; sample?: boolean}) {
  const [field, setField] = useState(true);
  const Heading = sample ? "h2" : "h1";
  return <section className="min-w-0 space-y-4 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="space-y-2 rounded-2xl bg-farm-green-dark p-5 text-white">
      <Heading className="text-2xl font-semibold">Forecast review</Heading>
      <p>{data.today} · Pacific time · {sample ? "Fictional examples" : "Read only"}</p>
      <p>Estimates update with measured harvests and kitchen requests. Changes here leave orders, crop settings and schedules untouched.</p>
    </header>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={button(field)} aria-pressed={field} onClick={() => setField(true)}>Field yields</button>
      <button type="button" className={button(!field)} aria-pressed={!field} onClick={() => setField(false)}>Kitchen demand</button>
    </div>
    {field ? data.field ? <CropReview field={data.field} /> : <p role="alert">Incomplete field records. Refresh to check yields.</p> :
      data.demand ? <KitchenReview today={data.today} data={data.demand} /> : <p role="alert">Incomplete kitchen records. Refresh before planning.</p>}
    {!sample && <div className="flex flex-wrap gap-3 font-semibold underline">
      <Link prefetch={false} className="py-3" href={field ? "/admin/growing?section=counts" : "/admin/orders"}>{field ? "Verify field counts" : "Review orders"}</Link>
      <Link prefetch={false} className="py-3" href="/admin/growing?section=planning">Open planning</Link>
    </div>}
  </section>;
}
