import { createHash } from "node:crypto";

// Both pages and the small polling endpoint use the same signature. No names,
// notes or financials leave the server in the background request.
type Line = { id:string; updated_at?:string; field_version?:string|null; received_at?:string|null; quantity?:number };
type Order = { id:string; status:string; updated_at?:string; order_items?: Line[] };
type Delivery = { id:string; status:string; closed_at?:string; delivery_items?: Line[] };

export function sheetRevision(orders:Order[], deliveries:Delivery[]) {
  const signature = (lines:Line[] = []) => lines.map(l =>
    [l.id,l.updated_at,l.field_version,l.received_at,l.quantity].join("/")).sort().join(",");
  const parts = [
    ...orders.map(o => [o.id,o.status,o.updated_at,signature(o.order_items)].join("|")),
    ...deliveries.map(d => [d.id,d.status,d.closed_at,signature(d.delivery_items)].join("|")),
  ];
  return createHash("sha256").update(parts.sort().join(";")).digest("hex");
}
