"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { PlantingForm } from "@/components/admin/planter-boxes/PlantingForm";
import {
  boxBar,
  boxGroups,
  boxPlantingRow,
  boxStartWord,
  inBox,
  latestBoxMove,
  markBoxPlanted,
  shiftBoxPlanting,
  toBoxPlanting,
  type BoxPlanting,
} from "@/lib/planter-beds/calendar";
import type { BoxCalendarData } from "@/lib/planter-beds/server";
import { boxFeet } from "@/lib/meeting/planter-map";
import { moveText, packTracks, spanGeometry, weekTicks, type PlantingRow, type TimelineWindow } from "@/lib/planting-calendar";
import { addDaysISO } from "@/lib/utils";
import { MovedBar } from "./MovedBar";
import type { TimelineBar, TimelineGroup, TimelineLane } from "./PlantingTimeline";
import { monthDay, shortDate } from "./format";
import type { CatalogItem } from "./types";

type Sheet = { boxId: string; planting: BoxPlanting | null };

/**
 * The planter boxes on the Planting Calendar: the same timeline as the
 * quadrants, one lane per box. Saves go to the planter box records, which the
 * chefs' list and the box maps read too.
 */
export function usePlanterBoxes({ data, items, todayIso, win }: { data: BoxCalendarData | null; items: CatalogItem[]; todayIso: string; win: TimelineWindow }) {
  const [plantings, setPlantings] = useState<BoxPlanting[]>(data?.plantings ?? []);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [moved, setMoved] = useState<{ id: string; days: number; error: string | null } | null>(null);
  const saving = useRef(false);

  const boxes = useMemo(() => data?.boxes ?? [], [data]);
  const groups = useMemo(() => boxGroups(boxes), [boxes]);
  const byId = useMemo(() => new Map(plantings.map((p) => [p.id, p])), [plantings]);

  /** The plantings in the calendar's own shape, for its search and filters. */
  const rows = useMemo((): PlantingRow[] => {
    const boxOf = new Map(boxes.map((b) => [b.id, b]));
    const category = new Map(items.map((i) => [i.id, i.category]));
    return plantings.flatMap((p) => {
      const box = boxOf.get(p.box_id);
      return box ? [boxPlantingRow(p, box, todayIso, p.item_id ? category.get(p.item_id) : null)] : [];
    });
  }, [plantings, boxes, items, todayIso]);

  const open = useCallback((next: Sheet) => {
    setSheetError(null);
    setSheet(next);
  }, []);
  const openEdit = useCallback(
    (id: string) => {
      const planting = byId.get(id);
      if (planting) open({ boxId: planting.box_id, planting });
    },
    [byId, open],
  );
  const openNew = () => {
    const first = groups[0]?.boxes[0];
    if (first) open({ boxId: first.id, planting: null });
  };

  const timeline = useCallback(
    (shown: Set<string>): TimelineGroup[] => {
      const horizon = win.end > todayIso ? win.end : todayIso;
      const weeks = weekTicks(win, 1);
      return groups.map((group): TimelineGroup => {
        const live = group.boxes.map((box) => ({
          box,
          bars: plantings
            .filter((p) => p.box_id === box.id)
            .flatMap((p) => {
              const bar = boxBar(p, todayIso, horizon);
              return bar ? [{ p, bar }] : [];
            }),
        }));
        const free = live.filter(({ bars }) => !bars.some(({ p }) => p.status === "active")).length;
        return {
          key: group.key,
          label: group.label,
          meta: `${free}/${group.boxes.length} free today`,
          fill: weeks.flatMap((w, i) => {
            const at = spanGeometry({ start: w.date, end: addDaysISO(weeks[i + 1]?.date ?? addDaysISO(win.end, 1), -1) }, win);
            const share = live.filter(({ bars }) => bars.some(({ bar }) => inBox(bar, w.date))).length / live.length;
            return at && share > 0 ? [{ ...at, share }] : [];
          }),
          lanes: live.map(({ box, bars }): TimelineLane => {
            // Only what shows in these months takes up a line, so last year's crops leave no blank ones.
            const drawn = bars.filter(({ p, bar }) => shown.has(p.id) && bar.span.start <= win.end && bar.span.end >= win.start);
            const { tracks, count } = packTracks(drawn.map(({ p, bar }) => ({ id: p.id, ...bar.span })));
            return {
              key: box.id,
              label: box.name,
              sub: `${boxFeet(box.size)} ft`,
              trackCount: count,
              onLabelClick: () => open({ boxId: box.id, planting: null }),
              labelHint: `Add a planting in ${box.name}`,
              bars: drawn.map(({ p, bar }): TimelineBar => {
                const pick = bar.segments.find((s) => s.stage === "harvest");
                return {
                  id: p.id,
                  label: p.name,
                  title: [
                    p.name,
                    box.name,
                    p.status === "planned" ? "planned, not in the box yet" : null,
                    `${monthDay(bar.span.start)} – ${bar.openEnd ? "no end date" : monthDay(bar.span.end)}`,
                    p.harvest_start && pick ? `harvest ${monthDay(pick.start)} – ${monthDay(pick.end)}` : null,
                  ].filter(Boolean).join(" · "),
                  segments: bar.segments,
                  span: bar.span,
                  track: tracks[p.id] ?? 0,
                  planned: p.status === "planned",
                  faded: p.status === "removed",
                  openEnd: bar.openEnd,
                  latestMove: latestBoxMove(p, todayIso),
                  startWord: boxStartWord(p),
                };
              }),
            };
          }),
        };
      });
    },
    [groups, plantings, todayIso, win, open],
  );

  const put = (row: BoxPlanting) => setPlantings((prev) => (prev.some((p) => p.id === row.id) ? prev.map((p) => (p.id === row.id ? row : p)) : [...prev, row]));

  async function patch(id: string, change: Partial<BoxPlanting>): Promise<string | null> {
    try {
      const res = await fetch(`/api/planter-boxes/plantings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const json = await res.json().catch(() => ({}));
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || !json.planting?.id) return json.error ?? "That didn't save. Sign in again if this keeps happening.";
      put(toBoxPlanting(json.planting));
      return null;
    } catch {
      return "Couldn't reach the server. Check your connection and try again.";
    }
  }

  /** Drag a bar to other dates; it goes back if the save fails. `total` is how far it has moved in all. */
  async function move(id: string, days: number, total = days) {
    const before = byId.get(id);
    if (!before || days === 0 || saving.current) return;
    const change = shiftBoxPlanting(before, days);
    saving.current = true;
    setBusy(true);
    put({ ...before, ...change });
    setMoved({ id, days: total, error: null });
    const error = await patch(id, change);
    if (error) put(before);
    setMoved({ id, days: error ? total - days : total, error });
    saving.current = false;
    setBusy(false);
  }

  async function plantedToday(p: BoxPlanting) {
    setBusy(true);
    const error = await patch(p.id, markBoxPlanted(p, todayIso));
    setBusy(false);
    setSheetError(error);
    if (!error) setSheet(null);
  }

  async function remove(p: BoxPlanting) {
    if (!confirm(`Delete ${p.name} from the calendar? For a crop that was in the box, set it to Taken out instead.`)) return;
    setBusy(true);
    let error: string | null = null;
    try {
      const res = await fetch(`/api/planter-boxes/plantings/${p.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) error = json.error ?? "That didn't delete. Sign in again if this keeps happening.";
    } catch {
      error = "Couldn't reach the server. Check your connection and try again.";
    }
    setBusy(false);
    setSheetError(error);
    if (error) return;
    setPlantings((prev) => prev.filter((x) => x.id !== p.id));
    setMoved(null);
    setSheet(null);
  }

  const movedPlanting = moved ? byId.get(moved.id) : undefined;
  const title = sheet?.planting ? sheet.planting.name : "New planting in a box";

  const overlays = (
    <>
      {movedPlanting && moved && !sheet && (
        <MovedBar
          title={movedPlanting.name}
          when={`${boxStartWord(movedPlanting)} ${shortDate(movedPlanting.sow_date ?? movedPlanting.planted_date, true)}`}
          detail={moved.days === 0 ? "Back where it was" : moveText(moved.days)}
          error={moved.error}
          busy={busy}
          canGoLater={(latestBoxMove(movedPlanting, todayIso) ?? 0) >= 1}
          onNudge={(by) => move(moved.id, by, moved.days + by)}
          onUndo={moved.days === 0 ? null : () => move(moved.id, -moved.days, 0)}
          onClose={() => setMoved(null)}
        />
      )}
      {sheet && (
        <div className="fixed inset-0 !mt-0 bg-black/50 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
          <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-xl max-h-[92vh] flex flex-col">
            <div className="px-4 py-3 border-b border-farm-dark/5 flex items-center justify-between gap-3">
              <h3 className="font-display text-lg text-farm-dark truncate">{title}</h3>
              <button type="button" onClick={() => setSheet(null)} aria-label="Close" className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-farm-muted hover:text-farm-dark">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {sheet.planting?.status === "planned" && (
                <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => plantedToday(sheet.planting!)}>
                  Planted today
                </button>
              )}
              {sheetError && <p role="alert" className="text-sm text-red-700">{sheetError}</p>}
              <PlantingForm
                boxId={sheet.boxId}
                boxes={groups.flatMap((g) => g.boxes)}
                items={items}
                initial={sheet.planting ?? { status: "planned" }}
                onDone={(saved) => {
                  put(toBoxPlanting(saved));
                  setMoved(null);
                  setSheet(null);
                }}
                onCancel={() => setSheet(null)}
              />
              {sheet.planting && (
                <button type="button" className="min-h-[44px] text-sm text-red-700 hover:underline" disabled={busy} onClick={() => remove(sheet.planting!)}>
                  Delete planting
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );

  return { ready: data !== null, rows, timeline, openNew, openEdit, move, moving: busy, overlays };
}
