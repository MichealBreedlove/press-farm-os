"use client";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HarvestGrid, type HarvestGridSources } from "./HarvestGrid";
import { FieldSync, useFieldSheet } from "@/app/harvest/FieldSync";
import { AddExtraRow, type ItemOption } from "./AddExtraRow";
import { combineSheet, extraQuantity, rowNotes } from "@/lib/field/sheet";
import { KitchenHandoff, type KitchenEdits } from "./KitchenHandoff";
import { submitChange, type Change } from "@/lib/field/change";
import { applyToParcels, mayMark, type Handoff, type Parcel } from "@/lib/field/handoffs";
import type { HarvestGridCategory, HarvestGridContainer } from "@/lib/harvest";

type Props = {
  date:string; actor:string; revision:string; preview:boolean; handoffs:Handoff[];
  edits?:KitchenEdits;
  extraOrders?:Record<string,string>;
  extraItems?:ItemOption[];
  restaurants:{id:string;name:string}[]; categories:HarvestGridCategory[];
  containers:HarvestGridContainer[]; sources?:HarvestGridSources; lineOrders:Record<string,string>;
};

export function AdminHarvestChecklist({date,actor,revision,preview,handoffs,edits,extraOrders={},extraItems=[],restaurants,categories,containers,sources,lineOrders}:Props) {
  const router = useRouter();
  const sheet = useFieldSheet({date,actor,revision,preview,categories,lineOrders});
  const [openOnly,setOpenOnly] = useState(false);
  const [moves,setMoves] = useState<Change[]>([]);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const lock = useRef(false);
  const [practiceExtras,setPracticeExtras] = useState<{order:string; line:Parcel}[]>([]);
  function practiceAdd(order:string, item:ItemOption, qty:number, unit:string) {
    const line:Parcel = {
      id:crypto.randomUUID(),qty,version:null,bonus:true,label:item.name,amount:qty+" "+unit,note:"Extra",
      picked:false,packed:false,dropped:false,received:false,omitted:false,
      crop:{itemId:item.id,name:item.name,category:item.category,unit} as Parcel["crop"],
    };
    setPracticeExtras(old => [...old,{order,line}]);
  }
  const current = useMemo(() => {
    const groups = preview && practiceExtras.length ? handoffs.map(g => ({...g,
      lines:[...g.lines,...practiceExtras.filter(e=>e.order===extraOrders[g.id]).map(e=>e.line)]})) : handoffs;
    return applyToParcels(groups,[...sheet.changes,...moves]);
  },[handoffs,sheet.changes,moves,practiceExtras,extraOrders,preview]);
  const destinations = current.filter(g=>!g.locked && extraOrders[g.id]).map(g=>({id:extraOrders[g.id],name:g.kitchen}));
  const locked = useMemo(() => new Set(current.flatMap(g => g.lines.filter(l => l.packed || l.received).map(l => l.id))),[current]);
  const display = sheet.display.map(group => ({...group,rows:group.rows.map(row => ({...row,
    lineStates:row.lineStates?.map(l => locked.has(l.id) ? {...l,editable:false} : l),
  }))}));
  const workflow = combineSheet(display,current);
  const waiting = sheet.pending.some(c => c.date===date) || sheet.badKeys.length>0 || !sheet.online;
  async function mark(line:Parcel,stage:"pack"|"drop") {
    if (lock.current || waiting) return;
    lock.current=true;
    setSaving(true); setError("");
    try {
      const {id,qty,version,bonus} = line;
      const change:Change = {actor,date,stage,checked:!(stage==="pack"?line.packed:line.dropped),
        token:crypto.randomUUID(),lines:[{id,qty,version,bonus}]};
      const result = preview ? "ok" : await submitChange(change,AbortSignal.timeout(15000));
      if (result==="ok") setMoves(old => [...old,change]);
      else setError(result==="review" ? "The order changed. Check the latest quantities." : "Could not confirm the change. Check this kitchen again before retrying.");
    } catch { setError("Could not confirm the change. Refresh before retrying."); }
    finally { lock.current=false; setSaving(false); if (!preview) router.refresh(); }
  }
  return <>
    <FieldSync sheet={sheet}/>
    {current.filter(group => group.locked).map(group => <p key={group.id} className="print:hidden text-sm text-farm-dark break-words">
      <strong>{group.kitchen}</strong> · {group.signedBy ? "Signed by " + group.signedBy : "Closed without a recorded signature"}
    </p>)}
    {waiting && <p className="text-sm text-amber-950">Connect and sync your checks before packing.</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {(workflow.sections.length > 0 || destinations.length > 0) && <HarvestGrid captureDate={preview || waiting ? undefined : date} restaurants={restaurants}
      categories={display} containers={containers} sources={sources} nothingInHarvestLabel="Not in harvest on the calendar"
      workflow={{
        footer:reset => destinations.length > 0 && <div className="px-3 py-2">
          {extraItems.length ? <AddExtraRow orderId="" destinations={destinations} allItems={extraItems}
            onPractice={preview ? practiceAdd : undefined} onAdded={reset} blocked={waiting || saving} /> :
            <p role="status" className="text-sm text-amber-950">The catalog is unavailable. Reload before adding extras.</p>}
        </div>,
        sections:workflow.sections,
        pending:workflow.pending,
        notes:row => rowNotes(workflow.allocations(row), edits?.lines),
        extraTotal:row => extraQuantity(workflow.allocations(row)),
        extraCheck:row => {
          const all = workflow.allocations(row);
          const only = all.length === 1 && (all[0].line.bonus || all[0].line.substitute) ? all[0] : null;
          if (!only || waiting || only.group.locked || !mayMark(only.line,"pack")) return null;
          return {checked:only.line.packed, toggle:() => void mark(only.line,"pack")};
        },
        search:row=>workflow.allocations(row).flatMap(({group,line})=>[group.kitchen,line.amount,line.label,line.note]),
        summary:workflow.packed || workflow.delivered || workflow.received ? `${workflow.packed} packed · ${workflow.delivered} delivered · ${workflow.received} received` : null,
        render:(row,unit)=><KitchenHandoff row={row} unit={unit} portions={workflow.allocations(row)}
          orderByKitchen={extraOrders} previewIds={preview ? new Set(practiceExtras.map(e=>e.line.id)) : undefined} edits={edits} blocked={waiting || saving} saving={saving} toggle={sheet.toggle} mark={mark}
          removePractice={preview ? id=>setPracticeExtras(old=>old.filter(e=>e.line.id!==id)) : undefined} />
      }}
      onToggleRow={sheet.toggle} busyRowKey={saving ? "packing" : null} openOnly={openOnly} onOpenOnlyChange={setOpenOnly}/>}
  </>;
}
