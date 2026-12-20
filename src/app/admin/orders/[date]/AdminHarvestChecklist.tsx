"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HarvestGrid, type HarvestGridSources } from "./HarvestGrid";
import { announcePickChange, subscribePickChanges } from "./pick-events";
import { harvestEditableIds, harvestRowKey, type HarvestGridCategory, type HarvestGridContainer, type HarvestGridRow } from "@/lib/harvest";

type Props = {
  date: string;
  restaurants: { id: string; name: string }[];
  categories: HarvestGridCategory[];
  containers: HarvestGridContainer[];
  sources?: HarvestGridSources;
  lineOrders: Record<string, string>;
};

export function AdminHarvestChecklist({ date, restaurants, categories, containers, sources, lineOrders }: Props) {
  const router = useRouter();
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [openOnly, setOpenOnly] = useState(false);
  useEffect(() => { setOverrides({}); }, [categories]);
  useEffect(() => subscribePickChanges(change => {
    if (change.lineId) setOverrides(current => ({ ...current, [change.lineId!]: change.delta === 1 }));
  }), []);
  const display = categories.map(category => ({ ...category, rows: category.rows.map(row => {
    if (!row.lineStates) return row;
    const lineStates = row.lineStates.map(line => ({ ...line, picked: overrides[line.id] ?? line.picked }));
    return { ...row, lineStates, resolvedLineCount: lineStates.filter(line => line.picked || line.shorted).length };
  }) }));

  async function toggle(row: HarvestGridRow, picked: boolean) {
    if (lock.current) return;
    const ids = harvestEditableIds(row);
    const changed = row.lineStates?.filter(line => ids.includes(line.id) && line.picked !== picked) ?? [];
    if (!changed.length) return;
    lock.current = true; setBusy(harvestRowKey(row)); setError(null);
    try {
      const res = await fetch("/api/harvest/picked", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, line_ids: changed.map(line => line.id), picked }) });
      if (!res.ok) { router.refresh(); throw new Error(); }
      const result = await res.json();
      if (result.updated !== changed.length) { router.refresh(); throw new Error(); }
      for (const line of changed) announcePickChange({ orderId: lineOrders[line.id], lineId: line.id, delta: picked ? 1 : -1, shorted: false });
    } catch { setError("Could not confirm the harvest update. Please try again."); }
    finally { lock.current = false; setBusy(null); }
  }

  return <>
    <div className="print:hidden flex items-center gap-2" role="group" aria-label="Show harvest items">
      {([false, true] as const).map(value => <button key={String(value)} type="button" aria-pressed={openOnly === value} onClick={() => setOpenOnly(value)} className={`min-h-[44px] rounded-lg px-4 font-semibold border ${openOnly === value ? "bg-farm-green text-white border-farm-green" : "bg-white text-farm-dark border-farm-dark/15"}`}>{value ? "To do" : "All items"}</button>)}
    </div>
    {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
    <HarvestGrid restaurants={restaurants} categories={display} containers={containers} sources={sources} nothingInHarvestLabel="Not in harvest on the calendar" onToggleRow={toggle} busyRowKey={busy} openOnly={openOnly} />
  </>;
}
