"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { changedPortions, pendingChecks, prefix, showChanges, storageKey, submitChange, type Change, type Pending } from "@/lib/field/change";
import type { HarvestGridCategory, HarvestGridRow } from "@/lib/harvest";
import { announcePickChange } from "@/app/admin/orders/[date]/pick-events";

type Sheet = {
  actor: string; date: string; categories: HarvestGridCategory[]; revision?: string;
  preview: boolean; lineOrders?: Record<string,string>; active?: boolean;
};
type Issue = "storage"|"login"|"retry"|"stale"|null;

// One shared path for the manager checklist, kitchen portions and field portal.
// Never mark a pending line on a different day's sheet or under a different account.
export function useFieldSheet({actor,date,categories,revision,preview,lineOrders,active=true}:Sheet) {
  const router = useRouter();
  const [pending,setPending] = useState<Pending[]>([]);
  const [accepted,setAccepted] = useState<Change[]>([]);
  const [online,setOnline] = useState(true);
  const [issue,setIssue] = useState<Issue>(null);
  const [badKeys,setBadKeys] = useState<string[]>([]);
  const [changed,setChanged] = useState(false);
  const running = useRef(false);
  const lastTime = useRef(0);
  const orderRef = useRef(lineOrders);
  const current = useRef({date,actor});
  useEffect(() => {
    orderRef.current = lineOrders;
    current.current = {date,actor};
    return () => { current.current = {date:"",actor:""}; };
  },[actor,date,lineOrders]);
  const allocation = useMemo(() => categories.flatMap(g => g.rows.flatMap(row =>
    (row.lineStates ?? []).map(l => [row.itemId,row.unit,row.sizeLabel,row.colorKey,row.varietyKey,
      l.id,l.restaurantId,l.qty,l.shorted].join("/")))).sort().join("|"),[categories]);
  const [prior,setPrior] = useState({date,actor,allocation,categories});
  if (prior.categories !== categories || prior.actor !== actor || prior.date !== date) {
    const reset = prior.date !== date || prior.actor !== actor;
    if (reset) { setChanged(false); setAccepted([]); setPending([]); }
    else {
      if (prior.allocation !== allocation) setChanged(true);
      if (!preview) {
        // Keep unacknowledged chains, including undo after check, until the
        // server has sent their new versions. Never mask a conflicting update.
        const versions = new Set(categories.flatMap(g => g.rows.flatMap(row =>
          row.lineStates?.map(l => l.id+"/"+(l.version ?? "")) ?? [])));
        setAccepted(accepted.filter(c => {
          if (!c.lines.some(l => versions.has(l.id+"/"+(l.version ?? "")))) return false;
          for (const l of c.lines) versions.add(l.id+"/"+c.token);
          return true;
        }));
      }
    }
    setPrior({date,actor,allocation,categories});
  }

  const load = useCallback(() => {
    const corrupt:string[] = [];
    const list = pendingChecks(window.localStorage,actor,corrupt);
    setBadKeys(corrupt);
    lastTime.current = Math.max(lastTime.current,list[list.length-1]?.time ?? 0);
    setPending(list);
    return list;
  },[actor]);

  const sync = useCallback(async () => {
    if (preview || !actor || running.current) return;
    running.current = true;
    let refresh = false;
    try {
      let list = load();
      if (!navigator.onLine) return;
      while (current.current.actor === actor) {
        const c = list.find(x => !x.conflict);
        if (!c) { setIssue(old => old === "stale" ? old : null); break; }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(),15000);
        const result = await submitChange(c, controller.signal);
        clearTimeout(timer);
        if (current.current.actor !== actor) break;
        if (result === "retry" || result === "login") { setIssue(result); break; }
        if (result === "review") {
          localStorage.setItem(storageKey(c),JSON.stringify({...c,conflict:true}));
        } else {
          localStorage.removeItem(storageKey(c));
          if (c.date === current.current.date && c.actor === current.current.actor) {
            setAccepted(old => [...old,c]);
            for (const l of c.lines) {
              const orderId = orderRef.current?.[l.id];
              if (orderId) announcePickChange({orderId,lineId:l.id,delta:c.checked ? 1 : -1,shorted:false});
            }
          }
        }
        refresh = true;
        list = load();
      }
    } catch { setIssue("storage"); }
    finally {
      running.current = false;
      if (refresh && navigator.onLine) router.refresh();
    }
  },[actor,load,preview,router]);

  const hasRetry = pending.some(c => !c.conflict);
  useEffect(() => {
    function network() { setOnline(navigator.onLine); void sync(); }
    function storage(e:StorageEvent) {
      if (!e.key || e.key.startsWith(prefix(actor))) {
        network();
        if (!e.newValue && navigator.onLine) router.refresh();
      }
    }
    network();
    const timer = window.setInterval(() => {
      if (!document.hidden && navigator.onLine && hasRetry) void sync();
    },15000);
    window.addEventListener("online",network);
    window.addEventListener("offline",network);
    window.addEventListener("storage",storage);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online",network);
      window.removeEventListener("offline",network);
      window.removeEventListener("storage",storage);
    };
  },[actor,sync,router,hasRetry]);

  // Check a small digest on return to the field and while the sheet is in use.
  // Refresh the full page data only when something changed.
  useEffect(() => {
    if (!active || !revision || preview) return;
    const controller = new AbortController();
    let busy = false;
    async function check() {
      if (document.hidden || running.current || busy || !navigator.onLine) return;
      busy = true;
      try {
        const r = await fetch("/api/harvest/revision?date="+date,{cache:"no-store",signal:controller.signal});
        if (!r.ok || r.redirected) throw new Error();
        const value = await r.json();
        if (typeof value.revision !== "string") throw new Error();
        if (value.revision !== revision) router.refresh();
        setIssue(old => old === "stale" ? null : old);
      } catch { if (!controller.signal.aborted) setIssue(old => old ?? "stale"); }
      finally { busy = false; }
    }
    const timer = setInterval(check,25000);
    document.addEventListener("visibilitychange",check);
    window.addEventListener("online",check);
    return () => {
      controller.abort(); clearInterval(timer);
      document.removeEventListener("visibilitychange",check);
      window.removeEventListener("online",check);
    };
  },[date,revision,active,preview,router]);

  const changes = useMemo(() => [...accepted,...pending.filter(c => !c.conflict)]
    .filter(c => c.actor===actor && c.date===date), [accepted,pending,date,actor]);
  const display = useMemo(() => showChanges(categories,changes), [categories,changes]);
  const toggle = useCallback((row:HarvestGridRow, checked:boolean) => {
    const lines = changedPortions(row,checked);
    if (!lines.length || !actor) return;
    try {
      const time = Math.max(Date.now(),lastTime.current+1);
      lastTime.current = time;
      const c:Pending = {actor,date,lines,stage:"pick",checked,token:crypto.randomUUID(),time};
      if (preview) {
        setAccepted(old => [...old,c]);
        for (const l of lines) {
          const orderId = orderRef.current?.[l.id];
          if (orderId) announcePickChange({orderId,lineId:l.id,delta:checked?1:-1,shorted:false});
        }
        return;
      }
      localStorage.setItem(storageKey(c),JSON.stringify(c));
      load();
      void sync();
    } catch { setIssue("storage"); }
  },[actor,date,preview,load,sync]);

  // The small checkbox next to a shortage editor must go through the same
  // versioned queue as the large check, including in airplane mode.
  useEffect(() => {
    if (!lineOrders) return;
    function handle(event:Event) {
      const id = (event as CustomEvent<string>).detail;
      const row = display.flatMap(g => g.rows).find(r => r.lineIds.includes(id));
      const line = row?.lineStates?.find(l => l.id === id);
      if (!line || !row || !line.editable || line.shorted) return;
      toggle({...row,lineIds:[id],lineStates:[line]},!line.picked);
    }
    window.addEventListener("pf:pick-line",handle);
    return () => window.removeEventListener("pf:pick-line",handle);
  },[display,toggle,lineOrders]);

  useEffect(() => {
    if (!lineOrders) return;
    const states = Object.fromEntries(display.flatMap(g => g.rows.flatMap(row =>
      row.lineStates?.map(l => [l.id,l.picked]) ?? [])));
    window.dispatchEvent(new CustomEvent("pf:display-checks",{detail:states}));
  },[display,lineOrders]);

  function clearUnreadable() {
    try {
      for (const key of badKeys) if (key.startsWith(prefix(actor))) localStorage.removeItem(key);
      load();
    } catch { setIssue("storage"); }
  }
  function discard(c:Pending) {
    try { localStorage.removeItem(storageKey(c)); load(); router.refresh(); }
    catch { setIssue("storage"); }
  }
  function retry() { void sync(); if (navigator.onLine) router.refresh(); }

  const review = (c:Pending) => {
    const ids = new Set(c.lines.map(l => l.id));
    return display.flatMap(g => g.rows.filter(row => row.lineIds.some(id => ids.has(id)))
      .map(row => [row.name,row.sizeLabel,row.varietyKey,row.colorKey,row.unit].filter(Boolean).join(" · "))).join(", ");
  };
  return {display,toggle,changes, pending,online,preview,issue,changed,discard,retry,badKeys,clearUnreadable,review,date,admin:!!lineOrders,seen:() => setChanged(false)};
}

export function FieldSync({sheet,es=false}:{sheet:ReturnType<typeof useFieldSheet>;es?:boolean}) {
  const {pending,issue,changed,online,preview} = sheet;
  const conflicts = pending.filter(c => c.conflict);
  const waiting = pending.length - conflicts.length;
  if (preview) return <p className="rounded-xl bg-sky-50 text-sky-950 px-3 py-2 text-sm print:hidden">
    {es ? "Vista previa. Las marcas son de práctica y se borran al recargar." : "Preview only. Checks are for practice and reset on reload."}
  </p>;
  if (!pending.length && !sheet.badKeys.length && online && !issue && !changed) return null;
  return <aside className="border border-amber-300 bg-amber-50 rounded-xl p-3 text-sm text-amber-950 space-y-1 print:hidden" aria-live="polite">
    {!online && <strong>{es ? "Sin conexión. Mantén la lista abierta." : "Offline. Keep this sheet open."}</strong>}
    {waiting>0 && <p>{waiting} {es ? "cambios en este dispositivo. Se enviarán al volver la conexión." : "changes saved on this device. They sync when connected."}</p>}
    {issue==="storage" && <strong role="alert">{es ? "No se pudo guardar en el dispositivo. Revisa el almacenamiento." : "Could not save on this device. Check browser storage."}</strong>}
    {issue==="login" && <p>{es ? "Inicia sesión con la misma cuenta para sincronizar." : "Sign in with the same account to sync."}</p>}
    {issue==="retry" && <p>{es ? "Se intentará guardar de nuevo." : "Waiting for confirmation. Retrying automatically."}</p>}
    {issue==="stale" && <p>{es ? "No se pudo verificar el pedido actual." : "Could not check for new orders."}</p>}
    {changed && <div className="flex justify-between items-center gap-2">
      <span>{es ? "Lista actualizada. Revisa las cantidades pendientes." : "Sheet updated. Check the remaining quantities."}</span>
      <button className="underline min-h-11 px-2" type="button" onClick={sheet.seen}>{es ? "Listo" : "OK"}</button>
    </div>}
    {sheet.badKeys.length>0 && <div role="alert">
      <p>{es ? "Hay marcas dañadas. Verifica la lista." : "Some device checks could not be read. Verify your sheet."}</p>
      <button type="button" className="min-h-11 underline" onClick={sheet.clearUnreadable}>{es ? "Descartar solo las marcas dañadas" : "Discard unreadable checks only"}</button>
    </div>}
    {conflicts.map(c => <div key={c.token} role="alert" className="border-t border-amber-200 pt-2">
      <strong>{c.date} · {es ? "El pedido cambió. No se aplicó esta marca." : "Order changed. This check was not applied."}</strong>
      {sheet.date === c.date ? <p>{sheet.review(c)}</p> : <a className="block py-3 underline" href={sheet.admin ? "/admin/orders/"+c.date : "/harvest?tab=harvest&date="+c.date}>{es ? "Abrir el día" : "Open affected day"}</a>}
      <p>{es ? "Revisa las cantidades y marca de nuevo si hace falta." : "Review the quantities and check again if needed."}</p>
      <button className="min-h-11 underline" type="button" onClick={() => sheet.discard(c)}>{es ? "Descartar marca anterior" : "Discard old check"}</button>
    </div>)}
    {online && (issue || waiting>0) && <button type="button" className="min-h-11 underline" onClick={sheet.retry}>{es ? "Actualizar" : "Refresh now"}</button>}
  </aside>;
}
