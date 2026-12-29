import { isAddedExtra } from "@/lib/delivery-origin";
import type { HarvestGridRow } from "@/lib/harvest";
import type { ItemCategory, UnitType } from "@/types";
import type { Change, FieldLine } from "./change";

type Checked = { id:string; field_version?:string|null; received_at?:string|null; packed_at?:string|null; dropped_at?:string|null };
type Request = Checked & {
  quantity_requested:number; quantity_fulfilled?:number|null; unit_type?:string|null; size_label?:string|null;
  variety_key?:string|null; color_key?:string|null; is_shorted?:boolean; picked_at?:string|null;
  replacement_label?:string|null; replacement_quantity?:number|null; replacement_unit?:string|null;
  availability_item?:{ item?:{ id?:string; category?:string; name:string; unit_type?:string|null } | null } | null;
};
type Order = { id:string; status:string; event_name?:string|null; restaurant?:{id:string;name:string}; order_items?:Request[] };
type Delivery = { restaurant_id:string; closed_at?:string|null; closed_by_name?:string|null; status:string;
  delivery_items?: (Checked & { quantity:number; unit:string; is_bonus:boolean; items?:{id?:string;category?:string;name:string}|null })[] };
type Crop = Pick<HarvestGridRow,"itemId"|"name"|"unit"|"sizeLabel"|"colorKey"|"varietyKey"> & { category: ItemCategory };
export type Parcel = FieldLine & {
  /** Sent in place of a shorted crop: still has to be picked, so still to do. */
  substitute?: boolean;
  fulfilled?: boolean;
  crop?: Crop;
  label:string; amount:string; note:string; picked:boolean; packed:boolean; dropped:boolean; received:boolean; omitted:boolean;
};
export type Handoff = { id:string; kitchen:string; locked:boolean; signedBy:string|null; lines:Parcel[] };

function progress(line:Checked) {
  return { id:line.id, version:line.field_version ?? null, packed:!!line.packed_at, dropped:!!line.dropped_at, received:!!line.received_at };
}

// An extra belongs to a kitchen and date, even after the chef order is
// fulfilled. Prefer an active order when several events share that delivery.
export function extraDestinations(orders: readonly Pick<Order,"id"|"status"|"restaurant">[], locked: ReadonlySet<string>) {
  const ids: Record<string,string> = {};
  const eligible = orders.filter(o => ["submitted", "in_progress", "fulfilled"].includes(o.status));
  eligible.sort((a,b) => Number(a.status === "fulfilled") - Number(b.status === "fulfilled") || a.id.localeCompare(b.id));
  for (const order of eligible) {
    const id = order.restaurant?.id;
    if (id && !locked.has(id)) ids[id] ??= order.id;
  }
  return ids;
}

export function buildHandoffs(orders:Order[], deliveries:Delivery[]):Handoff[] {
  const groups = new Map<string,Handoff>();
  for (const order of orders) {
    const r = order.restaurant;
    if (!r || order.status==="cancelled" || order.status==="draft") continue;
    if (!groups.has(r.id)) {
      const d = deliveries.find(x => x.restaurant_id===r.id);
      const lines = (d?.delivery_items ?? []).filter(isAddedExtra).map(l => ({
        ...progress(l),
        crop:{itemId:l.items?.id ?? l.id, name:l.items?.name ?? "Extra", category:l.items?.category as ItemCategory,
          unit:l.unit.trim().toLowerCase() as UnitType},
        label:l.items?.name ?? "Extra", amount:Number(l.quantity)+" "+l.unit,
        qty:Number(l.quantity), bonus:true, picked:false, omitted:false, note:"Extra",
      }));
      groups.set(r.id,{id:r.id,kitchen:r.name,lines,locked:!!d?.closed_at || d?.status==="finalized" || d?.status==="closed",
        signedBy:d?.closed_at ? d.closed_by_name?.trim() || null : null});
    }
    const group = groups.get(r.id)!;
    for (const l of order.order_items ?? []) {
      const item = l.availability_item?.item;
      const unit = l.unit_type || item?.unit_type?.split(",")[0] || "ea";
      const qty = Number(l.quantity_requested);
      const actual = l.is_shorted ? Number(l.quantity_fulfilled ?? 0) : qty;
      const replacement = l.is_shorted && l.replacement_label ?
        [l.replacement_quantity,l.replacement_unit,l.replacement_label].filter(Boolean).join(" ") : "";
      group.lines.push({ ...progress(l),qty,bonus:false,
        crop:{itemId:item?.id ?? l.id, name:item?.name ?? "Item", category:item?.category as ItemCategory,
          unit:unit.trim().toLowerCase() as UnitType, sizeLabel:l.size_label?.trim(), colorKey:l.color_key?.trim(),
          varietyKey:l.variety_key?.trim()},
        label:[item?.name ?? "Item",l.size_label,l.color_key,l.variety_key,order.event_name].filter(Boolean).join(" · "),
        amount:replacement && actual<=0 ? replacement : actual+" "+unit+(replacement ? " + "+replacement : ""),
        note:l.is_shorted ? "Shortage · ordered "+qty+" "+unit : "",
        substitute:!!replacement, fulfilled:order.status==="fulfilled", picked:!!l.picked_at, omitted:actual<=0 && !replacement,
      });
    }
  }
  return [...groups.values()].map(group => ({...group,lines:group.lines.sort((a,b) => a.label.localeCompare(b.label))}));
}

export function applyToParcels(groups:Handoff[], changes:Change[]) {
  if (!changes.length) return groups;
  return groups.map(g => ({ ...g,lines:g.lines.map(row => {
    let line = row;
    for (const c of changes) {
      const old = c.lines.find(l => l.id===row.id && l.bonus===row.bonus);
      if (!old || line.version !== old.version || line.qty !== old.qty) continue;
      const prop = c.stage==="pick" ? "picked" : c.stage==="pack" ? "packed" : "dropped";
      line = { ...line,[prop]:c.checked,version:c.token };
    }
    return line;
  }) }));
}

export function mayMark(line:Parcel,stage:"pack"|"drop") {
  if (line.received || line.omitted) return false;
  if (stage==="drop") return line.packed;
  return !line.dropped && (line.picked || line.bonus || !!line.note);
}
