"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Plus, X } from "lucide-react";
import { formatSizeLabel } from "@/lib/leaf-sizes";

export interface EditorLine {
  id: string;
  itemName: string;
  note?: string | null;
  category: string;
  unit: string;
  sizeLabel: string | null;
  /** The item's full size list (empty = the item has no sizes). */
  sizeOptions: string[];
  isEvent: boolean;
  quantity: number;
}

export interface CatalogItem {
  id: string;
  name: string;
  category: string;
  unit_type: string; // comma-separated unit codes
  sizes: string[];
  default_price: number | null;
  unit_prices: Record<string, number> | null;
}

export interface DeliveryDateOption {
  date: string;
  label: string;
  orderingOpen: boolean;
}

interface NewLine {
  tempId: string;
  item: CatalogItem;
  unit: string;
  size: string | null;
  quantity: string;
}

/** Size chips — tap a size to pick it, tap it again to clear. */
function SizeChips({
  options,
  value,
  category,
  onChange,
}: {
  options: string[];
  value: string | null;
  category: string;
  onChange: (size: string | null) => void;
}) {
  // A size saved on the line that is no longer on the item's list still shows.
  const all = value && !options.includes(value) ? [value, ...options] : options;
  if (all.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-farm-muted">
        Size
      </span>
      {all.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={value === s}
          onClick={() => onChange(value === s ? null : s)}
          className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium min-h-0 transition-colors ${
            value === s
              ? "bg-pf-master-blue text-white"
              : "bg-white text-farm-dark/80 border border-farm-dark/10"
          }`}
        >
          {formatSizeLabel(s, category)}
        </button>
      ))}
    </div>
  );
}

interface Props {
  orderId: string;
  isEventOrder: boolean;
  snapshot: {
    date: string;
    revision: string | null;
    status: string;
    notes: string | null;
    lines: Record<string, [number, string | null]>;
  };
  /** The date segment in the URL we came from (for the back link). */
  sourceDate: string;
  restaurantName: string;
  currentDate: string;
  initialNotes: string;
  initialLines: EditorLine[];
  catalog: CatalogItem[];
  deliveryDates: DeliveryDateOption[];
}

/**
 * Admin full order editor — change the delivery date, edit/remove existing
 * lines, add catalog items, and edit notes. Posts the whole desired state to
 * PUT /api/orders/[orderId]/edit, which handles the date move (merging into an
 * existing order on the target date if one exists) and availability re-pointing.
 */
export function AdminOrderEditor({
  orderId,
  snapshot,
  isEventOrder,
  sourceDate,
  restaurantName,
  currentDate,
  initialNotes,
  initialLines,
  catalog,
  deliveryDates,
}: Props) {
  const router = useRouter();
  // Keep the revision that actually initialized the form, even on a router refresh.
  const [expected] = useState(snapshot);
  const [deliveryDate, setDeliveryDate] = useState(currentDate);
  const [notes, setNotes] = useState(initialNotes);
  const [lines, setLines] = useState<EditorLine[]>(initialLines);
  const [newLines, setNewLines] = useState<NewLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add-item picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");

  const dateChanged = deliveryDate !== currentDate;

  const filtered = useMemo(() => {
    if (!search.trim()) return catalog.slice(0, 12);
    const q = search.toLowerCase().trim();
    return catalog.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 12);
  }, [search, catalog]);

  function setLineQty(id: string, value: string) {
    const qty = value === "" ? 0 : parseFloat(value);
    setLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, quantity: Number.isFinite(qty) ? qty : 0 } : l)),
    );
  }

  function setLineSize(id: string, size: string | null) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, sizeLabel: size } : l)));
  }

  function removeLine(id: string) {
    setLines((prev) => prev.filter((l) => l.id !== id));
  }

  function addCatalogItem(item: CatalogItem) {
    const firstUnit = item.unit_type.split(",").map((u) => u.trim()).filter(Boolean)[0] ?? "ea";
    setNewLines((prev) => [
      ...prev,
      { tempId: `${item.id}-${Date.now()}`, item, unit: firstUnit, size: null, quantity: "1" },
    ]);
    setSearch("");
    setPickerOpen(false);
  }

  function setNewLineField(tempId: string, patch: Partial<NewLine>) {
    setNewLines((prev) => prev.map((nl) => (nl.tempId === tempId ? { ...nl, ...patch } : nl)));
  }

  function removeNewLine(tempId: string) {
    setNewLines((prev) => prev.filter((nl) => nl.tempId !== tempId));
  }

  async function handleSave() {
    setError(null);

    const kept_lines = lines
      .filter((l) => l.quantity > 0)
      .map((l) => ({ id: l.id, quantity_requested: l.quantity, size_label: l.sizeLabel }));

    const new_lines = newLines
      .map((nl) => ({
        item_id: nl.item.id,
        unit_type: nl.unit,
        size_label: nl.size,
        quantity_requested: nl.quantity === "" ? 0 : parseFloat(nl.quantity),
      }))
      .filter((nl) => Number.isFinite(nl.quantity_requested) && nl.quantity_requested > 0);

    if (kept_lines.length !== lines.length || new_lines.length !== newLines.length) {
      setError("Enter a positive quantity for each line or use the trash icon to remove it.");
      return;
    }
    if (kept_lines.length === 0 && new_lines.length === 0) {
      setError("An order needs at least one item. To clear it, delete the order instead.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/edit`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          delivery_date: deliveryDate,
          freeform_notes: notes.trim() || null,
          kept_lines,
          expected,
          new_lines,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to save order");
      // The order may have moved (and merged) — land on the target date's detail.
      const landedDate = json.data?.delivery_date ?? deliveryDate;
      // Load a fresh copy and keep Back from reopening the pre-save editor.
      window.location.replace(`/admin/orders/${encodeURIComponent(landedDate)}`);
    } catch (err: any) {
      setError(err.message ?? "Failed to save order");
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Delivery date */}
      <section className="card p-4 space-y-2">
        <label className="block text-xs font-semibold uppercase tracking-wider text-farm-muted">
          Delivery date
        </label>
        <select
          value={deliveryDate}
          onChange={(e) => setDeliveryDate(e.target.value)}
          className="w-full min-h-[44px] text-sm border border-farm-dark/15 rounded-lg px-3 bg-white focus:outline-none focus:ring-2 focus:ring-pf-master-blue"
        >
          {deliveryDates.map((d) => (
            <option key={d.date} value={d.date}>
              {d.label}
              {!d.orderingOpen ? " (ordering closed)" : ""}
            </option>
          ))}
        </select>
        {dateChanged && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 leading-relaxed">
            {isEventOrder ? "This event stays separate from other orders on the new date."
              : `If ${restaurantName} already has a regular order on this day, matching quantities will be added together.`}
          </p>
        )}
      </section>

      {/* Existing lines */}
      <section className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-farm-dark/5">
          <h2 className="text-sm font-semibold text-farm-dark">Items</h2>
        </div>
        {lines.length === 0 && newLines.length === 0 && (
          <p className="px-4 py-6 text-sm text-farm-muted text-center">
            No items. Add at least one below.
          </p>
        )}
        <div className="divide-y divide-farm-dark/5">
          {lines.map((l) => (
            <div key={l.id} className="px-4 py-3 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-farm-dark truncate">
                  {l.itemName}
                  {l.isEvent && (
                    <span className="ml-1.5 text-[10px] font-medium text-pf-master-violet uppercase tracking-wider">
                      Events
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-farm-muted uppercase tracking-wider">
                  {l.unit || "—"}
                </p>
                {l.note && <p className="text-xs text-farm-muted break-words">{l.note}</p>}
                <SizeChips
                  options={l.sizeOptions}
                  value={l.sizeLabel}
                  category={l.category}
                  onChange={(size) => setLineSize(l.id, size)}
                />
              </div>
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={l.quantity}
                onChange={(e) => setLineQty(l.id, e.target.value)}
                className="w-20 text-sm text-right border border-farm-dark/15 rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-pf-master-blue"
              />
              <button
                type="button"
                onClick={() => removeLine(l.id)}
                aria-label={`Remove ${l.itemName}`}
                className="text-red-500 hover:text-red-700 p-1.5 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}

          {/* Newly added (not yet saved) lines */}
          {newLines.map((nl) => {
            const units = nl.item.unit_type.split(",").map((u) => u.trim()).filter(Boolean);
            return (
              <div key={nl.tempId} className="px-4 py-3 bg-pf-master-blue/[0.04] flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-farm-dark truncate">
                    {nl.item.name}
                    <span className="ml-1.5 text-[10px] font-medium text-pf-master-blue uppercase tracking-wider">
                      New
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {(units.length > 0 ? units : ["ea"]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setNewLineField(nl.tempId, { unit: u })}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium min-h-0 transition-colors ${
                          nl.unit === u
                            ? "bg-pf-master-blue text-white"
                            : "bg-white text-farm-dark/80 border border-farm-dark/10"
                        }`}
                      >
                        {u.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <SizeChips
                    options={nl.item.sizes}
                    value={nl.size}
                    category={nl.item.category}
                    onChange={(size) => setNewLineField(nl.tempId, { size })}
                  />
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={nl.quantity}
                  onChange={(e) => setNewLineField(nl.tempId, { quantity: e.target.value })}
                  className="w-20 text-sm text-right border border-farm-dark/15 rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-pf-master-blue"
                />
                <button
                  type="button"
                  onClick={() => removeNewLine(nl.tempId)}
                  aria-label={`Remove ${nl.item.name}`}
                  className="text-red-500 hover:text-red-700 p-1.5 min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Add item */}
        <div className="px-4 py-3 border-t border-farm-dark/5">
          {!pickerOpen ? (
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="w-full min-h-[44px] rounded-xl border border-dashed border-pf-master-blue/30 text-sm font-medium text-pf-master-blue bg-white hover:bg-pf-master-blue/[0.04] transition-colors flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Add item
            </button>
          ) : (
            <div className="bg-pf-master-blue/[0.04] border border-pf-master-blue/20 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-farm-dark">Add an item</p>
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    setSearch("");
                  }}
                  className="text-xs text-farm-muted hover:text-farm-dark"
                >
                  Cancel
                </button>
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search items…"
                autoFocus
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
                    onClick={() => addCatalogItem(item)}
                    className="w-full px-3 py-2 text-left text-sm text-farm-dark hover:bg-farm-cream/40 min-h-[40px] flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{item.name}</span>
                    <span className="text-[10px] text-farm-muted uppercase tracking-wider flex-shrink-0">
                      {item.unit_type
                        .split(",")
                        .map((u) => u.trim().toUpperCase())
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Notes */}
      <section className="card p-4 space-y-2">
        <label className="block text-xs font-semibold uppercase tracking-wider text-farm-muted">
          Notes
        </label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="Order notes…"
          className="w-full text-sm border border-farm-dark/15 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-pf-master-blue resize-y"
        />
      </section>

      {error && <p className="text-sm text-red-700">{error}</p>}

      {/* Sticky save bar — sits just above the admin bottom-nav (h-16 + safe area). */}
      <div
        className="fixed left-0 right-0 bg-white/95 backdrop-blur border-t border-farm-dark/10 px-4 py-3 z-40"
        style={{ bottom: "calc(4rem + env(safe-area-inset-bottom))" }}
      >
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push(`/admin/orders/${sourceDate}`)}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-farm-muted border border-farm-dark/10 bg-white hover:bg-farm-cream/40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex-1 min-h-[44px] rounded-xl bg-pf-master-blue text-white text-sm font-semibold disabled:opacity-50 hover:bg-pf-master-blue/90 transition-colors"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
