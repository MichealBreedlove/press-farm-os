"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Loader2 } from "lucide-react";
import { PLANT_FAMILIES, growingFromItem, growingGaps } from "@/lib/planting-calendar";
import type { GrowingDefaults, PlantingRow } from "@/lib/planting-calendar";
import { UNIT_TYPES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { CatalogItem } from "./types";

interface Props {
  /** Every planting on the calendar that is not cancelled. */
  plantings: PlantingRow[];
  items: CatalogItem[];
  /** The growing fields of an item as the server saved them. */
  onSaved: (itemId: string, growing: GrowingDefaults) => void;
}

type Draft = Record<"dtm" | "baby" | "weeks" | "picked" | "yield" | "unit" | "seedFt" | "seedCell" | "family", string>;

const text = (n: number | null) => (n === null ? "" : String(n));

function draftOf(item: CatalogItem): Draft {
  return {
    dtm: text(item.days_to_maturity),
    baby: text(item.days_to_maturity_baby),
    weeks: text(item.indoor_start_weeks),
    picked: text(item.harvest_window_days),
    yield: text(item.yield_per_row_ft),
    unit: item.yield_unit ?? "",
    seedFt: text(item.seeds_per_row_ft),
    seedCell: text(item.seeds_per_cell),
    family: item.plant_family ?? "",
  };
}

/**
 * Growing defaults check (build 4): the crops on the calendar — and the ones
 * the nightly job sows — with what their catalog entry is still missing, and
 * the numbers editable in place. Nothing is filled in for you: an empty box
 * is a number the farm has not written down yet.
 */
export function GrowingCheck({ plantings, items, onSaved }: Props) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { crops, unlinked } = useMemo(() => {
    const active = plantings.filter((p) => p.status !== "terminated");
    const onCalendar = new Set(active.flatMap((p) => (p.item_id ? [p.item_id] : [])));
    const crops = items
      .filter((i) => onCalendar.has(i.id) || i.recurring_sow_active)
      .map((item) => ({ item, gaps: growingGaps(item) }))
      .sort((a, b) => Number(b.gaps.some((g) => g.doubtful)) - Number(a.gaps.some((g) => g.doubtful)) || b.gaps.length - a.gaps.length || a.item.name.localeCompare(b.item.name));
    const unlinked = Array.from(new Set(active.filter((p) => !p.item_id).map((p) => p.crop_name.trim()))).sort();
    return { crops, unlinked };
  }, [plantings, items]);

  const incomplete = crops.filter((c) => c.gaps.length > 0).length;
  if (crops.length === 0 && unlinked.length === 0) return null;

  function startEdit(item: CatalogItem) {
    setEditing(item.id);
    setDraft(draftOf(item));
    setError(null);
  }

  async function save(item: CatalogItem) {
    if (!draft) return;
    setBusy(true);
    setError(null);
    const num = (v: string) => (v.trim() === "" ? null : Number(v));
    const units = (item.unit_type ?? "").split(",").map((u) => u.trim()).filter(Boolean);
    const body = {
      days_to_maturity: num(draft.dtm),
      days_to_maturity_baby: num(draft.baby),
      indoor_start_weeks: num(draft.weeks),
      harvest_window_days: num(draft.picked),
      yield_per_row_ft: num(draft.yield),
      yield_unit: num(draft.yield) ? draft.unit || units[0] || null : null,
      seeds_per_row_ft: num(draft.seedFt),
      seeds_per_cell: num(draft.seedCell),
      plant_family: draft.family || null,
    };
    try {
      const res = await fetch(`/api/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || !json.item?.id) throw new Error(json.error ?? "That didn't save. Sign in again if this keeps happening.");
      onSaved(item.id, growingFromItem({ ...body, sow_method: item.sow_method, standard_tasks: item.standard_tasks }));
      setEditing(null);
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the numbers.");
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof Draft, label: string, placeholder: string, id: string) => (
    <div>
      <label className="form-label" htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={draft?.[key] ?? ""}
        onChange={(e) => setDraft((d) => (d ? { ...d, [key]: e.target.value } : d))}
        placeholder={placeholder}
        className="input-field"
      />
    </div>
  );

  return (
    <section className="print-hide bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden" aria-label="Growing defaults">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-farm-cream/40"
      >
        <span>
          <span className="block text-sm font-medium text-farm-dark">Growing defaults</span>
          <span className={cn("block text-[11px] mt-0.5", incomplete > 0 ? "text-amber-800" : "text-farm-muted")}>
            {incomplete > 0
              ? `${incomplete} of ${crops.length} crop${crops.length === 1 ? "" : "s"} on the calendar ${incomplete === 1 ? "is" : "are"} missing numbers`
              : `${crops.length} crop${crops.length === 1 ? "" : "s"} on the calendar, all filled in`}
          </span>
        </span>
        <ChevronDown className={cn("w-4 h-4 text-farm-muted flex-shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div className="border-t border-farm-dark/5">
          <p className="px-4 py-3 text-[11px] text-farm-muted leading-snug">
            A new planting starts from its crop&apos;s numbers here. An empty box is a number nobody has written down yet;
            the calendar then falls back to 45 days to first harvest and a 30-day harvest, and leaves yield out.
          </p>
          <ul className="divide-y divide-farm-dark/5 border-t border-farm-dark/5">
            {crops.map(({ item, gaps }) => {
              const units = (item.unit_type ?? "").split(",").map((u) => u.trim()).filter(Boolean);
              const isOpen = editing === item.id && draft;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-expanded={!!isOpen}
                    onClick={() => (isOpen ? setEditing(null) : startEdit(item))}
                    className="w-full min-h-[44px] px-4 py-3 text-left hover:bg-farm-cream/40"
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="text-sm font-medium text-farm-dark break-words">{item.name}</span>
                      <span className="text-[11px] text-farm-muted whitespace-nowrap">
                        {item.days_to_maturity ? `${item.days_to_maturity} days` : "no days yet"}
                      </span>
                    </span>
                    {gaps.length > 0 ? (
                      <span className="mt-1 flex flex-wrap gap-1.5">
                        {gaps.map((g) => (
                          <span
                            key={`${g.field}-${g.label}`}
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[11px] border",
                              g.doubtful ? "border-red-200 bg-red-50 text-red-700" : "border-amber-700/15 bg-amber-50 text-amber-800",
                            )}
                          >
                            {g.doubtful ? `${g.label} — check` : g.label}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="block mt-0.5 text-[11px] text-farm-green">Filled in</span>
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 space-y-3 bg-farm-cream/30">
                      <div className="grid grid-cols-2 gap-3 pt-3">
                        {field("dtm", "Days to maturity", "full size", `gc-dtm-${item.id}`)}
                        {field("baby", "Days, baby size", "optional", `gc-baby-${item.id}`)}
                        {field("weeks", "Weeks in trays", "tray starts", `gc-weeks-${item.id}`)}
                        {field("picked", "Picked for (days)", "days", `gc-picked-${item.id}`)}
                        {field("yield", "Yield per row ft", "over the harvest", `gc-yield-${item.id}`)}
                        <div>
                          <label className="form-label" htmlFor={`gc-unit-${item.id}`}>Counted in</label>
                          <select
                            id={`gc-unit-${item.id}`}
                            value={draft.unit || units[0] || ""}
                            onChange={(e) => setDraft((d) => (d ? { ...d, unit: e.target.value } : d))}
                            className="input-field"
                          >
                            {Array.from(new Set([...units, ...(draft.unit ? [draft.unit] : [])])).map((u) => (
                              <option key={u} value={u}>{UNIT_TYPES.find((t) => t.value === u)?.label ?? u}</option>
                            ))}
                          </select>
                        </div>
                        {field("seedFt", "Seeds per row ft", "direct sown", `gc-seedft-${item.id}`)}
                        {field("seedCell", "Seeds per cell", "tray starts", `gc-seedcell-${item.id}`)}
                      </div>
                      <div>
                        <label className="form-label" htmlFor={`gc-family-${item.id}`}>Plant family</label>
                        <select
                          id={`gc-family-${item.id}`}
                          value={draft.family}
                          onChange={(e) => setDraft((d) => (d ? { ...d, family: e.target.value } : d))}
                          className="input-field"
                        >
                          <option value="">Not set</option>
                          {PLANT_FAMILIES.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                              {f.examples ? ` (${f.examples})` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                      {error && (
                        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                          {error}
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <Link href={`/admin/items/${item.id}`} className="text-xs text-farm-green hover:underline min-h-[44px] inline-flex items-center">
                          Standard jobs and the rest
                        </Link>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => setEditing(null)} className="btn-ghost min-h-[44px]">
                            Cancel
                          </button>
                          <button type="button" onClick={() => save(item)} disabled={busy} className="btn-primary inline-flex items-center gap-2">
                            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {unlinked.length > 0 && (
            <p className="px-4 py-3 text-[11px] text-farm-muted leading-snug border-t border-farm-dark/5">
              Not tied to a catalog item, so there are no numbers to start from: {unlinked.join(", ")}. Open the planting
              and pick the crop from the list to tie it.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
