import Link from "next/link";
import { useState } from "react";
import { formatDateShort } from "@/lib/utils";
import { byPlace, fieldLabel, type Places, type Site } from "@/lib/operations/places";
import type { CrewData } from "@/lib/operations/crew";
import FieldMap from "./FieldMap";

const link = "inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline";
const card = "rounded-2xl border border-stone-200 bg-white p-4";
export default function PlacesPanel({ data, site, today, crew }: { data: Places; site: Site; today: string; crew: CrewData | null }) {
  const [search, setSearch] = useState("");
  const [map, setMap] = useState(true);
  const { fields, boxes, trays, missing, past, inWindow } = byPlace(data,site,today);
  const match = (...parts: (string | null)[]) => parts.join(" ").toLowerCase().includes(search.trim().toLowerCase());
  const plantings = fields.filter(f => match(f.crop_name, f.variety, fieldLabel(f), f.location));
  const crops = new Map<string,string[]>();
  for (const c of data.boxCrops) crops.set(c.box_id,[...(crops.get(c.box_id) ?? []), c.name]);
  const beds = boxes.filter(b => match(b.name,b.location,...(crops.get(b.id) ?? [])));
  const groups = new Map<string,number>();
  for (const t of trays) {
    const label = (t.location || "Shelf not set") + " · " + t.status.replaceAll("_"," ").replaceAll("-"," ");
    if (match(label)) groups.set(label,(groups.get(label) ?? 0) + 1);
  }

  return <section className="space-y-4" aria-label="Growing areas">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">Growing areas</h2>
      <div className="rounded-xl border border-stone-200 bg-white p-1">
        {["Map","List"].map((name,i) => <button type="button" key={name} aria-pressed={map === (i === 0)}
          className={"min-h-11 rounded-lg px-5 font-semibold " + (map === (i === 0) ? "bg-farm-green-dark text-white" : "text-farm-green-dark")}
          onClick={() => setMap(i === 0)}>{name}</button>)}
      </div>
    </div>
    <label className="block font-semibold">Find a crop, box, shelf or row
      <input className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base font-normal"
        type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search this location" />
    </label>
    {map ? <FieldMap key={site} data={data} crew={crew} site={site} today={today} search={search}/> : <>
    {!plantings.length && !beds.length && !groups.size && <p role="status">No growing records match. Try another location or search.</p>}
    {!!plantings.length && <article className={card}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="text-xl font-semibold">Plantings · {plantings.length}</h2>
        <Link href="/admin/crop-plan" prefetch={false} className={link}>Open crop plan</Link>
      </div>
      <p className="pb-3 text-stone-600">Harvest dates are estimates. Check crops in person before promising a quantity.</p>
      {plantings.map(f => <div key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-stone-200 py-3">
        <div><strong className="text-base">{[f.crop_name,f.variety].filter(Boolean).join(" · ")}</strong>
          <p>{fieldLabel(f)} · <span className="capitalize">{f.status}</span></p></div>
        <div>
          {missing.includes(f) ? <strong className="text-amber-900">Check harvest dates</strong>
            : <><p>{formatDateShort(f.harvest_start!)} – {formatDateShort(f.harvest_end!)}</p>
              {past.includes(f) && <strong className="text-amber-900">Harvest window passed</strong>}
              {inWindow.includes(f) && <strong className="text-farm-green-dark">Check within 7 days</strong>}</>}
        </div>
      </div>)}
    </article>}
    {!!beds.length && <article className={card}>
      <h2 className="mb-3 text-xl font-semibold">Planter boxes · {beds.length}</h2>
      <div className="grid gap-x-5 sm:grid-cols-2">
        {beds.map(b => <Link key={b.id} href={"/admin/planter-boxes/" + b.id} prefetch={false}
          className="border-t border-stone-200 py-3">
          <strong className="text-base text-farm-green-dark underline">{b.name}</strong>
          <p className="text-stone-600">{b.location || "Location missing"}</p>
          <p>{crops.get(b.id)?.join(", ") || "No active crops recorded"}</p>
        </Link>)}
      </div>
    </article>}
    {!!groups.size && <article className={card}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="text-xl font-semibold">Microgreen trays · {[...groups.values()].reduce((a,b) => a + b,0)}</h2>
        <Link href="/admin/microgreens/trays" prefetch={false} className={link}>Open trays</Link>
      </div>
      {[...groups].map(([label,count]) => <p key={label} className="flex justify-between gap-2 border-t py-3">
        <span>{label}</span><strong>{count}</strong>
      </p>)}
    </article>}
    </>}
  </section>;
}
