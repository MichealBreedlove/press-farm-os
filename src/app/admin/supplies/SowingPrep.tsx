"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { addDaysISO } from "@/lib/utils";
import { LOGGED_REASON, type SeedOrderLine, type SowingDetail } from "@/lib/planting-calendar/seed-order";
import { instructions, preparationCsv, preparationRows, preparationTotals, sowTarget,
  type Period, type PrepRow } from "@/lib/planting-calendar/sowing-prep";

const link="inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline underline-offset-2";
const dateFormat=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const date=(iso:string)=>dateFormat.format(new Date(iso+"T12:00:00Z"));
const number=(n:number)=>n.toLocaleString("en-US",{maximumFractionDigits:3});

function actionLink(item:string|null,s:SowingDetail) {
  if (item && s.reason==="no seeds per cell on the crop") return "/admin/items/"+item+"#it-seed-cell";
  if (item && s.reason==="no seeds per foot on the crop") return "/admin/items/"+item+"#it-seed-ft";
  return "/admin/crop-plan";
}

function Totals({rows}:{rows:PrepRow[]}) {
  const {starts,feet,logged,missing}=preparationTotals(rows);
  return <p className="text-sm tabular-nums">{[
    rows.length+(rows.length===1?" sowing":" sowings"),
    starts>0 && number(starts)+(starts===1?" start":" starts"),
    feet>0 && number(feet)+" direct row ft",
    missing>0 && missing+" other targets",
    logged>0 && logged+" already logged",
  ].filter(Boolean).join(" · ")}</p>;
}

export function SowingBreakdown({rows}:{rows?:SowingDetail[]}) {
  if (!rows?.length) return null;
  return <details className="mt-1 text-sm text-stone-700">
    <summary className="cursor-pointer py-3 font-medium text-farm-green-dark">
      {rows.length===1 ? (rows[0].reason===LOGGED_REASON?"Seed use logged":sowTarget(rows[0]))+" · View planting" : "View all "+rows.length+" sowings"}
    </summary>
    <ul className="space-y-1 border-l-2 border-stone-200 pl-3">
      {rows.map(s=><li key={s.id}>
        <strong>{date(s.date)}</strong> · {s.name} · {sowTarget(s)}
        <span className="block">{s.where || "No location"}{s.transplant && " · Plant out "+date(s.transplant)}</span>
        {s.reason && <span className="block text-amber-900">{instructions[s.reason]}</span>}
      </li>)}
    </ul>
  </details>;
}

export default function SowingPrep({plan,today,rangeEnd,practice}:{
  plan:SeedOrderLine[];today:string;rangeEnd:string;practice:boolean;
}) {
  const [period,setPeriod]=useState<Period>("next");
  const [query,setQuery]=useState("");
  const rows=useMemo(()=>preparationRows(plan,today,period,query),[plan,today,period,query]);
  const days=new Map<string,PrepRow[]>();
  for (const row of rows) {
    const group=days.get(row.sow.date)??[];
    group.push(row);
    days.set(row.sow.date,group);
  }
  const periods:[Period,string][]=[["next","Next 30 days"],["overdue","Overdue"],["all","All dates"]];
  const from=addDaysISO(today,period==="next"?0:-14);
  const to=period==="next"?addDaysISO(today,29):period==="overdue"?addDaysISO(today,-1):rangeEnd;

  function download() {
    const url=URL.createObjectURL(new Blob(["\uFEFF",preparationCsv(rows)],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");
    a.href=url;
    a.download="sowings-"+from+"-"+to+".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return <section aria-label="Sowing schedule" className="space-y-4">
    <div className="rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="text-xl font-semibold">Sowings by date</h2>
      <p className="mt-1 text-sm text-stone-700">Use planting targets to prepare trays and rows. Check the season’s order list before buying seed.</p>
      <div className="my-3 flex flex-wrap gap-1 print:hidden" role="group" aria-label="Sowing dates">
        {periods.map(([key,label])=><button key={key} type="button" aria-pressed={period===key} onClick={()=>setPeriod(key)}
          className={"min-h-11 rounded-lg px-3 text-sm font-semibold "+(period===key?"bg-farm-green-dark text-white":"bg-stone-100")}>
          {label}
        </button>)}
      </div>
      <label className="block text-sm font-semibold print:hidden">Find a crop, variety or row
        <input type="search" value={query} placeholder="Search sowings" onChange={e=>setQuery(e.target.value)}
          className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-base font-normal" />
      </label>
      <div className="mt-4 space-y-1 rounded-xl bg-farm-cream p-3 text-farm-green-dark" aria-live="polite">
        <p className="font-semibold">{date(from)} – {date(to)}</p>
        <Totals rows={rows}/>
        {rows.some(r=>r.sow.reason===LOGGED_REASON) && <p className="text-xs">Logged rows are excluded from target totals.</p>}
      </div>
      {!!rows.length && <div className="mt-2 flex flex-wrap gap-x-5 text-sm print:hidden">
        <button className={link} type="button" onClick={()=>window.print()}><Printer aria-hidden size={16} className="mr-2"/>Print sowings</button>
        <button className={link} type="button" onClick={download}><Download aria-hidden size={16} className="mr-2"/>Sowings CSV</button>
      </div>}
    </div>
    {!rows.length && <p role="status">{query.trim()?"No matching sowings in this period.":period==="overdue"?
      "No planned sowings in the past 14 days.":"No planned sowings in this period."}</p>}
    {Array.from(days,([when,group])=><section key={when} aria-label={date(when)}
      className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <header className="bg-farm-green-dark px-4 py-3 text-white print:bg-white print:text-black">
        <h3 className="text-lg font-semibold">{date(when)}{when<today?" · Overdue":when===today?" · Today":""}</h3>
        <Totals rows={group}/>
      </header>
      <ul className="divide-y divide-stone-200">
        {group.map(({line,sow})=><li key={sow.id} className="break-inside-avoid space-y-1 p-4 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-base font-semibold">{[sow.name,line.variety].filter(Boolean).join(" · ")}</h4>
            <span className="rounded-lg bg-farm-cream px-2 py-1 font-semibold text-farm-green-dark">{sowTarget(sow)}</span>
          </div>
          {line.crop!==sow.name && <p className="text-stone-600">Catalog · {line.crop}</p>}
          <p>{sow.transplant?"Tray start · Plant out "+date(sow.transplant):"Direct sow"} · {sow.where || "Check location"}</p>
          {sow.seeds!==null && <p>Planned seed · {number(sow.seeds)} seeds</p>}
          {sow.reason && <div className="text-amber-900">
            {practice ? <p>{instructions[sow.reason]}</p> :
              <Link prefetch={false} href={actionLink(line.itemId,sow)} className={link}>{instructions[sow.reason]}</Link>}
          </div>}
          {line.assigned && <p>Selected · {line.assigned.label} {line.assigned.review}</p>}
          {line.lotChecks?.map(l=><div key={l.id} className="mt-2 rounded-lg bg-amber-50 p-3 text-amber-950">
            <strong>{l.reason}</strong>
            {practice?<p>{l.label}</p>:<Link className={link} prefetch={false} href={"/admin/seeds/"+l.id}>{l.label}</Link>}
          </div>)}
        </li>)}
      </ul>
    </section>)}
  </section>;
}
