"use client";

import { useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { CATEGORY_LABELS, NO_FILTER, STAGE_FILTERS, activeFilterCount } from "@/lib/planting-calendar";
import type { PlantingFilter } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";
import { chipClass } from "./format";

interface Props {
  filter: PlantingFilter;
  onChange: (next: PlantingFilter) => void;
  places: { key: string; label: string }[];
  categories: string[];
  years: number[];
  /** Plantings on the calendar, and how many of them the filter leaves. */
  total: number;
  shown: number;
}

/**
 * Search box and filters for the planting calendar. The box is always there;
 * stage, place, type and year sit behind "Filters" so the page stays quiet
 * until they are wanted. Every view reads the same filter.
 */
export function PlantingFilters({ filter, onChange, places, categories, years, total, shown }: Props) {
  const [open, setOpen] = useState(false);
  const active = activeFilterCount(filter);
  // The search box shows its own text, so the badge counts only what is tucked away.
  const hidden = active - (filter.query.trim() ? 1 : 0);
  const set = (patch: Partial<PlantingFilter>) => onChange({ ...filter, ...patch });

  return (
    <div className="space-y-2 print-hide">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-farm-muted pointer-events-none" aria-hidden="true" />
          <label className="sr-only" htmlFor="pc-search">Search plantings</label>
          <input
            id="pc-search"
            type="search"
            value={filter.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Search crop, variety, place, notes"
            autoComplete="off"
            className="input-field pl-9"
          />
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="pc-filter-panel"
          className={cn(
            "min-h-[44px] px-3 rounded-xl border text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap",
            open || hidden > 0 ? "border-farm-green/40 text-farm-green bg-farm-green/[0.04]" : "border-farm-dark/10 text-farm-muted bg-white",
          )}
        >
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          Filters
          {hidden > 0 && <span className="badge-green">{hidden}</span>}
        </button>
      </div>

      {open && (
        <div id="pc-filter-panel" className="rounded-xl border border-farm-dark/10 bg-white p-3 space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Stage">
            {STAGE_FILTERS.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={filter.stage === s.key}
                onClick={() => set({ stage: s.key })}
                className={chipClass(filter.stage === s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="form-label" htmlFor="pc-f-place">Place</label>
              <select id="pc-f-place" value={filter.place} onChange={(e) => set({ place: e.target.value })} className="input-field">
                <option value="all">All</option>
                {places.map((p) => (
                  <option key={p.key} value={p.key}>{p.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label" htmlFor="pc-f-type">Type</label>
              <select id="pc-f-type" value={filter.category} onChange={(e) => set({ category: e.target.value })} className="input-field">
                <option value="all">All</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{CATEGORY_LABELS[c] ?? c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label" htmlFor="pc-f-year">Year</label>
              <select
                id="pc-f-year"
                value={filter.year ?? "all"}
                onChange={(e) => set({ year: e.target.value === "all" ? null : Number(e.target.value) })}
                className="input-field"
              >
                <option value="all">All</option>
                {years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {active > 0 && (
        <p className="text-xs text-farm-muted px-1" role="status">
          Showing {shown} of {total} planting{total === 1 ? "" : "s"}.{" "}
          <button type="button" onClick={() => onChange(NO_FILTER)} className="text-farm-green hover:underline min-h-[32px] px-1">
            Clear
          </button>
        </p>
      )}
    </div>
  );
}
