"use client";
import { mayMark, type Handoff, type Parcel } from "@/lib/field/handoffs";

import { InlineShortageRow, type OrderItemForRow, type ReplacementOption } from "./InlineShortageRow";

export type KitchenEdits = {
  lines: Record<string, { orderId:string; item:OrderItemForRow; canEdit:boolean; event:string | null }>;
  catalog: ReplacementOption[];
};

export function KitchenHandoff({groups,blocked,mark,edits}:{
  groups:Handoff[]; blocked:boolean; mark:(line:Parcel,stage:"pack"|"drop")=>void; edits?:KitchenEdits;
}) {
  if (!groups.length) return null;
  return <section className="space-y-3 print:hidden" aria-label="Kitchen handoff">
    <div>
      <h2 className="text-xl font-bold text-farm-dark">Pack and deliver</h2>
      <p className="text-sm text-farm-muted">Open a kitchen to adjust shortages or substitutions and check packing. Mark delivery at drop-off. The receiver signs separately.</p>
    </div>
    {groups.map(group => {
      const outgoing = group.lines.filter(l => !l.omitted);
      const count = (key:"packed"|"dropped"|"received") => outgoing.filter(l => l[key]).length;
      return <details key={group.id} className="card overflow-hidden">
        <summary className="cursor-pointer p-4 min-h-12 text-farm-dark">
          <strong>{group.kitchen}</strong>
          <span className="block text-sm text-farm-green mt-1 tabular-nums">
            {outgoing.length} to send · {count("packed")} packed · {count("dropped")} delivered · {count("received")} received
          </span>
          {group.lines.some(l => !l.bonus && l.note) && <span className="block text-sm font-semibold text-amber-900">
            {group.lines.filter(l => !l.bonus && l.note).length} with shortages
          </span>}
          {group.locked && <span className="block text-sm font-semibold">{group.signedBy ? "Signed by "+group.signedBy : "Closed · no signature on file"}</span>}
        </summary>
        <ul className="divide-y border-t border-farm-dark/10">
          {group.lines.map(line => {
            const edit = !line.bonus && edits?.lines[line.id];
            return <li key={line.id} className="px-4 py-3 space-y-2">
            {edit && edits ? <>
              {edit.event && <p className="text-xs font-bold text-pf-master-violet">{edit.event}</p>}
              <InlineShortageRow
                orderId={edit.orderId}
                orderItem={{...edit.item, packed:line.packed}}
                catalogItems={edits.catalog}
                canEdit={edit.canEdit && !group.locked && !line.received && !line.dropped && !blocked}
              />
            </> : <>
              <p className="text-sm break-words"><strong>{line.label}</strong> · {line.amount}</p>
              {line.note && !line.bonus && <p className="text-xs font-semibold text-amber-900">{line.note}</p>}
            </>}
            {line.omitted ? <p className="text-sm text-farm-muted">Nothing to send</p> : <>
              <p className="text-xs text-farm-muted">
                {line.bonus ? "Extra" : line.note ? "Quantity adjusted" : line.picked ? "Harvested" : "Awaiting harvest"} · {line.received ? "Received" : "Awaiting receipt"}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(["pack","drop"] as const).map(stage => {
                  const done = stage==="pack" ? line.packed : line.dropped;
                  const title = stage==="pack" ? "Packed" : "Delivered";
                  return <button key={stage} type="button" aria-pressed={done} aria-label={[title,line.label,group.kitchen].join(", ")}
                    className={"min-h-12 rounded-lg border px-2 font-semibold text-sm disabled:cursor-default "+(done?"bg-farm-green text-white border-farm-green":"bg-white border-farm-dark/30 text-farm-dark disabled:opacity-50")}
                    disabled={blocked || group.locked || !mayMark(line,stage)}
                    onClick={() => mark(line,stage)}>{done ? "✓ " : ""}{title}</button>;
                })}
              </div>
            </>}
          </li>;
          })}
        </ul>
      </details>;
    })}
  </section>;
}
