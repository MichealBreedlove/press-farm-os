import { addDaysISO } from "@/lib/utils";
import { LOGGED_REASON, type SeedNeedReason, type SeedOrderLine, type SowingDetail } from "./seed-order";
import { csvCell } from "./view";

export type PrepRow = { line:SeedOrderLine; sow:SowingDetail };
export type Period = "next" | "overdue" | "all";

export const instructions:Record<SeedNeedReason,string> = {
  "no seeds per cell on the crop":"Add seeds per cell",
  "no seeds per foot on the crop":"Add seeds per row foot",
  "no catalog item":"Link a catalog crop",
  "no plant count on the planting":"Check the planned starts or tray size",
  "no feet of row on the planting":"Check the planted row length",
  [LOGGED_REASON]:"Seed use logged. Verify what remains to sow.",
};

export function sowTarget(sow:SowingDetail):string {
  if (sow.starts!==null) return sow.starts.toLocaleString("en-US")+(sow.starts===1?" start":" starts")+
    (sow.transplantFeet ? " · "+sow.transplantFeet.toLocaleString("en-US")+" row ft at transplant" : "");
  if (sow.feet!==null) {
    const text=sow.feet.toLocaleString("en-US",{maximumFractionDigits:3})+" row ft";
    return sow.target && !/row (foot|feet)$/.test(sow.target) ? text+" · "+sow.target : text;
  }
  return sow.target || "Check quantity";
}

export function preparationRows(lines:SeedOrderLine[], today:string, period:Period, query=""):PrepRow[] {
  const end=addDaysISO(today,29);
  const needle=query.trim().toLowerCase();
  const result:PrepRow[]=[];
  for (const line of lines) {
    for (const sow of line.sowings ?? []) {
      if (period==="next" && (sow.date<today || sow.date>end)) continue;
      if (period==="overdue" && sow.date>=today) continue;
      if (needle && ![line.crop,line.variety,sow.name,sow.where,sow.date,line.assigned?.label,
        ...(line.lotChecks??[]).map(c=>c.label)].join(" ").toLowerCase().includes(needle)) continue;
      result.push({line,sow});
    }
  }
  return result.sort((a,b)=>a.sow.date.localeCompare(b.sow.date) || a.sow.name.localeCompare(b.sow.name) ||
    (a.line.variety??"").localeCompare(b.line.variety??"") ||
    (a.sow.where??"").localeCompare(b.sow.where??"","en",{numeric:true}) || a.sow.id.localeCompare(b.sow.id));
}

export function preparationTotals(rows:PrepRow[]) {
  let starts=0, feet=0, logged=0, missing=0;
  for (const {sow} of rows) {
    if (sow.reason===LOGGED_REASON) { logged++; continue; }
    if (sow.starts!==null) starts+=sow.starts;
    else if (sow.feet!==null) feet+=sow.feet;
    else missing++;
  }
  return {starts,feet,logged,missing};
}

/** One row per dated planting, distinct from the season-wide order export. */
export function preparationCsv(rows:PrepRow[]):string {
  const cells:(string|number)[][]=[
    ["Sow date","Crop","Variety","Catalog crop","Method","Destination","Plant out",
      "Target","Starts","Direct row ft","Planned seeds","Review","Selected lot","Possible lots","Transplant row ft"],
  ];
  for (const {line,sow} of rows) {
    const logged=sow.reason===LOGGED_REASON;
    cells.push([sow.date,sow.name,line.variety??"",line.crop,sow.transplant?"Tray start":"Direct sow",
      sow.where??"",sow.transplant??"",sow.target??"",logged?"":sow.starts??"",logged?"":sow.feet??"",
      sow.seeds??"",[sow.reason && instructions[sow.reason],line.assigned?.review].filter(Boolean).join(" / "),
      line.assigned?.label??"",line.lotChecks?.map(l=>l.reason+" - "+l.label).join(" / ")??"",sow.transplantFeet??""]);
  }
  return cells.map(r=>r.map(v=>csvCell(typeof v==="string"?v.trimStart():v)).join(",")).join("\r\n");
}
