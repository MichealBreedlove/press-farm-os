"use client";
import { mayMark, type Handoff, type Parcel } from "@/lib/field/handoffs";

export function KitchenHandoff({groups,blocked,mark}:{groups:Handoff[];blocked:boolean;mark:(line:Parcel,stage:"pack"|"drop")=>void}) {
  if (!groups.length) return null;
  return <section className="space-y-3 print:hidden" aria-label="Kitchen handoff">
    <div>
      <h2 className="text-xl font-bold text-farm-dark">Pack and deliver</h2>
      <p className="text-sm text-farm-muted">Open a kitchen to check its boxes. Mark delivered at drop-off. Receiving and sign-off stay with the receiver.</p>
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
          {group.locked && <span className="block text-sm font-semibold">{group.signedBy ? "Signed by "+group.signedBy : "Closed · no signature on file"}</span>}
        </summary>
        <ul className="divide-y border-t border-farm-dark/10">
          {group.lines.map(line => <li key={line.id} className="px-4 py-3 space-y-2">
            <p className="text-sm break-words"><strong>{line.label}</strong> · {line.amount}</p>
            {line.note && <p className="text-xs font-semibold text-amber-900">{line.note}</p>}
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
          </li>)}
        </ul>
      </details>;
    })}
  </section>;
}
