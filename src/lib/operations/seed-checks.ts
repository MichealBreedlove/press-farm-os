import type { SeedLot } from "./inventory";
import type { SeedOrderLine } from "@/lib/planting-calendar/seed-order";
import { seedLabelKey as norm } from "@/lib/seed-lots";

const words=(value:string)=>value.replace(/[^\p{L}\p{N}]+/gu," ").trim();
const wholePhrase=(text:string,phrase:string)=>(" "+words(text)+" ").includes(" "+words(phrase)+" ");

/** Never allocate a near match. An exact variety in another catalog entry
 * or a named component of a mix is evidence for a manual check only. */
export function checkSeedLots(line:SeedOrderLine,lots:SeedLot[]):SeedOrderLine {
  // A selected packet has already been checked and reserved independently.
  if (line.assigned) return line;
  const checks:NonNullable<SeedOrderLine["lotChecks"]>=[];
  const active=lots.filter(l=>l.status!=="discarded" && l.status!=="exhausted" && (l.quantity??0)>0);
  const planned=norm(line.variety);
  const exact=active.filter(l=>line.itemId && line.itemId===l.itemId && (!planned || norm(l.variety)===planned));
  for (const lot of active) {
    const variety=norm(lot.variety);
    const sameCrop=!!line.itemId && lot.itemId===line.itemId;
    let reason="";
    if (exact.includes(lot)) {
      if (!lot.checkDelivery) continue;
    } else if ((!exact.length || (line.toOrder ?? 0)>0) && planned && words(variety).length>=3) {
      if (sameCrop && (wholePhrase(planned,variety) || wholePhrase(variety,planned))) {
        reason="Compare variety labels";
      } else if (!sameCrop && words(planned)===words(variety)) {
        reason="Same variety under another crop";
      } else continue;
    } else continue;
    if (lot.checkDelivery) reason += (reason?" · ":"")+"Check delivery";
    checks.push({id:lot.id,label:lot.name+" · "+lot.quantity+" "+lot.unit+" recorded",reason});
  }
  if (checks.length) return {...line,lotChecks:checks,toOrder:null,onHandSeeds:null};
  return line.uncounted.length ? {...line,toOrder:null} : line;
}

// Only the review flag leaves the server. A manager can resolve a pre-entry
// by adding a separate confirmation line to the lot's existing notes.
export function needsDeliveryCheck(notes?: string | null) {
  const lines = (notes ?? "").split(/\r?\n/);
  let review = false;
  for (const line of lines) {
    if (/\b(?:logged|entered|recorded)\b.{0,65}\bbefore delivery\b/i.test(line)) review = true;
    if (/^\s*delivery confirmed\.?\s*$/i.test(line)) review = false;
  }
  return review;
}

export function confirmDeliveryNotes(notes:string) {
  return needsDeliveryCheck(notes) ? notes.trimEnd()+"\nDelivery confirmed" : notes;
}
