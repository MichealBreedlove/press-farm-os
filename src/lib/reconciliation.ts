import { afterChange, cropUnits, type Balance, type Crop, type Movement, type ProduceData } from "./produce";
import { todayPacific } from "./utils";
import { measuredRates } from "./planning/field-history";
import type { Field, Picked } from "./planning/supply";
import { plantingWhere, parseRows } from "./planting-calendar/compute";
import { plantingRowFeet } from "./planting-calendar/supply";
import { DEFAULT_FIELD_LAYOUT, type FieldLayout } from "./planting-calendar/layout";
import { isMeasuredHarvest, validAmount } from "./yield-capture/measurement";

export type Cut = Picked & {
  id:string; harvested_on:string; updated_at?:string; order_item_id?:string|null;
  order_items?:{picked_at?:string|null;orders?:{restaurants?:{name:string}|null}|null}|null;
};
export type PendingPick = {
  id:string; date:string; estimate:number; kitchen:string; checkedAt:string|null; version:string|null;
};
export type FieldRow = Field & { location:string | null };
export type HarvestSummary = {
  plantingId:string; pending:PendingPick[]; rowLength:number|null;
  item:string | null; name:string; site:string; where:string; variety:string; size:string;
  unit:string; date:string; measured:number; estimates:number; quantity:number;
  feet:number | null; finished:boolean; rate:number | null; observations:number;
};
export type ReconciliationData = { produce:ProduceData; harvests:HarvestSummary[] };

/** Use every pick from each planting, including its earlier cuts. Never
 * treat a picked order quantity as a measured harvest, even on a closed day. */
export function harvestSummary(today:string, fields:FieldRow[], records:Cut[], layout?:FieldLayout): HarvestSummary[] {
  const grouped = new Map<string,Cut[]>();
  const seen = new Set<string>();
  for (const row of records) {
    if (row.harvested_on > today) continue;
    if (seen.has(row.id) || !row.unit?.trim() || !Number.isFinite(row.quantity) || row.quantity <= 0)
      throw new Error("Check harvest records");
    seen.add(row.id);
    const cuts = grouped.get(row.planting_id) ?? [];
    cuts.push(row);
    grouped.set(row.planting_id,cuts);
  }
  const learned = measuredRates(today,fields,grouped);
  const result:HarvestSummary[] = [];
  for (const p of fields) {
    const rows = grouped.get(p.id);
    if (!rows) continue;
    // A saved row length gives context, never evidence that a whole row was planted.
    const area = layout && layout!==DEFAULT_FIELD_LAYOUT && p.location_place==="farm" && p.location_quadrant
      ? layout.quadrants[p.location_quadrant] : undefined;
    const lanes = parseRows(p.location_rows);
    const rowLength = area && lanes.length && lanes.every(n=>n<=area.rows) ? area.rowFeet : null;
    const unitGroups = new Map<string,HarvestSummary>();
    for (const cut of rows) {
      const unit = cut.unit.trim().toLowerCase();
      const rate = learned(p,unit);
      const card:HarvestSummary = unitGroups.get(unit) ?? {
        plantingId:p.id, pending:[], rowLength,
        item:p.item_id, name:p.crop_name, site:p.location_place ?? "", where:plantingWhere({...p,location_place:p.location_place??null}) || "Location unknown",
        variety:p.variety?.trim() || "", size:p.harvest_size ?? "full", unit,
        date:cut.harvested_on, measured:0, estimates:0, quantity:0,
        feet:plantingRowFeet(p,{quadrants:{}}), finished:p.status==="terminated",
        rate:rate?.perFoot ?? null, observations:rate?.plantings ?? 0,
      };
      if (cut.harvested_on > card.date) card.date = cut.harvested_on;
      if (isMeasuredHarvest(cut)) {
        card.measured++;
        card.quantity += cut.quantity;
      } else {
        card.estimates++;
        card.pending.push({
          id:cut.id, date:cut.harvested_on, estimate:cut.quantity,
          checkedAt:cut.order_items?.picked_at ?? null,
          kitchen:cut.order_items?.orders?.restaurants?.name?.trim() || "",
          version:cut.source==="pick" && cut.order_item_id && cut.updated_at ? cut.updated_at : null,
        });
      }
      unitGroups.set(unit,card);
    }
    for (const card of unitGroups.values()) {
      card.pending.sort((a,b)=>b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
      result.push(card);
    }
  }
  return result.sort((a,b)=>b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

type StockRow = {
  pending:number;
  key:string; crop:Crop; unit:string; balance?:Balance; changes:Movement[];
  picked:number | null; delivered:number | null; stored:number; used:number; waste:number;
  status:"check" | "count" | "ok" | "inactive";
};

const key = (item:string,unit:string) => item + "/" + unit;
const total = (changes:Movement[], action:Movement["action"]) =>
  changes.reduce((sum,m)=>sum+(m.action===action ? Math.round(m.quantity*1000) : 0),0)/1000;

/** Only saved movements can explain a balance. Changes in the kitchen and
 * in the field are separate comparisons because a harvest can bypass storage. */
function audit(row:StockRow, since:string): StockRow["status"] {
  const {balance,changes,crop,unit} = row;
  if (!balance) {
    if (changes.length) return "check";
    return crop.is_archived || !cropUnits(crop).includes(unit) ? "inactive" : "count";
  }
  if (!changes.length) return todayPacific(new Date(balance.updated_at)) >= since ? "check" : "ok";
  let prior:Movement | undefined;
  for (const m of changes) {
    if ((m.revision===1 && (m.action!=="count" || m.before_qty!==null)) ||
      (m.revision>1 && m.before_qty===null) ||
      (prior && (m.revision!==prior.revision+1 || m.before_qty!==prior.after_qty)) ||
      afterChange(m.before_qty,m.action,m.quantity)!==m.after_qty) return "check";
    prior=m;
  }
  return prior?.revision===balance.revision && prior.after_qty===balance.amount ? "ok" : "check";
}

export function reconcile(data:ProduceData, harvests:HarvestSummary[]=[]): StockRow[] {
  const catalog=new Map(data.crops.map(c=>[c.id,c]));
  const rows=new Map<string,StockRow>();
  function get(item:string,unit:string,label?:string): StockRow {
    const k=key(item,unit);
    const current=rows.get(k);
    if (current) return current;
    const crop=catalog.get(item) ?? {
      id:item,name:label || "Unlinked crop",unit_type:null,yield_unit:null,is_archived:true,
    };
    const row:StockRow={key:k,crop,unit,pending:0,changes:[],picked:data.harvested ? 0 : null,
      delivered:data.delivered ? 0 : null,stored:0,used:0,waste:0,status:"check"};
    rows.set(k,row);
    return row;
  }
  for (const b of data.balances) get(b.item_id,b.unit,b.item_name).balance=b;
  for (const m of data.movements) get(m.item_id,m.unit).changes.push(m);
  for (const h of data.harvested ?? []) get(h.item_id,h.unit).picked=h.quantity;
  for (const d of data.delivered ?? []) get(d.item_id,d.unit).delivered=d.quantity;
  // Recent order estimates identify what to check, never how much is stored.
  for (const h of harvests) {
    const crop=h.item && catalog.get(h.item);
    if (!crop || crop.is_archived || !cropUnits(crop).includes(h.unit)) continue;
    const pending=h.pending.filter(p=>p.date>=data.since && p.date<=data.today).length;
    if (pending) get(crop.id,h.unit).pending+=pending;
  }
  for (const row of rows.values()) {
    row.changes.sort((a,b)=>a.revision-b.revision);
    row.stored=total(row.changes,"harvest");
    row.used=total(row.changes,"use");
    row.waste=total(row.changes,"waste");
    row.status=audit(row,data.since);
  }
  const rank={check:0,count:1,ok:2,inactive:3};
  return Array.from(rows.values()).sort((a,b)=>rank[a.status]-rank[b.status] ||
    a.crop.name.localeCompare(b.crop.name) || a.unit.localeCompare(b.unit));
}

/** Apply one sample measurement. Reference numbers may change, physical stock never does. */
export function practiceMeasurement(data:ReconciliationData, id:string, amount:number):ReconciliationData {
  const group=data.harvests.find(h=>h.pending.some(p=>p.id===id));
  const pick=group?.pending.find(p=>p.id===id);
  if (!group || !pick?.version || !validAmount(amount)) return data;
  const harvests=data.harvests.map(h=>h!==group ? h : {
    ...h, measured:h.measured+1, estimates:h.estimates-1, quantity:h.quantity+amount,
    pending:h.pending.filter(p=>p.id!==id),
  });
  const {produce}=data;
  if (!group.item || !produce.harvested || pick.date<produce.since || pick.date>produce.today)
    return {harvests,produce};
  const existing=produce.harvested.find(h=>h.item_id===group.item && h.unit===group.unit);
  const harvested=existing
    ? produce.harvested.map(h=>h===existing ? {...h,quantity:h.quantity+amount} : h)
    : [...produce.harvested,{item_id:group.item,unit:group.unit,quantity:amount}];
  return {harvests,produce:{...produce,harvested}};
}
