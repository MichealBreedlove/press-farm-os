import { plantingWhereShort, STATUS_RANK } from "@/lib/planting-calendar/compute";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import type { SeedOrderLine } from "@/lib/planting-calendar/seed-order";
import type { SeedLot } from "./inventory";
import { seedLabelKey } from "@/lib/seed-lots";

export type SeedLink = { seed_id:string; amount_used:number };
export type UsageReview = {
  id:string; date:string; name:string; where:string | null; reason:string;
  lots:{id:string;name:string}[];
};

/** A completed planting is never a new request to sow. Verify a missing
 * debit only if a lot was actually selected. A valid manual log may include
 * multiple uses, or use a lot where no selection was saved. */
export function reviewSeedUse(rows:{planting:PlantingRow; links:SeedLink[]}[], lots:SeedLot[]) {
  const byId = new Map(lots.map(l=>[l.id,l]));
  const reviews:UsageReview[] = [];
  const logged = new Set<string>();
  const affected = new Set<string>();
  const unresolved = new Set<string>();
  for (const {planting:p,links} of rows) {
    if (!p.sow_date || p.status==="cancelled") continue;
    const missing = p.seed_id && !links.length && STATUS_RANK[p.status ?? "planned"]>0;
    const invalid = links.some(l=>!l.seed_id || !Number.isFinite(l.amount_used) || l.amount_used<=0);
    const mismatch = p.seed_id && links.some(l=>l.seed_id!==p.seed_id);
    const reason = missing ? "No seed use recorded for the selected lot." :
      invalid ? "Check the amount in the seed log." :
      mismatch ? "The seed log and the selected lot differ." : null;
    if (!reason) {
      if (links.length) logged.add(p.id);
      continue;
    }
    const ids = new Set([p.seed_id,...links.map(l=>l.seed_id)]);
    const known = [...ids].map(id=>id ? byId.get(id) : undefined).filter((l):l is SeedLot=>!!l);
    for (const lot of known) affected.add(lot.id);
    if (p.item_id && !known.some(l=>l.itemId===p.item_id)) unresolved.add(p.item_id);
    reviews.push({id:p.id,date:p.sow_date,name:[p.crop_name,p.variety].filter(Boolean).join(" · "),
      where:plantingWhereShort(p),reason,lots:known.map(({id,name})=>({id,name}))});
  }
  reviews.sort((a,b)=>b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  const held = new Set(reviews.map(r=>r.id));
  const uncertain = lots.filter(l=>affected.has(l.id));
  function verifyStock(line:SeedOrderLine):SeedOrderLine {
    const check = line.assigned ? affected.has(line.assigned.id) :
      (!!line.itemId && unresolved.has(line.itemId)) || uncertain.some(l=>l.itemId===line.itemId &&
        (!line.variety || seedLabelKey(line.variety)===seedLabelKey(l.variety)));
    return check ? {...line, toOrder:null, onHandSeeds:null,
      stockReview:"Verify recent seed use before relying on this stock."} : line;
  }
  return {reviews,logged,held,verifyStock};
}
