import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { addDays } from "@/lib/forecasting/dates";
import { formatDateShort } from "@/lib/utils";
import type { CrewData } from "@/lib/operations/crew";
import { cropName, mapSections, type MapSpot } from "@/lib/operations/field-map";
import { fieldLabel, type Pick, type Places, type Site } from "@/lib/operations/places";

const link = "inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline";
const day = (date:string) => formatDateShort(date) + ", " + date.slice(0,4);
const stage = (status:string) => status.replace(/[-_]/g," ");
function PickList({ picks }: { picks: Pick[] }) {
  return <ol className="space-y-1 text-stone-700">
    {picks.map((p,i) => <li key={i} className="flex flex-wrap justify-between gap-x-2">
      <time dateTime={p.day}>{day(p.day)}</time><b>{p.quantity} {p.unit}</b>
    </li>)}
  </ol>;
}

function Detail({ spot:s, today, crew, data, close }: {
  spot:MapSpot; today:string; crew:CrewData | null; data:Places; close:()=>void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  const names = new Map(crew?.people.map(p => [p.id,p.name]));
  return <dialog ref={ref} onCancel={close} aria-labelledby="map-spot-title"
    className="m-auto max-h-[85dvh] w-[94%] max-w-lg overflow-y-auto rounded-2xl bg-white text-sm text-stone-900 shadow-xl backdrop:bg-black/40 [overflow-wrap:anywhere]">
    <header className="sticky top-0 flex items-center justify-between gap-2 border-b bg-white p-4">
      <div><p className="text-stone-600">{s.section}</p>
        <h3 id="map-spot-title" className="text-xl font-bold">{s.label}{s.feet && " · "+s.feet+" ft"}</h3>
      </div>
      <button type="button" className="flex min-h-11 items-center gap-1 rounded-xl bg-stone-100 px-3 font-semibold" onClick={close}>
        <X size={16} aria-hidden/>Close</button>
    </header>
    <div className="space-y-4 p-4">
      <section className="space-y-2">
        <h4 className="font-bold text-farm-green-dark">Open tasks through {formatDateShort(addDays(today,7))}</h4>
        {!crew ? <p role="alert">Crew records unavailable</p> : !s.tasks.length && <p>No open tasks matched to this spot. Check Crew for general jobs.</p>}
        {s.tasks.map(t => <div key={t.id} className="rounded-xl bg-farm-cream p-3">
          <b>{t.title}</b>
          <p>{t.due < today && <strong className="text-amber-900">Overdue · </strong>}{day(t.due)} · {t.assignees.map(id=>names.get(id)).filter(Boolean).join(", ") || "Check assignment"}</p>
        </div>)}
      </section>
      {s.box && <section className="space-y-2 border-t pt-3">
        <h4 className="font-bold">{[s.box.location,s.box.size].filter(Boolean).join(" · ")}</h4>
        {!s.crops.length && <p>No active crops recorded</p>}
        {s.crops.map((c,i)=><div key={i}><b>{c.name}</b>{c.planted_date && <p>Planted {day(c.planted_date)}</p>}{c.end_date && <p>Through {day(c.end_date)}</p>}</div>)}
        <Link href={"/admin/planter-boxes/"+s.box.id} prefetch={false} className={link}>View box history</Link>
      </section>}
      {!!s.trays.length && <section className="space-y-3 border-t pt-3">
        <h4 className="font-bold">Active trays · {s.trays.length}</h4>
        {s.trays.map((t,i)=><div key={t.id ?? i} className="rounded-xl bg-stone-50 p-3">
          <b>{[t.tray_label,t.crop,stage(t.status)].filter(Boolean).join(" · ")}</b>
          {t.sow_date && <p>Sown {day(t.sow_date)}</p>}
          {t.harvest && <p>Estimated harvest {day(t.harvest)}</p>}
          {t.picks == null ? <p>Tray history unavailable</p> : t.picks.length ?
            <><p className="my-1 font-semibold">Harvests in the last 365 days</p><PickList picks={t.picks}/></> : <p>No harvest amount recorded in the last 365 days.</p>}
          {t.id && <Link prefetch={false} className={link} href={"/admin/microgreens/trays/"+t.id}>Open tray</Link>}
        </div>)}
      </section>}
      {(!!s.fields.length || !!s.history.length || (!s.box && !s.trays.length)) && <section className="space-y-3 border-t pt-3">
        <h4 className="font-bold text-farm-green-dark">Current and planned crops</h4>
        {!s.fields.length && <p>No current planting recorded. Confirm in person before using this space.</p>}
        {s.fields.map(f => <div key={f.id} className="rounded-xl bg-stone-50 p-3">
          <strong>{cropName(f)} · {stage(f.status)}</strong><p>{fieldLabel(f)}</p>
          {f.sow_date && <p>Sow {day(f.sow_date)}</p>}
          {f.transplant_date && <p>Transplant {day(f.transplant_date)}</p>}
          {f.harvest_start && f.harvest_end && f.harvest_end >= f.harvest_start ?
            <p>Estimated harvest {day(f.harvest_start)} – {day(f.harvest_end)}</p> : <p>Check harvest dates</p>}
          {f.termination_date && <p>Pull {day(f.termination_date)}</p>}
        </div>)}
        <h4 className="font-bold text-farm-green-dark">Measured harvests · Last 365 days</h4>
        {!data.history ? <p role="alert">Harvest history unavailable</p> : !s.history.length && <p>No measured harvests recorded here.</p>}
        {!!s.history.length && <p>Amounts cover the whole planting. A crop spanning several rows shows the same harvest on each row.</p>}
        {s.history.map(h => <div key={h.field.id} className="rounded-xl bg-stone-50 p-3">
          <b>{cropName(h.field)} · {fieldLabel(h.field)}</b>
          <PickList picks={h.picks}/>
        </div>)}
        <Link prefetch={false} className={link} href="/admin/crop-plan">Review planting calendar</Link>
      </section>}
    </div>
  </dialog>;
}

function Tile({ spot:s, today, open }: { spot:MapSpot; today:string; open:()=>void }) {
  const check = s.fields.some(f=>!f.harvest_start || !f.harvest_end || f.harvest_end < f.harvest_start || f.harvest_end < today);
  const soon = s.fields.some(f=>f.status !== "planned" && f.harvest_start && f.harvest_start <= addDays(today,6) && f.harvest_end && f.harvest_end >= today);
  const labels = [...new Set([...s.fields.map(cropName), ...s.crops.map(c=>c.name), ...s.trays.map(t=>t.crop).filter(Boolean)])];
  const statuses = [...new Set(s.trays.map(t=>stage(t.status)))];
  const warning = check || s.tasks.some(t=>t.due < today);
  const description = check ? "Check dates" : soon ? "Check this week" : s.fields.length ? [...new Set(s.fields.map(f=>stage(f.status)))].join(", ") : "";
  const color = warning ? "border-amber-300 bg-amber-50 text-amber-950" : soon ? "border-emerald-300 bg-emerald-100 text-emerald-950" :
    labels.length || s.trays.length ? "border-stone-200 bg-farm-cream text-farm-green-dark" : "border-dashed border-stone-300 text-stone-700";
  return <button type="button" onClick={open} aria-haspopup="dialog"
    className={"flex min-h-12 w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-left hover:border-farm-green "+color}>
    <strong>{s.label}{statuses.length === 1 ? " · "+statuses[0] : ""}</strong>
    <span className="min-w-0 flex-1 basis-24">
      {labels.length ? labels.slice(0,2).join(", ")+(labels.length > 2 ? " +"+(labels.length-2) : "") :
        s.trays.length ? "" : s.history.length ? "Harvest history" : "No crop listed"}
    </span>
    {description && <span className="text-xs capitalize">{description}</span>}
    {!!s.trays.length && <span>{s.trays.length} {s.trays.length===1 ? "tray" : "trays"}</span>}
    {!!s.tasks.length && <strong className="rounded-lg bg-white px-2 py-1 text-xs">{s.tasks.some(t=>t.due<today) ? "Overdue · " : ""}{s.tasks.length} {s.tasks.length===1 ? "job" : "jobs"}</strong>}
  </button>;
}

export default function FieldMap({ data, crew, site, today, search }: {
  data:Places; crew:CrewData | null; site:Site; today:string; search:string;
}) {
  const [spot,setSpot] = useState<MapSpot | null>(null);
  const sections = useMemo(()=>mapSections(data,crew,site,search),[data,crew,site,search]);
  const field = site === "all" || site === "farm";
  return <section className="space-y-3" aria-label="Growing map">
    <p className="text-stone-700">Select a spot for crops, dates, harvests and open jobs. {field && "Yountville rows are grouped by quadrant."}</p>
    {field && !data.layout && <p className="rounded-xl bg-amber-50 p-3 text-amber-950">Only recorded spots are shown. <Link href="/admin/crop-plan" className="font-semibold underline">Check the field layout</Link> to include empty rows.</p>}
    {!crew && <p role="alert">Open tasks unavailable</p>}
    {!sections.length && <p role="status">No growing records match. Try another location or search.</p>}
    <div className="grid items-start gap-3 md:grid-cols-2">
      {sections.map(group=><section key={group.name} className="min-w-0 space-y-1.5 rounded-2xl border border-stone-200 bg-white p-3">
        <h3 className="pb-1 text-base font-bold">{group.name}</h3>
        {group.items.map(s=><Tile key={s.id} spot={s} today={today} open={()=>setSpot(s)}/>)}
      </section>)}
    </div>
    {spot && <Detail data={data} crew={crew} spot={spot} today={today} close={()=>setSpot(null)}/>}
  </section>;
}
