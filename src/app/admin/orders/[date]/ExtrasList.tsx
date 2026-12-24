"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Extra {
  id: string;
  itemName: string;
  quantity: number;
  unit: string;
  locked: boolean;
  version: string | null;
}

interface Props {
  orderId: string;
  extras: Extra[];
  readOnly?: boolean;
}

export function RemoveExtra({orderId,extra,readOnly,onPractice}:{
  orderId:string; extra:Extra; readOnly?:boolean; onPractice?:(id:string)=>void;
}) {
  const router = useRouter();
  const [removing, setRemoving] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  async function handleRemove(extra: Extra) {
    if (readOnly || extra.locked || removing) return;
    if (onPractice) { onPractice(extra.id); return; }
    if (!navigator.onLine) {
      setError("Offline. Reconnect and refresh before removing an extra.");
      return;
    }
    setRemoving(extra.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/orders/${orderId}/extras?lineId=${encodeURIComponent(extra.id)}&version=${encodeURIComponent(extra.version ?? "initial")}`,
        { method: "DELETE", signal: AbortSignal.timeout(15000) },
      );
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json?.error || "Could not remove this extra. Refresh the list and try again.");
        if ([404, 409].includes(res.status)) router.refresh();
        return;
      }
      if (res.redirected || (await res.json())?.deleted !== true) throw new Error();
      router.refresh();
    } catch {
      setError("Could not confirm removal. Reconnect and refresh the list before trying again.");
    } finally {
      setRemoving(null);
    }
  }


  if (readOnly || extra.locked) return null;
  return <>
    <button type="button" onClick={() => handleRemove(extra)} disabled={!!removing}
      aria-label={"Remove "+extra.itemName} className="min-h-11 px-1 text-xs font-semibold text-red-800 underline">
      {removing ? "Removing…" : "Remove extra"}
    </button>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </>;
}

export function ExtrasList({orderId,extras,readOnly}:Props) {
  return <ul>{extras.map(extra => <li key={extra.id}>
    {extra.itemName} · {extra.quantity} {extra.unit}
    <RemoveExtra orderId={orderId} extra={extra} readOnly={readOnly}/>
  </li>)}</ul>;
}
