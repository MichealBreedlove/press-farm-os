"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export interface ItemOption {
  id: string;
  name: string;
  category: string;
  unit_type: string; // comma-separated unit codes (e.g. "sm,lg")
  default_price: number | null;
  unit_prices: Record<string, number> | null;
}

interface Props {
  orderId: string;
  allItems: ItemOption[];
  destinations?: {id:string; name:string}[];
  onPractice?: (order:string, item:ItemOption, qty:number, unit:string) => void;
  onAdded?: () => void;
  blocked?: boolean;
}

/** Delivery-only addition. A lost response can be retried with the same token. */
export function AddExtraRow({ orderId:single, allItems, destinations, onPractice, onAdded, blocked }: Props) {
  const kitchenInput = useId();
  const [choice, setChoice] = useState("");
  const orderId = destinations ? choice : single;
  const kitchen = destinations?.find(d => d.id === choice)?.name;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ItemOption | null>(null);
  const [unit, setUnit] = useState("");
  const [quantity, setQuantity] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmation) return;
    const timeout = window.setTimeout(() => setConfirmation(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [confirmation]);

  const filtered = useMemo(() => {
    if (!search.trim()) return allItems.slice(0, 12);
    const q = search.toLowerCase().trim();
    return allItems.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 12);
  }, [search, allItems]);

  function pick(item: ItemOption) {
    setConfirmation(null);
    setSelected(item);
    // Default to the item's first declared unit, fallback to "ea"
    const firstUnit = (item.unit_type || "ea").toLowerCase().split(",").map((u) => u.trim()).filter(Boolean)[0];
    setUnit(firstUnit ?? "ea");
    setSearch("");
  }

  // Retry the same submission after a lost response. A new addition gets a new ID.
  const attempt = useRef<{ key: string; id: string } | null>(null);

  function reset() {
    attempt.current = null;
    setSelected(null);
    setUnit("");
    setQuantity("");
    setError(null);
  }

  async function handleSubmit() {
    if (!selected || submitting || blocked || !orderId || (destinations && !kitchen)) return;
    if (!onPractice && !navigator.onLine) {
      setError("Offline. Keep this page open and tap Add to Delivery when you reconnect.");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 10_000) {
      setError("Enter a quantity greater than 0 and no more than 10,000.");
      return;
    }
    const message = `Added ${qty} ${unit.toUpperCase()} of ${selected.name}${kitchen ? " for " + kitchen : ""}`;
    if (onPractice) {
      onPractice(orderId, selected, qty, unit);
      setConfirmation(message);
      reset(); setOpen(false); onAdded?.();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const key = JSON.stringify([orderId, selected.id, qty, unit]);
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      const res = await fetch(`/api/orders/${orderId}/extras`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: selected.id, quantity: qty, unit, request_id: attempt.current.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(res.status === 409 ? "This delivery changed or another save is in progress. Refresh to check the list." : "Could not add this extra. Check the item, quantity and unit.");
        return;
      }
      if (res.redirected || !json?.line?.id) throw new Error();
      setConfirmation(message);
      reset(); setOpen(false); onAdded?.();
      router.refresh();
    } catch {
      setError("Could not confirm this extra. Reconnect and retry here with the same quantity to avoid a duplicate.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return <>
      {confirmation && <p role="status" className="rounded-lg bg-farm-green/10 px-3 py-2 text-sm font-semibold text-farm-green">{confirmation}</p>}
      <button
        type="button" disabled={blocked}
        onClick={() => {setConfirmation(null); setSearch(""); setChoice(destinations?.length === 1 ? destinations[0].id : ""); setOpen(true);}}
        className="w-full min-h-11 rounded-xl bg-farm-green text-sm font-semibold text-white disabled:opacity-50 hover:bg-farm-green-dark transition-colors flex items-center justify-center gap-1.5"
      >
        <span className="text-base leading-none">+</span>
        {destinations ? "Add extra" : "Add Extra Item"}
      </button>
    </>;
  }

  // Item NOT yet picked: search + pick
  if (!selected) {
    return (
      <div className="mt-2 bg-pf-master-blue/[0.04] border border-pf-master-blue/20 rounded-xl p-3 space-y-2">
        <div className="flex items-baseline justify-between">
          <p className="text-sm font-semibold text-farm-dark">Add an extra item</p>
          <button
            type="button"
            onClick={() => { setOpen(false); setConfirmation(null); reset(); }}
            className="text-xs text-farm-muted hover:text-farm-dark"
          >
            Cancel
          </button>
        </div>
        {destinations && <div>
          <label htmlFor={kitchenInput} className="block text-sm font-medium">Kitchen</label>
          <select id={kitchenInput} value={kitchen ? choice : ""} onChange={e => {setChoice(e.target.value); setSearch(""); reset();}}
            className="mt-1 block min-h-11 w-full rounded-lg border bg-white px-2 text-base">
            <option value="">Choose a kitchen</option>
            {destinations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>}
        {(!destinations || kitchen) && <>
        <input
          aria-label="Search extra items"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search items…"
          autoFocus={!destinations}
          className="w-full text-sm border border-farm-dark/10 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-pf-master-blue"
        />
        <div className="max-h-64 overflow-y-auto rounded-lg border border-farm-dark/5 bg-white divide-y divide-farm-dark/5">
          {filtered.length === 0 && (
            <p className="px-3 py-4 text-xs text-farm-muted text-center">No items match.</p>
          )}
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => pick(item)}
              className="w-full px-3 py-2 text-left text-sm text-farm-dark hover:bg-farm-cream/40 min-h-[40px] flex items-center justify-between gap-2"
            >
              <span className="truncate">{item.name}</span>
              <span className="text-[10px] text-farm-muted uppercase tracking-wider flex-shrink-0">
                {(item.unit_type || "ea").split(",").map((u) => u.trim().toUpperCase()).join(" · ")}
              </span>
            </button>
          ))}
        </div>
        </>}
      </div>
    );
  }

  // Item picked: enter qty + unit + submit
  const availableUnits = (selected.unit_type || "ea").toLowerCase().split(",").map((u) => u.trim()).filter(Boolean);

  return (
    <div className="mt-2 bg-pf-master-blue/[0.04] border border-pf-master-blue/20 rounded-xl p-3 space-y-3">
      <div className="flex items-baseline justify-between">
        <div>
          <p className="text-xs text-pf-master-blue font-semibold uppercase tracking-wider">Adding {kitchen && "for " + kitchen}</p>
          <p className="text-sm font-semibold text-farm-dark mt-0.5">{selected.name}</p>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={reset}
          className="text-xs text-farm-muted hover:text-farm-dark"
        >
          Change
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-1">
          <label htmlFor={`admin-extra-${orderId}`} className="block text-[10px] text-farm-muted uppercase tracking-wider mb-1">Qty</label>
          <input
            id={`admin-extra-${orderId}`}
            type="number"
            disabled={submitting}
            min="0"
            step="0.01"
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="0"
            className="w-full text-sm border border-farm-dark/10 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-pf-master-blue"
          />
        </div>
        <div className="col-span-2">
          <label className="block text-[10px] text-farm-muted uppercase tracking-wider mb-1">Unit</label>
          <div className="flex flex-wrap gap-1">
            {availableUnits.map((u) => (
              <button
                key={u}
                type="button"
                disabled={submitting}
                aria-pressed={unit === u}
                onClick={() => setUnit(u)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium min-h-0 transition-colors ${
                  unit === u
                    ? "bg-pf-master-blue text-white"
                    : "bg-white text-farm-dark/80 border border-farm-dark/10 hover:border-pf-master-blue/30"
                }`}
              >
                {u.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {destinations && !kitchen && <p role="alert">This kitchen is no longer available. Choose another kitchen.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      <div className="flex gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => {reset(); setOpen(false);}}
          className="flex-1 min-h-[40px] rounded-lg border border-farm-dark/10 text-sm font-medium text-farm-muted bg-white hover:bg-farm-cream/40"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || blocked || !quantity || (!!destinations && !kitchen)}
          className="flex-1 min-h-[40px] rounded-lg bg-pf-master-blue text-white text-sm font-semibold disabled:opacity-50 hover:bg-pf-master-blue/90"
        >
          {submitting ? "Adding…" : "Add to Delivery"}
        </button>
      </div>
    </div>
  );
}
