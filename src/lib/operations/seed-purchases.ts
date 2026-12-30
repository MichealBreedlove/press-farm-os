import { isIsoDate } from "@/lib/planting-calendar/compute";
import type { SeedOrderLine } from "@/lib/planting-calendar/seed-order";
import { csvCell } from "@/lib/planting-calendar/view";
import { seedLabelKey } from "@/lib/seed-lots";
import { addDaysISO } from "@/lib/utils";

export type PacketTerms = {vendor:string; seeds:number; days:number; cents:number|null};
export type VendorBook = Record<string,PacketTerms|null>;
export const packetKey=(itemId:string,variety:string|null)=>JSON.stringify([itemId,seedLabelKey(variety)]);

export function packetTerms(raw:unknown):PacketTerms|null {
  const t=raw as PacketTerms;
  if (!t || typeof t.vendor!=="string" || t.vendor.length>100 || /[\u0000-\u001f\u007f]/.test(t.vendor) ||
      !Number.isSafeInteger(t.seeds) || t.seeds<1 || t.seeds>100_000_000 ||
      !Number.isInteger(t.days) || t.days<0 || t.days>365 ||
      (t.cents!==null && (!Number.isSafeInteger(t.cents) || t.cents<0 || t.cents>100_000_000))) return null;
  return {vendor:t.vendor.trim(),seeds:t.seeds,days:t.days,cents:t.cents};
}

type Need = {date:string; packets:number; by:string; remainder:number};
export type BuyLine = {
  line:SeedOrderLine; key:string; itemId:string; variety:string|null; label:string; short:number;
  terms:PacketTerms|null; first:string; schedule:Need[]; packets:number; cost:number|null;
};

/** Work forward in date order against the stock remaining after earlier
 * reservations. Buy only the additional whole packets needed at each date.
 * Uncertain usage, unit conversions or deliveries stay in the review list. */
export function purchaseSchedule(lines:SeedOrderLine[], settings:VendorBook) {
  const orders:BuyLine[]=[];
  let review=0;
  for(const line of lines){
    if (line.toOrder===0) continue;
    const {itemId,variety,onHandSeeds:stock,toOrder:short}=line;
    if (!itemId || short===null || !Number.isSafeInteger(short) || short<1 ||
        stock===null || !Number.isFinite(stock) || stock<0 ||
        line.assigned?.review || line.stockReview || line.lotChecks?.length || line.uncounted.length ||
        !line.sowings?.length || line.sowings.some(s=>s.reason || !s.seeds || s.seeds<0 ||
          !Number.isSafeInteger(s.seeds) || !isIsoDate(s.date))) { review++; continue; }
    const dated=new Map<string,number>();
    for(const s of line.sowings) dated.set(s.date,(dated.get(s.date)??0)+s.seeds!);
    const key=packetKey(itemId,variety);
    const terms=packetTerms(settings[key]);
    let total=0,packets=0,first="";
    const schedule:Need[]=[];
    for (const [date,need] of [...dated].sort(([a],[b])=>a.localeCompare(b))){
      total+=need;
      const gap=Math.ceil(total-stock-1e-9);
      if(gap<=0) continue;
      if(!first) first=date;
      if(!terms) continue;
      const required=Math.ceil(gap/terms.seeds);
      if(required<=packets) continue;
      schedule.push({date,by:addDaysISO(date,-terms.days),packets:required-packets,
        remainder:Math.max(0,Math.floor(stock+required*terms.seeds-total+1e-9))});
      packets=required;
    }
    if(!first || !Number.isSafeInteger(total) || total!==line.seedsNeeded ||
        Math.ceil(total-stock-1e-9)!==short) { review++; continue; }
    const cost=terms?.cents==null ? null : terms.cents*packets;
    orders.push({line,key,itemId,variety,label:[line.crop,variety].filter(Boolean).join(" · "),first,terms,
      short,schedule,packets,cost:cost!==null && Number.isSafeInteger(cost)?cost:null});
  }
  const due=(o:BuyLine)=>o.schedule[0]?.by??o.first;
  orders.sort((a,b)=>due(a).localeCompare(due(b)) || a.label.localeCompare(b.label));
  return {orders,review};
}

export function packetCsv(orders:BuyLine[],today:string){
  const rows:(string|number)[][]=[["Order by","Sow","Crop and variety","Supplier","Packets","Seeds per packet","Estimated USD","Seeds left after sowing","Check"]];
  for(const order of orders) {
    const terms=order.terms;
    if(!terms){ rows.push(["",order.first,order.label,"","","","","","Enter packet size and lead time"]); continue; }
    for (const n of order.schedule){
      rows.push([n.by,n.date,order.label,terms.vendor,n.packets,terms.seeds,
        terms.cents===null || order.cost===null ? "" : (n.packets*terms.cents/100).toFixed(2),n.remainder,
        order.first<today ? "Confirm past sowing before buying" : n.by<today ? "Confirm delivery timing" : "Check outstanding orders"]);
    }
  }
  return rows.map(row=>row.map(v=>csvCell(typeof v==="string"?v.trimStart():v)).join(",")).join("\r\n");
}
