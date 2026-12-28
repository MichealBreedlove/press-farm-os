import { CATEGORY_ORDER } from "@/lib/constants";
import { harvestRowKey, type HarvestGridCategory, type HarvestGridRow } from "@/lib/harvest";
import type { Handoff, Parcel } from "./handoffs";

export type Allocation = { group: Handoff; line: Parcel };

// The printed sheet and harvest progress still use the original pick rows.
// A fully shorted line or an extra can have no corresponding pick at all.
// Those entries need a place in the same view without changing pick totals.
export function combineSheet(categories: HarvestGridCategory[], kitchens: Handoff[]) {
  const rows = new Map<string, HarvestGridRow>();
  const lines = new Map<string, Allocation[]>();
  const byId = new Map<string,string>();
  const sections = categories.map(g => ({ ...g, rows:[...g.rows] }));
  for (const g of sections) for (const row of g.rows) {
    const key = harvestRowKey(row);
    rows.set(key, row);
    for (const id of row.lineIds) byId.set(id, key);
  }
  let packed = 0, delivered = 0, total = 0, received = 0;
  for (const group of kitchens) for (const line of group.lines) {
    const crop = line.crop;
    const key = (!line.bonus && byId.get(line.id)) || (crop && harvestRowKey(crop));
    if (!key) continue;
    if (!rows.has(key) && crop) {
      const category = crop.category || ("other" as HarvestGridCategory["key"]);
      let section = sections.find(s => s.key === category);
      if (!section) { section = {key:category,rows:[]}; sections.push(section); }
      const row = { ...crop, qtyByRestaurant:{}, total:0, lineIds:[], lineStates:[], resolvedLineCount:0 };
      rows.set(key, row);
      section.rows.push(row);
    }
    const list = lines.get(key) ?? [];
    list.push({ group,line });
    lines.set(key,list);
    if (!line.omitted) {
      total++;
      if (line.packed) packed++;
      if (line.dropped) delivered++;
      if (line.received) received++;
    }
  }
  for (const section of sections) section.rows.sort((a,b) => a.name.localeCompare(b.name));
  const order = (s:HarvestGridCategory) => CATEGORY_ORDER.includes(s.key) ? CATEGORY_ORDER.indexOf(s.key) : CATEGORY_ORDER.length;
  sections.sort((a,b) => order(a) - order(b));
  const allocations = (r:HarvestGridRow) => lines.get(harvestRowKey(r)) ?? [];
  const pending = (r:HarvestGridRow) => allocations(r).some(({group,line}) =>
    !group.locked && !line.omitted && !line.dropped && !line.received);
  return { sections, allocations, pending, total, packed, delivered, received };
}
