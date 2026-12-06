"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Loader2, Trash2, X } from "lucide-react";
import { LocationPicker } from "@/components/admin/tasks/LocationPicker";
import { TASK_PLACES, type TaskLocation, type TaskPlace } from "@/lib/tasks/location";
import {
  MILESTONE_META,
  QUANTITY_UNITS,
  QUANTITY_UNIT_LABELS,
  STATUS_CHOICES,
  STATUS_META,
  applyMilestone,
  diffDays,
  expandSuccession,
  isIsoDate,
  nextAction,
  plantingCategoryForItem,
  plantingLabel,
  replan,
} from "@/lib/planting-calendar";
import type { PlanDraft, PlanField, PlantingRow, PlantingStatus } from "@/lib/planting-calendar";
import { chipClass, monthDay, relativeDays, shortDate } from "./format";
import type { CatalogItem, SheetDefaults } from "./types";

interface Props {
  mode: "new" | "edit";
  /** The planting being edited, or the one a new planting is copied from. */
  planting: PlantingRow | null;
  defaults?: SheetDefaults;
  items: CatalogItem[];
  todayIso: string;
  /** False until migration 112 has run — the quadrant / rows fields are then left out. */
  locationReady: boolean;
  onClose: () => void;
  onSaved: (rows: PlantingRow[]) => void;
  onDeleted: (id: string) => void;
  onCopy: (planting: PlantingRow) => void;
}

interface FormState extends PlanDraft {
  crop_name: string;
  variety: string;
  item_id: string | null;
  category: string;
  termination_date: string;
  where: TaskLocation | null;
  area: string;
  quantity: string;
  quantity_unit: string;
  status: PlantingStatus;
  notes: string;
}

function blankForm(todayIso: string, defaults?: SheetDefaults): FormState {
  const base: FormState = {
    crop_name: "",
    variety: "",
    item_id: null,
    category: "other",
    sow_date: defaults?.sow_date ?? todayIso,
    transplant: false,
    trayDays: 28,
    daysToMaturity: 45,
    harvestDays: 30,
    transplant_date: null,
    harvest_start: null,
    harvest_end: null,
    termination_date: "",
    where: defaults?.location_quadrant
      ? { location_place: "farm", location_quadrant: defaults.location_quadrant, location_rows: defaults.location_rows ?? null }
      : null,
    area: "",
    quantity: "",
    quantity_unit: "rows",
    status: "planned",
    notes: "",
  };
  return { ...base, ...replan(base, "sow_date") };
}

function formFromPlanting(p: PlantingRow): FormState {
  const tray = !!(p.sow_date && p.transplant_date && p.sow_date < p.transplant_date);
  const sow = p.sow_date ?? p.transplant_date ?? "";
  const fieldDate = tray ? p.transplant_date : sow || null;
  const place = TASK_PLACES.includes(p.location_place as TaskPlace) ? (p.location_place as TaskPlace) : null;
  return {
    crop_name: p.crop_name,
    variety: p.variety ?? "",
    item_id: p.item_id,
    category: p.category ?? "other",
    sow_date: sow,
    transplant: tray,
    trayDays: tray ? diffDays(p.sow_date as string, p.transplant_date as string) : 28,
    daysToMaturity:
      fieldDate && p.harvest_start ? Math.max(1, diffDays(fieldDate, p.harvest_start)) : (p.days_to_maturity ?? 45),
    harvestDays: p.harvest_start && p.harvest_end ? Math.max(0, diffDays(p.harvest_start, p.harvest_end)) : 30,
    transplant_date: tray ? p.transplant_date : null,
    harvest_start: p.harvest_start,
    harvest_end: p.harvest_end,
    termination_date: p.termination_date ?? "",
    where:
      place || p.location_quadrant || p.location_rows
        ? { location_place: place, location_quadrant: p.location_quadrant, location_rows: p.location_rows }
        : null,
    area: p.location ?? "",
    quantity: p.quantity === null || p.quantity === undefined ? "" : String(p.quantity),
    quantity_unit: p.quantity_unit ?? "rows",
    status: (STATUS_CHOICES as string[]).includes(p.status ?? "") ? (p.status as PlantingStatus) : "planned",
    notes: p.notes ?? "",
  };
}

function toPayload(f: FormState, locationReady: boolean): Record<string, unknown> {
  const place = f.where?.location_place ?? null;
  const body: Record<string, unknown> = {
    crop_name: f.crop_name.trim(),
    variety: f.variety,
    item_id: f.item_id,
    category: f.category,
    planting_stock: f.transplant ? "transplants" : "seeds",
    growing_location: place === "press" || place === "understudy" ? "in_containers" : "in_ground",
    sow_date: f.sow_date || null,
    transplant_date: f.transplant ? f.transplant_date : null,
    harvest_start: f.harvest_start,
    harvest_end: f.harvest_end,
    termination_date: f.termination_date || null,
    days_to_maturity: f.daysToMaturity || null,
    quantity: f.quantity === "" ? null : Number(f.quantity),
    quantity_unit: f.quantity_unit,
    location: f.area,
    status: f.status,
    notes: f.notes,
  };
  if (locationReady) {
    body.location_place = place;
    body.location_quadrant = f.where?.location_quadrant ?? null;
    body.location_rows = f.where?.location_rows ?? null;
  }
  return body;
}

const NOT_SAVED = "That didn't save. Check your connection, or sign in again if this keeps happening.";
const sectionTitle = "text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold";

/**
 * Bottom sheet for adding or changing one planting. Dates work themselves
 * out from the sow date (`replan`), and stay editable by hand. A new planting
 * can repeat as a run of sowings; an existing one gets a one-tap "mark the
 * next step done".
 */
export function PlantingSheet({
  mode,
  planting,
  defaults,
  items,
  todayIso,
  locationReady,
  onClose,
  onSaved,
  onDeleted,
  onCopy,
}: Props) {
  const [form, setForm] = useState<FormState>(() =>
    planting ? { ...formFromPlanting(planting), ...(mode === "new" ? { status: "planned" as const } : {}) } : blankForm(todayIso, defaults),
  );
  const [repeatOn, setRepeatOn] = useState(false);
  const [repeatEvery, setRepeatEvery] = useState(14);
  const [repeatCount, setRepeatCount] = useState(4);
  const [doneOn, setDoneOn] = useState(todayIso);
  const [busy, setBusy] = useState<null | "save" | "delete" | "done">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  /** Change a field the dates depend on, then let the later dates follow. */
  const plan = (patch: Partial<PlanDraft>, changed: PlanField) =>
    setForm((f) => {
      const next = { ...f, ...patch };
      return { ...next, ...replan(next, changed) };
    });

  const pickedItem = form.item_id ? items.find((i) => i.id === form.item_id) : undefined;
  const suggestions = useMemo(() => {
    const q = form.crop_name.trim().toLowerCase();
    if (!q || (pickedItem && pickedItem.name.toLowerCase() === q)) return [];
    return items.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 6);
  }, [form.crop_name, items, pickedItem]);

  function pickItem(item: CatalogItem) {
    setForm((f) => {
      const next: FormState = {
        ...f,
        crop_name: item.name,
        item_id: item.id,
        category: plantingCategoryForItem(item.category),
      };
      // Only a brand-new planting takes the catalog's timing; an existing one keeps its dates.
      if (mode !== "new" || planting) return next;
      next.transplant = item.sow_method === "transplant";
      if (item.days_to_maturity && item.days_to_maturity > 0) next.daysToMaturity = item.days_to_maturity;
      if (item.indoor_start_weeks && item.indoor_start_weeks > 0) next.trayDays = item.indoor_start_weeks * 7;
      return { ...next, ...replan(next, "sow_date") };
    });
  }

  const repeatDates = useMemo(
    () =>
      repeatOn && isIsoDate(form.sow_date)
        ? expandSuccession({ sow_date: form.sow_date }, repeatEvery, repeatCount).map((r) => r.sow_date as string)
        : [],
    [repeatOn, form.sow_date, repeatEvery, repeatCount],
  );

  async function save() {
    if (!form.crop_name.trim()) {
      setError("Give the planting a crop name.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      const body = toPayload(form, locationReady);
      if (mode === "new" && repeatOn && repeatCount > 1) body.repeat = { everyDays: repeatEvery, count: repeatCount };
      const res = await fetch(mode === "edit" && planting ? `/api/plantings/${planting.id}` : "/api/plantings", {
        method: mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      const saved: PlantingRow[] = Array.isArray(json.data) ? json.data : json.data ? [json.data] : [];
      // A signed-out session answers 200 with the login page, not JSON — no rows means it did not save.
      if (!res.ok || saved.length === 0) throw new Error(json.error ?? NOT_SAVED);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the planting.");
      setBusy(null);
    }
  }

  async function markDone() {
    if (!planting || !next) return;
    setBusy("done");
    setError(null);
    try {
      const res = await fetch(`/api/plantings/${planting.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(applyMilestone(planting, next.kind, doneOn)),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data?.id) throw new Error(json.error ?? NOT_SAVED);
      onSaved([json.data]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that.");
      setBusy(null);
    }
  }

  async function remove() {
    if (!planting) return;
    if (!window.confirm(`Delete this planting of ${plantingLabel(planting)}? This can't be undone.`)) return;
    setBusy("delete");
    setError(null);
    try {
      const res = await fetch(`/api/plantings/${planting.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? "Couldn't delete the planting. Sign in again if this keeps happening.");
      onDeleted(planting.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete the planting.");
      setBusy(null);
    }
  }

  const next = mode === "edit" && planting ? nextAction(planting, todayIso) : null;
  const farmNoQuadrant = form.where?.location_place === "farm" && !form.where.location_quadrant;
  const title = mode === "edit" && planting ? plantingLabel(planting) : planting ? "Copy as a new sowing" : "New planting";

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-xl max-h-[92vh] flex flex-col">
        <div className="px-4 py-3 border-b border-farm-dark/5 flex items-center justify-between gap-3">
          <h3 className="font-display text-lg text-farm-dark truncate">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-farm-muted hover:text-farm-dark"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
          {/* Next step — the one-tap way to keep the calendar true */}
          {next && (
            <section className="rounded-xl border border-farm-green/20 bg-farm-green/[0.04] p-3 space-y-2">
              <p className="text-sm text-farm-dark">
                <span className="font-medium">Next: {MILESTONE_META[next.kind].label}</span>
                <span className="text-farm-muted">
                  {" "}
                  · planned {shortDate(next.date)} ·{" "}
                  <span className={next.overdue ? "text-red-700 font-medium" : ""}>{relativeDays(next.inDays)}</span>
                </span>
              </p>
              <div className="flex items-center gap-2">
                <label className="flex-1 min-w-0">
                  <span className="sr-only">Date it was done</span>
                  <input
                    type="date"
                    value={doneOn}
                    max={todayIso}
                    onChange={(e) => setDoneOn(e.target.value || todayIso)}
                    className="input-field"
                  />
                </label>
                <button
                  type="button"
                  onClick={markDone}
                  disabled={busy !== null}
                  className="btn-primary px-4 whitespace-nowrap inline-flex items-center gap-2"
                >
                  {busy === "done" && <Loader2 className="w-4 h-4 animate-spin" />}
                  Mark {MILESTONE_META[next.kind].doneLabel.toLowerCase()}
                </button>
              </div>
              <p className="text-[11px] text-farm-muted leading-snug">
                If the date differs from the plan, every later date moves by the same number of days.
              </p>
            </section>
          )}

          {/* Crop */}
          <section className="space-y-3">
            <h4 className={sectionTitle}>Crop</h4>
            <div>
              <label className="form-label" htmlFor="pc-crop">Name</label>
              <input
                id="pc-crop"
                type="text"
                value={form.crop_name}
                onChange={(e) => {
                  const value = e.target.value;
                  set({ crop_name: value, item_id: pickedItem && pickedItem.name === value ? form.item_id : null });
                }}
                placeholder="Start typing — radish, peas, Salanova…"
                autoComplete="off"
                className="input-field"
              />
              {suggestions.length > 0 && (
                <ul className="mt-1 rounded-xl border border-farm-dark/10 divide-y divide-farm-dark/5 overflow-hidden">
                  {suggestions.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => pickItem(item)}
                        className="w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-3 hover:bg-farm-cream/50"
                      >
                        <span className="text-sm text-farm-dark truncate">{item.name}</span>
                        <span className="text-[11px] text-farm-muted whitespace-nowrap">
                          {item.days_to_maturity ? `${item.days_to_maturity} days` : "no timing yet"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {pickedItem && (
                <p className="mt-1 text-[11px] text-farm-muted">
                  Linked to the catalog item, so its harvest window shows on the forecast.
                </p>
              )}
            </div>
            <div>
              <label className="form-label" htmlFor="pc-variety">Variety</label>
              <input
                id="pc-variety"
                type="text"
                value={form.variety}
                onChange={(e) => set({ variety: e.target.value })}
                placeholder="Optional"
                className="input-field"
              />
            </div>
          </section>

          {/* Dates */}
          <section className="space-y-3">
            <h4 className={sectionTitle}>Timing</h4>
            <div className="flex gap-2" role="group" aria-label="How it is started">
              <button type="button" aria-pressed={!form.transplant} onClick={() => plan({ transplant: false }, "transplant")} className={`${chipClass(!form.transplant)} flex-1`}>
                Direct seed
              </button>
              <button type="button" aria-pressed={form.transplant} onClick={() => plan({ transplant: true }, "transplant")} className={`${chipClass(form.transplant)} flex-1`}>
                Start in trays
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="form-label" htmlFor="pc-sow">{form.transplant ? "Sow in trays" : "Sow or plant"}</label>
                <input id="pc-sow" type="date" value={form.sow_date} onChange={(e) => plan({ sow_date: e.target.value }, "sow_date")} className="input-field" />
              </div>
              <div>
                <label className="form-label" htmlFor="pc-dtm">Days to first harvest</label>
                <input
                  id="pc-dtm"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={form.daysToMaturity || ""}
                  onChange={(e) => plan({ daysToMaturity: Number(e.target.value) || 0 }, "daysToMaturity")}
                  className="input-field"
                />
              </div>
            </div>
            {form.transplant && (
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="form-label" htmlFor="pc-tray">Days in trays</label>
                  <input
                    id="pc-tray"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={form.trayDays || ""}
                    onChange={(e) => plan({ trayDays: Number(e.target.value) || 0 }, "trayDays")}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="pc-tp">Transplant</label>
                  <input id="pc-tp" type="date" value={form.transplant_date ?? ""} onChange={(e) => plan({ transplant_date: e.target.value || null }, "transplant_date")} className="input-field" />
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="form-label" htmlFor="pc-hs">First harvest</label>
                <input id="pc-hs" type="date" value={form.harvest_start ?? ""} onChange={(e) => plan({ harvest_start: e.target.value || null }, "harvest_start")} className="input-field" />
              </div>
              <div>
                <label className="form-label" htmlFor="pc-hd">Harvest lasts (days)</label>
                <input
                  id="pc-hd"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={form.harvestDays || ""}
                  onChange={(e) => plan({ harvestDays: Number(e.target.value) || 0 }, "harvestDays")}
                  className="input-field"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="form-label" htmlFor="pc-he">Last harvest</label>
                <input id="pc-he" type="date" value={form.harvest_end ?? ""} onChange={(e) => plan({ harvest_end: e.target.value || null }, "harvest_end")} className="input-field" />
              </div>
              <div>
                <label className="form-label" htmlFor="pc-term">Pull out</label>
                <input id="pc-term" type="date" value={form.termination_date} onChange={(e) => set({ termination_date: e.target.value })} className="input-field" />
              </div>
            </div>
            <p className="text-[11px] text-farm-muted leading-snug">
              Days to first harvest count from the day it goes in the ground
              {form.transplant ? " (the transplant date)" : ""}. Leave Pull out empty when the row frees up at the last harvest;
              set it later for crops that stay in for flowers.
            </p>
          </section>

          {/* Where */}
          <section className="space-y-3">
            <h4 className={sectionTitle}>Where</h4>
            {locationReady ? (
              <LocationPicker value={form.where} onChange={(where) => set({ where })} />
            ) : (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-700/15 rounded-lg px-3 py-2">
                Quadrant and row fields switch on once migration 112 has run. Until then, describe the spot below.
              </p>
            )}
            {(!locationReady || farmNoQuadrant || form.area) && (
              <div>
                <label className="form-label" htmlFor="pc-area">Spot outside the numbered rows</label>
                <input
                  id="pc-area"
                  type="text"
                  value={form.area}
                  onChange={(e) => set({ area: e.target.value })}
                  placeholder="e.g. Garlic field, Back wall, Corn box"
                  maxLength={80}
                  className="input-field"
                />
              </div>
            )}
          </section>

          {/* Amount */}
          <section className="space-y-3">
            <h4 className={sectionTitle}>How much</h4>
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="form-label" htmlFor="pc-qty">Amount</label>
                <input id="pc-qty" type="number" inputMode="numeric" min={0} value={form.quantity} onChange={(e) => set({ quantity: e.target.value })} placeholder="0" className="input-field" />
              </div>
              <div>
                <label className="form-label" htmlFor="pc-unit">Unit</label>
                <select id="pc-unit" value={form.quantity_unit} onChange={(e) => set({ quantity_unit: e.target.value })} className="input-field">
                  {QUANTITY_UNITS.map((u) => (
                    <option key={u} value={u}>{QUANTITY_UNIT_LABELS[u] ?? u}</option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Succession — new plantings only */}
          {mode === "new" && (
            <section className="space-y-3">
              <h4 className={sectionTitle}>Succession</h4>
              <label className="flex items-center gap-3 min-h-[44px]">
                <input type="checkbox" checked={repeatOn} onChange={(e) => setRepeatOn(e.target.checked)} className="w-5 h-5 accent-farm-green" />
                <span className="text-sm text-farm-dark">Repeat this sowing so the harvest doesn&apos;t run out</span>
              </label>
              {repeatOn && (
                <>
                  <div className="grid grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="form-label" htmlFor="pc-every">Every (days)</label>
                      <input id="pc-every" type="number" inputMode="numeric" min={1} max={365} value={repeatEvery || ""} onChange={(e) => setRepeatEvery(Number(e.target.value) || 0)} className="input-field" />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="pc-count">Sowings in total</label>
                      <input id="pc-count" type="number" inputMode="numeric" min={2} max={26} value={repeatCount || ""} onChange={(e) => setRepeatCount(Number(e.target.value) || 0)} className="input-field" />
                    </div>
                  </div>
                  {repeatDates.length > 1 && (
                    <p className="text-xs text-farm-muted leading-relaxed">
                      <span className="text-farm-dark font-medium">{repeatDates.length} sowings:</span>{" "}
                      {repeatDates.map(monthDay).join(" · ")}
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {/* Status */}
          <section className="space-y-3">
            <h4 className={sectionTitle}>Status</h4>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
              {STATUS_CHOICES.map((s) => (
                <button key={s} type="button" aria-pressed={form.status === s} onClick={() => set({ status: s })} className={chipClass(form.status === s)}>
                  {STATUS_META[s].label}
                </button>
              ))}
            </div>
          </section>

          {/* Notes */}
          <section>
            <label className="form-label" htmlFor="pc-notes">Notes</label>
            <textarea
              id="pc-notes"
              value={form.notes}
              onChange={(e) => set({ notes: e.target.value })}
              rows={3}
              placeholder="Kitchen target, spacing, seeder plate, the named substitute…"
              className="input-field resize-none"
            />
          </section>

          {error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="px-4 py-3 border-t border-farm-dark/5 flex items-center gap-2">
          {mode === "edit" && planting && (
            <>
              <button
                type="button"
                onClick={remove}
                disabled={busy !== null}
                aria-label="Delete planting"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-red-700 hover:bg-red-50"
              >
                {busy === "delete" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => onCopy(planting)}
                disabled={busy !== null}
                className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl text-sm text-farm-muted hover:bg-farm-cream"
              >
                <Copy className="w-4 h-4" /> Copy
              </button>
            </>
          )}
          <div className="flex-1" />
          <button type="button" onClick={onClose} className="btn-ghost min-h-[44px]">
            Cancel
          </button>
          <button type="button" onClick={save} disabled={busy !== null} className="btn-primary inline-flex items-center gap-2">
            {busy === "save" && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === "edit" ? "Save" : repeatOn && repeatCount > 1 ? `Add ${repeatCount} sowings` : "Add planting"}
          </button>
        </div>
      </div>
    </div>
  );
}
