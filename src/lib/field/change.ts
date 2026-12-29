import { isAddedExtra } from "@/lib/delivery-origin";
import type { HarvestGridCategory, HarvestGridRow } from "@/lib/harvest";
import { isIsoDate } from "@/lib/planting-calendar/compute";

export type FieldLine = { id: string; qty: number; version: string | null; bonus: boolean };
export type Change = {
  actor: string; date: string; token: string; stage: "pick" | "pack" | "drop";
  checked: boolean; lines: FieldLine[];
};
export type Pending = Change & { time: number; conflict?: boolean };
const uuid = (s: unknown) => typeof s === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

export function validChange(value: unknown): value is Change {
  const c = value as Change;
  return !!c && uuid(c.actor) && uuid(c.token) && isIsoDate(c.date) && !c.date.startsWith("0000-") &&
    ["pick","pack","drop"].includes(c.stage) && typeof c.checked === "boolean" &&
    Array.isArray(c.lines) && c.lines.length > 0 && c.lines.length <= 500 &&
    c.lines.every(l => l && uuid(l.id) && Number.isFinite(l.qty) && l.qty > 0 &&
      typeof l.bonus === "boolean" && (!l.bonus || (c.stage !== "pick" && isAddedExtra({id:l.id, is_bonus:l.bonus}))) &&
      (l.version === null || uuid(l.version))) &&
    new Set(c.lines.map(l => l.id.toLowerCase())).size === c.lines.length;
}

export function changedPortions(row: HarvestGridRow, checked: boolean): FieldLine[] {
  return (row.lineStates ?? []).filter(l => l.editable && !l.shorted && l.picked !== checked && !!l.qty)
    .map(l => ({ id:l.id, qty:l.qty!, version:l.version ?? null, bonus:false }));
}

export function showChanges(categories: HarvestGridCategory[], changes: Change[]) {
  if (!changes.length) return categories;
  const byLine = new Map<string, Change[]>();
  for (const change of changes) {
    if (change.stage !== "pick") continue;
    for (const l of change.lines) {
      if (!byLine.has(l.id)) byLine.set(l.id,[]);
      byLine.get(l.id)!.push(change);
    }
  }
  return categories.map(group => ({ ...group, rows: group.rows.map(row => {
    if (!row.lineStates || !row.lineIds.some(id => byLine.has(id))) return row;
    const lineStates = row.lineStates.map(original => {
      let line = original;
      if (!line.editable || line.shorted) return line;
      for (const c of byLine.get(line.id) ?? []) {
        const expected = c.lines.find(l => l.id === line.id)!;
        if (expected.version !== (line.version ?? null) || expected.qty !== line.qty) continue;
        line = { ...line, picked:c.checked, credit:(line.credit ?? 0) < expected.qty ? line.credit : 0, version:c.token };
      }
      return line;
    });
    return { ...row, lineStates, resolvedLineCount:lineStates.filter(l => l.picked || l.shorted).length };
  }) }));
}

// One key per tap so two tabs cannot overwrite each other's pending changes.
// Store IDs and quantities only. Never queue an email, receiver name or price.
export const prefix = (actor: string) => "pf-check-v1/" + actor + "/";
export const storageKey = (change: Change) => prefix(change.actor) + change.token;
export function pendingChecks(store: Storage, actor: string, badKeys:string[] = []): Pending[] {
  const list: Pending[] = [];
  for (let i=0; i<store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(prefix(actor))) continue;
    const raw = store.getItem(key);
    if (raw === null) continue;
    try {
      const c = JSON.parse(raw) as Pending;
      if (!validChange(c) || c.actor !== actor || c.stage !== "pick" || key !== storageKey(c) || !Number.isSafeInteger(c.time))
        throw new Error("Unreadable saved check");
      list.push(c);
    } catch { badKeys.push(key); }
  }
  return list.sort((a,b) => a.time - b.time);
}

export async function submitChange(change: Change, signal?: AbortSignal): Promise<"ok"|"retry"|"review"|"login"> {
  try {
    const res = await fetch("/api/harvest/picked", { method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify(change), signal, cache:"no-store" });
    if (res.redirected || res.status === 401 || res.status === 403) return "login";
    if (res.status === 409 || res.status === 400) return "review";
    if (!res.ok) return "retry";
    const saved = await res.json();
    return saved.token === change.token && saved.updated === change.lines.length ? "ok" : "retry";
  } catch { return "retry"; }
}
