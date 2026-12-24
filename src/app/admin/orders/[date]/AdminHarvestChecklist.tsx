"use client";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HarvestGrid, type HarvestGridSources } from "./HarvestGrid";
import { FieldSync, useFieldSheet } from "@/app/harvest/FieldSync";
import { KitchenHandoff, type KitchenEdits } from "./KitchenHandoff";
import { submitChange, type Change } from "@/lib/field/change";
import { applyToParcels, type Handoff, type Parcel } from "@/lib/field/handoffs";
import type { HarvestGridCategory, HarvestGridContainer } from "@/lib/harvest";

type Props = {
  date:string; actor:string; revision:string; preview:boolean; handoffs:Handoff[];
  edits?:KitchenEdits;
  restaurants:{id:string;name:string}[]; categories:HarvestGridCategory[];
  containers:HarvestGridContainer[]; sources?:HarvestGridSources; lineOrders:Record<string,string>;
};

export function AdminHarvestChecklist({date,actor,revision,preview,handoffs,edits,restaurants,categories,containers,sources,lineOrders}:Props) {
  const router = useRouter();
  const sheet = useFieldSheet({date,actor,revision,preview,categories,lineOrders});
  const [openOnly,setOpenOnly] = useState(false);
  const [moves,setMoves] = useState<Change[]>([]);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const lock = useRef(false);
  const current = useMemo(() => applyToParcels(handoffs,[...sheet.changes,...moves]),[handoffs,sheet.changes,moves]);
  const locked = useMemo(() => new Set(current.flatMap(g => g.lines.filter(l => l.packed || l.received).map(l => l.id))),[current]);
  const display = sheet.display.map(group => ({...group,rows:group.rows.map(row => ({...row,
    lineStates:row.lineStates?.map(l => locked.has(l.id) ? {...l,editable:false} : l),
  }))}));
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
    {display.length>0 && <HarvestGrid captureDate={preview || waiting ? undefined : date} restaurants={restaurants}
      categories={display} lineDetails={edits?.lines} containers={containers} sources={sources} nothingInHarvestLabel="Not in harvest on the calendar"
      onToggleRow={sheet.toggle} busyRowKey={saving ? "packing" : null} openOnly={openOnly} onOpenOnlyChange={setOpenOnly}/>}
    {waiting && <p className="text-sm text-amber-950">Connect and sync your checks before packing.</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <KitchenHandoff groups={current} edits={edits} blocked={waiting || saving} mark={mark}/>
  </>;
}
