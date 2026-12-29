"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

const menus = [
  ["is_event_item", "Event"],
  ["is_press_bar_item", "Press Bar"],
  ["show_in_regular_menu", "Regular"],
] as const;
type Flag = (typeof menus)[number][0];
type Flags = Partial<Record<Flag,boolean | null>>;

export function MenuVisibility({item,onPractice}: {
  item: Flags & {id:string; name:string};
  onPractice?: (key:Flag,value:boolean)=>void;
}) {
  const router = useRouter();
  const [saving,setSaving] = useState<Flag | null>(null);
  const [refreshing,startRefresh] = useTransition();
  const [error,setError] = useState("");
  const active = (key:Flag) => key==="show_in_regular_menu" ? item[key] !== false : !!item[key];
  async function toggle(key:Flag) {
    if (saving || refreshing) return;
    const value = !active(key);
    if (onPractice) { onPractice(key,value); return; }
    setSaving(key);
    setError("");
    try {
      const res = await fetch("/api/items/"+item.id,{
        method:"PATCH", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({[key]:value}), signal:AbortSignal.timeout(15000),
      });
      if (!res.ok || res.redirected) throw new Error();
      const { item:updated } = await res.json();
      if (updated?.id !== item.id || updated[key] !== value) throw new Error();
    } catch {
      setError("Could not confirm the change. Check the menu settings before trying again.");
    } finally {
      setSaving(null);
      startRefresh(()=>router.refresh());
    }
  }
  return <div role="group" aria-label={"Menus for "+item.name} className="mt-1 flex flex-wrap gap-1">
    {menus.map(([key,label])=>{
      const enabled = saving === key ? !active(key) : active(key);
      return <button key={key} type="button" disabled={!!saving || refreshing} aria-pressed={enabled}
        aria-label={label+" for "+item.name} onClick={()=>void toggle(key)}
        className={"min-h-11 min-w-11 rounded-lg border px-2 text-xs font-semibold disabled:opacity-60 "+
          (enabled ? "border-farm-green bg-farm-green text-white" : "border-farm-dark/20 bg-white text-farm-muted")}>
        {saving===key ? "Saving…" : label}
      </button>;
    })}
    {error && <p role="alert" className="w-full text-sm text-red-800">{error}</p>}
  </div>;
}
