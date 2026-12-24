"use client";
import { Check } from "lucide-react";
import { mayMark, type Parcel } from "@/lib/field/handoffs";
import type { Allocation } from "@/lib/field/sheet";
import { harvestRemainder, type HarvestGridRow } from "@/lib/harvest";
import { formatQty } from "@/lib/utils";
import { InlineShortageRow, type OrderItemForRow, type ReplacementOption } from "./InlineShortageRow";
import { RemoveExtra } from "./ExtrasList";

export type KitchenEdits = {
  lines: Record<string, { orderId:string; item:OrderItemForRow; canEdit:boolean; event:string | null }>;
  catalog: ReplacementOption[];
};

type Props = {
  row: HarvestGridRow;
  portions: Allocation[];
  orderByKitchen: Record<string,string>;
  previewIds?: Set<string>;
  edits?: KitchenEdits;
  blocked: boolean;
  saving: boolean;
  toggle: (row:HarvestGridRow, checked:boolean) => void;
  mark: (line:Parcel,stage:"pack"|"drop") => void;
  removePractice?: (id:string)=>void;
  unit: string;
};

// Each allocation stays attached to its crop and exact order line, including
// multiple events for one kitchen. Only the crop header can mark all kitchens.
export function KitchenHandoff({row,portions,orderByKitchen,previewIds,edits,blocked,saving,toggle,mark,removePractice,unit}:Props) {
  return <div className="divide-y divide-stone-100">
    {portions.map(({group,line},index) => {
      const edit = line.bonus ? undefined : edits?.lines[line.id];
      const state = line.bonus ? undefined : row.lineStates?.find(l => l.id === line.id);
      const part = state && {...row,lineIds:[line.id],lineStates:[state],resolvedLineCount:state.picked || state.shorted ? 1 : 0};
      const balance = part && harvestRemainder(part);
      const canPick = !!part && !!state?.editable && !state.shorted && !group.locked && !line.packed && !line.dropped && !line.received;
      const picked = !!state?.picked;
      const orderId = orderByKitchen[group.id];
      const repeated = portions.filter(p => p.group.id === group.id && p.line.bonus === line.bonus).length > 1;
      const ordinal = repeated ? portions.slice(0,index+1).filter(p => p.group.id === group.id && p.line.bonus === line.bonus).length : 0;
      const suffix = (line.bonus ? ", extra" : "") + (ordinal ? ", " + ordinal : "");
      const description = [group.kitchen, edit?.event || (ordinal ? (line.bonus ? "Extra " : "Order ") + ordinal : "")].filter(Boolean).join(" · ");
      const name = <span className="min-w-0 break-words text-left">
        <span className="block text-sm font-semibold text-farm-dark">{description}</span>
        <span className="block text-xs tabular-nums text-stone-700">
          {line.bonus && <strong className="text-pf-master-blue">Extra · </strong>}
          {line.note && !line.bonus ? line.amount : formatQty(line.qty) + " " + unit}
        </span>
        {balance && balance.picked > 0 && balance.remaining > 0 &&
          <span className="block text-xs text-amber-900">Need {formatQty(balance.remaining)} {unit}</span>}
      </span>;
      return <div key={(line.bonus?"bonus-":"line-")+line.id} role="group" aria-label={description + (line.bonus ? " extra" : "")}
        className="border-t border-stone-100 py-2 [overflow-wrap:anywhere]">
        <div className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[minmax(0,1fr)_16rem] sm:gap-3">
          {canPick && part ? <button type="button" role="checkbox" disabled={saving}
            aria-checked={picked ? true : balance?.picked ? "mixed" : false}
            aria-label={(picked?"Mark not harvested: ":"Mark harvested: ") + row.name + ", " + group.kitchen + ", " + formatQty(line.qty) + " " + unit + (edit?.event ? ", " + edit.event : "") + suffix}
            className="flex min-h-11 items-center gap-2 rounded text-left focus-visible:outline-2"
            onClick={() => toggle(part,!picked)}>
            <span aria-hidden="true" className={"grid size-5 shrink-0 place-items-center rounded border border-farm-green " + (picked?"bg-farm-green text-white":"bg-white text-farm-green")}>
              {picked ? <Check size={16}/> : balance?.picked ? "−" : ""}
            </span>
            {name}
          </button> : <div className="flex min-h-11 items-center gap-2">
            {line.picked && <Check aria-label="Harvested" size={18} className="text-farm-green"/>}{name}
          </div>}
          {line.omitted ? <p className="text-sm text-amber-900">Nothing to send</p> :
            <div className="grid grid-cols-2 gap-2">
              {(["pack","drop"] as const).map(stage => {
                const done = stage === "pack" ? line.packed : line.dropped;
                const title = stage === "pack" ? "Packed" : "Delivered";
                return <button type="button" key={stage} aria-pressed={done} aria-label={[title,line.label,group.kitchen].join(", ")+suffix}
                  disabled={blocked || group.locked || !mayMark(line,stage)} onClick={() => mark(line,stage)}
                  className={"min-h-11 rounded-lg border px-1 text-sm font-semibold disabled:cursor-default " +
                    (done ? "border-farm-green bg-farm-green text-white" : "border-farm-green/40 bg-white text-farm-green-dark disabled:border-stone-200 disabled:bg-stone-50 disabled:text-stone-500")}>
                  {done ? "✓ " : ""}{title}
                </button>;
              })}
            </div>}
        </div>
        {edit?.item.notes && <p className="mt-1 whitespace-pre-wrap rounded bg-amber-50 px-2 py-1 text-sm text-amber-950">{edit.item.notes}</p>}
        {!line.bonus && line.note && <p className="text-xs font-semibold text-amber-900">{line.note}</p>}
        {line.received && <p className="text-xs font-semibold text-farm-green">Received</p>}
        {edit && edits && <InlineShortageRow compact orderId={edit.orderId}
          orderItem={{...edit.item,packed:line.packed}} catalogItems={edits.catalog}
          canEdit={edit.canEdit && !group.locked && !line.received && !line.dropped && !blocked} />}
        {line.bonus && orderId && (!previewIds || previewIds.has(line.id)) && <RemoveExtra orderId={orderId} onPractice={removePractice}
          readOnly={group.locked || blocked} extra={{id:line.id,itemName:line.label,quantity:line.qty,
            unit:row.unit,locked:line.packed || line.dropped || line.received,version:line.version}}/>}
      </div>;
    })}
  </div>;
}
