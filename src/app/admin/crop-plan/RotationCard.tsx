"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { plantFamilyLabel } from "@/lib/planting-calendar";
import type { GroundRotation } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";
import { monthDayYear } from "./format";

interface Props {
  rotations: GroundRotation[];
  /** Crops on the calendar whose catalog item has no plant family yet. */
  noFamily: string[];
  todayIso: string;
  onOpen: (plantingId: string) => void;
}

/**
 * Rotation (build 21): each piece of field ground with what has grown there,
 * in order, and its plant family. Where a crop follows another of the same
 * family the ground is noted — that is the thing rotation is for. Only
 * what is on the calendar is known, so the history starts where the calendar
 * does.
 */
export function RotationCard({ rotations, noFamily, todayIso, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  if (rotations.length === 0) return null;
  const thisYear = Number(todayIso.slice(0, 4));
  const repeating = rotations.filter((r) => r.repeats.length > 0);
  // Ground where a family follows itself first, then the rest in field order.
  const ordered = [...repeating, ...rotations.filter((r) => r.repeats.length === 0)];

  return (
    <section className="print-hide bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden" aria-label="Rotation">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-farm-cream/40"
      >
        <span>
          <span className="block text-sm font-medium text-farm-dark">Rotation</span>
          <span className={cn("block text-[11px] mt-0.5", repeating.length > 0 ? "text-amber-800" : "text-farm-muted")}>
            {repeating.length > 0
              ? `${repeating.length} of ${rotations.length} planted row${rotations.length === 1 ? "" : "s"} where a family follows itself`
              : `${rotations.length} planted row${rotations.length === 1 ? "" : "s"}, no family following itself`}
          </span>
        </span>
        <ChevronDown className={cn("w-4 h-4 text-farm-muted flex-shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div className="border-t border-farm-dark/5">
          <ul className="divide-y divide-farm-dark/5">
            {ordered.map((ground) => {
              const flagged = new Set(ground.repeats.map((r) => r.laterId));
              const labelOf = (id: string) => ground.crops.find((c) => c.plantingId === id)?.label ?? "";
              return (
                <li key={ground.laneKey} className="px-4 py-3">
                  <p className="text-[11px] tracking-[0.12em] uppercase text-farm-muted font-semibold">{ground.label}</p>
                  <ol className="mt-1.5 space-y-1">
                    {ground.crops.map((crop) => (
                      <li key={crop.plantingId}>
                        <button
                          type="button"
                          onClick={() => onOpen(crop.plantingId)}
                          className="w-full min-h-[44px] text-left flex items-start justify-between gap-3 rounded-lg px-2 -mx-2 py-1.5 hover:bg-farm-cream/50"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm text-farm-dark break-words">{crop.label}</span>
                            <span className={cn("block text-[11px]", flagged.has(crop.plantingId) ? "text-amber-800 font-medium" : "text-farm-muted")}>
                              {plantFamilyLabel(crop.family) ?? "No family on record"}
                            </span>
                          </span>
                          <span className="text-[11px] text-farm-muted whitespace-nowrap pt-0.5">
                            {monthDayYear(crop.span.start, thisYear)} – {monthDayYear(crop.span.end, thisYear)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                  {ground.repeats.map((r) => (
                    <p key={`${r.earlierId}-${r.laterId}`} className="mt-1.5 rounded-lg border border-amber-700/15 bg-amber-50 px-3 py-2 text-xs text-amber-800 leading-snug">
                      {labelOf(r.laterId)} follows {labelOf(r.earlierId)} — both {(plantFamilyLabel(r.family) ?? r.family).toLowerCase()}
                      {r.gapDays > 0 ? `, ${r.gapDays} day${r.gapDays === 1 ? "" : "s"} apart` : ""}.
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
          <div className="px-4 py-3 border-t border-farm-dark/5 space-y-1.5">
            <p className="text-[11px] text-farm-muted leading-snug">
              A crop is noted when the last thing out of the same ground, within two years, was the same family. Crops in
              a row on the same days are side by side and are not noted. The history goes back as far as the calendar
              does.
            </p>
            {noFamily.length > 0 && (
              <p className="text-[11px] text-farm-muted leading-snug">
                <span className="text-farm-dark font-medium">No plant family yet:</span> {noFamily.join(", ")}. Set it under
                Growing defaults on the Crops view — a crop with no family is never noted.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
