"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useBrowserPreference } from "@/hooks/useBrowserPreference";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { shiftMonth } from "@/lib/calendar";
import {
  NO_FILTER,
  activeFilterCount,
  applyMilestone,
  buildLaneGroups,
  cornFieldRowOf,
  comingUp,
  feetText,
  fieldSpan,
  findRowOverflows,
  freeRowsOn,
  greenhouseBatches,
  greenhouseCapacity,
  groundRotations,
  harvestWindow,
  latestMove,
  moveText,
  shiftPlanting,
  startLabel,
  startWord,
  hasKnownEnd,
  matchesFilter,
  packStarts,
  packTracks,
  placeOptions,
  quadrantFill,
  plantingYields,
  rowUseOn,
  rowsByQuadrant,
  rowsWithRoom,
  spanGeometry,
  plantingLabel,
  plantingSegments,
  plantingSpan,
  plantingWhere,
  plantingWhereShort,
  supplyGaps,
  tasksByPlanting,
  timelineWindow,
  walkGroups,
  yearOptions,
  yieldText,
} from "@/lib/planting-calendar";
import type {
  DateSpan,
  FieldLayout,
  FrostDates,
  GreenhouseBatch,
  GreenhouseRack,
  GreenhouseRule,
  MilestoneKind,
  OrderedLine,
  PlantingFilter,
  HarvestRecord,
  PlantingSeedLog,
  PlantingRow,
  PlantingTaskInfo,
  RowNote,
  SeedLot,
  TimelineWindow,
  TraySpaces,
  YieldRule,
} from "@/lib/planting-calendar";
import type { BoxCalendarData } from "@/lib/planter-beds/server";
import type { TaskPerson } from "@/lib/tasks/people";
import { addDaysISO, cn } from "@/lib/utils";
import { CalendarLegend } from "./CalendarLegend";
import { ComingUp } from "./ComingUp";
import { ScheduledSowings, type ScheduledSowing } from "./ScheduledSowings";
import { CopySeason } from "./CopySeason";
import { FieldLayoutSettings } from "./FieldLayoutSettings";
import { FrostSettings } from "./FrostSettings";
import { GreenhouseLegend, GreenhouseView } from "./GreenhouseView";
import { GrowingCheck } from "./GrowingCheck";
import { PlantingFilters } from "./PlantingFilters";
import { PlantingList } from "./PlantingList";
import { PlantingWalk } from "./PlantingWalk";
import { RotationCard } from "./RotationCard";
import { CropRecommendations } from "./CropRecommendations";
import { PlantingSheet } from "./PlantingSheet";
import { PlantingTimeline, TRACK_MIN_WIDTH, thinWordsWidth, type TimelineBar, type TimelineGroup, type TimelineLane } from "./PlantingTimeline";
import { MovedBar } from "./MovedBar";
import { usePlanterBoxes } from "./usePlanterBoxes";
import { SupplyWeeks } from "./SupplyWeeks";
import { monthDay, shortDate, slashDate } from "./format";
import type { CatalogItem, FieldTask, SaveResult, SheetDefaults } from "./types";

// Trimmed 2026-12-07 ("too much everywhere"): three views of the plantings and
// one tab of planning tools. Sowing / transplant / pull-out dates by day are the
// Plantings layer of the one Calendar (/admin/calendar); the old List is the
// Table switch on Crops.
type View = "rows" | "boxes" | "crops" | "greenhouse" | "walk" | "tools";
const VIEWS: { key: View; label: string }[] = [
  { key: "rows", label: "Rows" },
  { key: "boxes", label: "Boxes" },
  { key: "crops", label: "Crops" },
  { key: "greenhouse", label: "Greenhouse" },
  { key: "walk", label: "Walk" },
  { key: "tools", label: "Plan tools" },
];
/** Views that no longer exist, as a phone may still remember them. */
const OLD_VIEWS: Record<string, View> = { month: "rows", list: "crops" };
const VIEW_STORAGE_KEY = "pf-planting-calendar-view";
/** How many months the timelines can show at once, and how far the arrows turn each. */
const MONTH_CHOICES = [6, 12, 18] as const;
type MonthChoice = (typeof MONTH_CHOICES)[number];
const MONTH_STEP: Record<MonthChoice, number> = { 6: 1, 12: 3, 18: 6 };
const MONTHS_STORAGE_KEY = "pf-planting-calendar-months";
const HORIZON_DAYS = 14;

type SheetState =
  | { mode: "new"; planting: PlantingRow | null; defaults?: SheetDefaults; nonce: number }
  | { mode: "edit"; planting: PlantingRow; defaults?: undefined; nonce: number };

interface Props {
  initialPlantings: PlantingRow[];
  items: CatalogItem[];
  fieldTasks: FieldTask[];
  /** The tasks plantings have put on the task list. */
  plantingTasks: PlantingTaskInfo[];
  /** People a planting's tasks can go to (the farm owner first). */
  people: TaskPerson[];
  /** Notes taken on the field walk (they carry a row or a planting). */
  rowNotes: RowNote[];
  /** What the kitchens ordered of the calendar's crops lately, and the days that covers (build 19). */
  orders: OrderedLine[];
  ordersSpan: DateSpan;
  /** Seed lots a planting can be sown from, and what plantings have taken from them (build 5). */
  seedLots: SeedLot[];
  seedLogs: PlantingSeedLog[];
  /** Every recorded harvest, newest first. */
  harvests: HarvestRecord[];
  /** Sowings the schedule expects that are not confirmed (not on the calendar). */
  scheduledSowings: ScheduledSowing[];
  todayIso: string;
  /** First and last frost (MM-DD) for the band on the timelines. */
  frost: FrostDates;
  /** Rows per quadrant and row length. */
  layout: FieldLayout;
  /** What a foot or a plant of each crop is estimated to give. */
  yieldRules: YieldRule[];
  /** How each crop is started in the greenhouse, the racks there, and the microgreen trays on them today. */
  greenhouseRules: GreenhouseRule[];
  greenhouseRacks: GreenhouseRack[];
  microgreenTrays: TraySpaces | null;
  rackPractice?: boolean;
  measuredForStarts?: boolean;
  /** False until migration 112 (quadrant / rows on plantings) has run. */
  locationReady: boolean;
  /** The planter boxes and what is planted or planned in them; null when they could not be read. */
  boxCalendar: BoxCalendarData | null;
  /** Words of crops kept off printouts; null when they could not be read. */
  leaveOff: string[] | null;
}

function within(span: DateSpan | null, date: string): boolean {
  return !!span && span.start <= date && date <= span.end;
}

const isPlanned = (p: PlantingRow) => (p.status ?? "planned") === "planned";

function barTitle(p: PlantingRow): string {
  const span = plantingSpan(p);
  const harvest = harvestWindow(p);
  return [
    plantingLabel(p),
    plantingWhere(p),
    isPlanned(p) ? "planned, not sown yet" : null,
    span ? `${monthDay(span.start)} – ${monthDay(span.end)}` : null,
    harvest ? `harvest ${monthDay(harvest.start)} – ${monthDay(harvest.end)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Bars for one lane, stacked so plantings that share days sit on separate tracks. */
function laneBars(
  list: PlantingRow[],
  label: (p: PlantingRow) => string,
  todayIso: string,
  yields: Map<string, string>,
  warn?: (p: PlantingRow) => boolean,
): { bars: TimelineBar[]; trackCount: number } {
  const spans = list.flatMap((p) => {
    const span = plantingSpan(p);
    return span ? [{ id: p.id, ...span }] : [];
  });
  const { tracks, count } = packTracks(spans);
  const byId = new Map(list.map((p) => [p.id, p]));
  const bars = spans.map((s): TimelineBar => {
    const p = byId.get(s.id)!;
    return {
      id: p.id,
      label: label(p),
      yieldText: yields.get(p.id),
      title: [barTitle(p), yields.get(p.id)].filter(Boolean).join(" · "),
      segments: plantingSegments(p),
      span: { start: s.start, end: s.end },
      track: tracks[s.id] ?? 0,
      warn: warn?.(p),
      planned: isPlanned(p),
      faded: p.status === "terminated",
      openEnd: !hasKnownEnd(p),
      latestMove: latestMove(p, todayIso),
      startWord: startWord(p),
    };
  });
  return { bars, trackCount: count };
}

/**
 * The greenhouse timeline: every start on thin bars that share lines, first
 * sowing at the top, blue in trays and green in pots. The bar says the crop,
 * the day it is sown and the day it goes out; the rest is behind the tap.
 */
function greenhouseLane(batches: GreenhouseBatch[], win: TimelineWindow): TimelineLane {
  const words = (b: GreenhouseBatch) => `${startLabel(b)} ${slashDate(b.sow)}–${slashDate(b.out)}`;
  const { starts, count } = packStarts(batches, win, (b) => thinWordsWidth(words(b)) * (win.totalDays / TRACK_MIN_WIDTH));
  return {
    key: "starts",
    label: "All crops",
    sub: "by sowing date",
    thin: true,
    trackCount: count,
    bars: starts.map(({ batch: b, track, wordsFrom }): TimelineBar => ({
      id: b.plantingIds[0]!,
      label: words(b),
      wordsFrom,
      title: `${b.label}, sow ${monthDay(b.sow)}${b.pots ? `, pots ${monthDay(b.pots.date)}` : ""}, plant out ${monthDay(b.out)}${b.sowCells !== null && !b.started ? `, ${b.sowCells} seeds` : ""}`,
      segments: b.pots
        ? [
            { stage: "tray", start: b.sow, end: addDaysISO(b.pots.date, -1) },
            { stage: "growing", start: b.pots.date, end: b.out },
          ]
        : [{ stage: "tray", start: b.sow, end: b.out }],
      span: { start: b.sow, end: b.out },
      track,
      planned: !b.started,
    })),
  };
}

/**
 * The planting calendar — plan and track every sowing in one place.
 *
 *  - Month: what happens on which day (sow / transplant / first harvest / pull).
 *  - Rows: the field as a timeline, one lane per numbered row, so free ground
 *    and double-booked rows show.
 *  - Crops: each crop's sowings on one lane, with breaks in harvest flagged.
 *  - List: every planting as a row — sort, move several at once, CSV, print;
 *    under it, "Copy plantings to next year" (build 6).
 *  - Walk: the farm in walking order, as it stands today (build 7).
 *
 * All five read the same `plantings` rows through src/lib/planting-calendar;
 * one search-and-filter bar narrows the first four. The tiles, "Coming up" and the
 * shared-row notice always describe the whole farm, filter or not.
 * Saves update local state from the API response — no page reload, which
 * matters on a phone in the field. A save also brings back the planting's
 * tasks as the task list now has them (build 1: a planting makes its own
 * sow / transplant / pull-out tasks).
 */
export function PlantingCalendar({
  initialPlantings,
  items: initialItems,
  fieldTasks,
  plantingTasks,
  people,
  rowNotes,
  orders,
  ordersSpan,
  seedLots,
  seedLogs: initialSeedLogs,
  harvests: initialHarvests,
  scheduledSowings,
  todayIso,
  frost: initialFrost,
  layout: initialLayout,
  yieldRules,
  greenhouseRules,
  greenhouseRacks: initialRacks,
  microgreenTrays,
  rackPractice,
  measuredForStarts=true,
  locationReady,
  boxCalendar,
  leaveOff,
}: Props) {
  const [rows, setRows] = useState<PlantingRow[]>(initialPlantings);
  // The catalog, with each crop's growing defaults; corrected in place from the Crops view.
  const [items, setItems] = useState<CatalogItem[]>(initialItems);
  const [taskRows, setTaskRows] = useState<PlantingTaskInfo[]>(plantingTasks);
  const [notes, setNotes] = useState<RowNote[]>(rowNotes);
  // The latest seed log entry of each planting (the list arrives newest first).
  const [seedLogs, setSeedLogs] = useState<Record<string, PlantingSeedLog>>(() => {
    const out: Record<string, PlantingSeedLog> = {};
    for (const log of initialSeedLogs) out[log.planting_id] ??= log;
    return out;
  });
  const [harvests, setHarvests] = useState<HarvestRecord[]>(initialHarvests);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<PlantingFilter>(NO_FILTER);
  const [frost, setFrost] = useState<FrostDates>(initialFrost);
  const [layout, setLayout] = useState<FieldLayout>(initialLayout);
  const [hasMeasuredRows,setHasMeasuredRows]=useState(measuredForStarts);
  const [greenhouseRacks, setGreenhouseRacks] = useState<GreenhouseRack[]>(initialRacks);
  const savedView = useBrowserPreference(VIEW_STORAGE_KEY);
  const [chosenView, setView] = useState<View | null>(null);
  const [tableChoice, setAsTable] = useState<boolean | null>(null);
  // The greenhouse has its own address (the Greenhouse tab of Growing), so it is read from there and never remembered.
  // The planter boxes have an address too, but a tab tapped since wins over it.
  const address = useSearchParams().get("view");
  const view: View = address === "greenhouse"
    ? "greenhouse"
    : chosenView ?? (address === "boxes" ? "boxes" : null) ?? VIEWS.find((v) => v.key === savedView && v.key !== "greenhouse")?.key
      ?? (savedView && Object.hasOwn(OLD_VIEWS, savedView) ? OLD_VIEWS[savedView]! : "rows");
  /** The tiles, Coming up and the notices are about the rows. */
  const fieldView = view !== "greenhouse" && view !== "boxes";
  const asTable = tableChoice ?? (savedView === "list");
  const todayYear = Number(todayIso.slice(0, 4));
  const todayMonth = Number(todayIso.slice(5, 7));
  const [winStart, setWinStart] = useState(() => shiftMonth(todayYear, todayMonth, -1));
  const savedMonths = useBrowserPreference(MONTHS_STORAGE_KEY);
  const [chosenMonths, setWinMonths] = useState<MonthChoice | null>(null);
  const winMonths = chosenMonths ?? MONTH_CHOICES.find((n) => String(n) === savedMonths) ?? 12;
  const [everyRow, setEveryRow] = useState(false);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  /** The last bar dragged, kept on screen so it can be fine-tuned or undone. */
  const [moved, setMoved] = useState<{ id: string; days: number; error: string | null } | null>(null);
  const [moving, setMoving] = useState(false);
  const movingRef = useRef(false);

  const chooseView = (next: View) => {
    if (next === "greenhouse" || address !== null) {
      const url = new URL(window.location.href);
      if (next === "greenhouse") url.searchParams.set("view", next);
      else url.searchParams.delete("view");
      window.history.replaceState(null, "", url);
    }
    if (next === "greenhouse") return;
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const chooseMonths = (next: MonthChoice) => {
    setWinMonths(next);
    try {
      window.localStorage.setItem(MONTHS_STORAGE_KEY, String(next));
    } catch {
      // ignore
    }
  };

  // ── Derived ──────────────────────────────────────────────────────────
  const live = useMemo(() => rows.filter((p) => p.status !== "cancelled"), [rows]);
  const byId = useMemo(() => new Map(rows.map((p) => [p.id, p])), [rows]);
  const taskMap = useMemo(() => tasksByPlanting(taskRows), [taskRows]);
  const laneGroups = useMemo(() => buildLaneGroups(live, rowsByQuadrant(layout)), [live, layout]);
  /** The farm in walking order — always the whole farm, whatever the filter says. */
  const walk = useMemo(() => walkGroups(live, laneGroups, layout, todayIso), [live, laneGroups, layout, todayIso]);
  // Rows with more booked than they are long (or, with no feet on record, two crops on the same days).
  const overflows = useMemo(() => findRowOverflows(live, laneGroups, layout), [live, laneGroups, layout]);
  const freeToday = useMemo(() => freeRowsOn(live, laneGroups, todayIso), [live, laneGroups, todayIso]);
  const useToday = useMemo(() => rowUseOn(live, laneGroups, layout, todayIso), [live, laneGroups, layout, todayIso]);
  const findRows = useCallback(
    (span: DateSpan, feet: number | null, excludeId?: string) => rowsWithRoom(live, laneGroups, layout, span, feet, excludeId),
    [live, laneGroups, layout],
  );
  // Rotation (build 21): what has grown in each piece of ground, with its plant family.
  const rotations = useMemo(
    () => groundRotations(live, laneGroups, new Map(items.map((i) => [i.id, i.plant_family]))),
    [live, laneGroups, items],
  );
  const noFamily = useMemo(() => {
    const onGround = new Set(rotations.flatMap((r) => r.crops.filter((c) => !c.family).map((c) => c.plantingId)));
    return Array.from(new Set(live.filter((p) => onGround.has(p.id)).map((p) => p.crop_name.trim()))).sort();
  }, [rotations, live]);
  const actions = useMemo(() => comingUp(live, todayIso, HORIZON_DAYS), [live, todayIso]);
  const filtering = activeFilterCount(filter) > 0;
  const shown = useMemo(
    () => (filtering ? live.filter((p) => matchesFilter(p, filter, todayIso)) : live),
    [live, filter, filtering, todayIso],
  );
  const shownIds = useMemo(() => new Set(shown.map((p) => p.id)), [shown]);
  const win = useMemo(() => timelineWindow(winStart.year, winStart.month, winMonths), [winStart, winMonths]);
  const boxes = usePlanterBoxes({ data: boxCalendar, items, todayIso, win });
  const boxRowsShown = useMemo(() => boxes.rows.filter((p) => matchesFilter(p, filter, todayIso)), [boxes.rows, filter, todayIso]);
  const boxTimeline = boxes.timeline;
  const boxTimelineGroups = useMemo(() => (view === "boxes" ? boxTimeline(new Set(boxRowsShown.map((p) => p.id))) : []), [view, boxTimeline, boxRowsShown]);
  /** What the search and filters are choosing from. */
  const listed = view === "boxes" ? boxes.rows : live;
  // A planting with no dates has no year, so the year filter does not hide it here.
  const undated = useMemo(
    () => live.filter((p) => !plantingSpan(p) && matchesFilter(p, { ...filter, year: null }, todayIso)),
    [live, filter, todayIso],
  );
  const places = useMemo(() => placeOptions(listed), [listed]);
  const categories = useMemo(() => Array.from(new Set(listed.map((p) => p.category ?? "other"))).sort(), [listed]);
  const years = useMemo(() => yearOptions(listed, todayIso), [listed, todayIso]);

  /** Choosing a year also turns the timelines to it: Jan–Dec. */
  function changeFilter(next: PlantingFilter) {
    if (next.year !== null && next.year !== filter.year) {
      setWinStart({ year: next.year, month: 1 });
      setWinMonths(12);
    }
    setFilter(next);
  }

  const tasksSoon = useMemo(() => {
    const until = addDaysISO(todayIso, HORIZON_DAYS);
    return fieldTasks.filter((t) => t.due_date <= until);
  }, [fieldTasks, todayIso]);

  const stats = useMemo(() => {
    const active = live.filter((p) => p.status !== "terminated");
    const totalRows = laneGroups.reduce((n, g) => n + g.lanes.filter((l) => l.isRow).length, 0);
    return {
      inGround: active.filter((p) => within(fieldSpan(p), todayIso)).length,
      inHarvest: active.filter((p) => p.status === "harvesting" || within(harvestWindow(p), todayIso)).length,
      // Counts what the Coming up list below shows — plantings and task-list
      // entries — so the tile and the list never disagree.
      due: actions.length + tasksSoon.length,
      late: actions.filter((a) => a.overdue).length + tasksSoon.filter((t) => t.due_date < todayIso).length,
      freeRows: Object.values(freeToday).reduce((n, v) => n + v, 0),
      totalRows,
    };
  }, [live, laneGroups, actions, tasksSoon, freeToday, todayIso]);

  // ── Sheet + saves ────────────────────────────────────────────────────
  const openNew = useCallback(
    (defaults?: SheetDefaults) => setSheet({ mode: "new", planting: null, defaults, nonce: Date.now() }),
    [],
  );
  const openEdit = useCallback(
    (id: string) => {
      const planting = byId.get(id);
      if (planting) setSheet({ mode: "edit", planting, nonce: Date.now() });
    },
    [byId],
  );

  /** Take in what a save returned: the plantings, and their tasks as the task list now has them. */
  const upsert = (saved: PlantingRow[], result?: SaveResult) => {
    // Any other save makes "Undo" on an earlier drag out of date; `moveBar` sets it again after its own.
    setMoved(null);
    setRows((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]));
      for (const row of saved) if (row?.id) map.set(row.id, row);
      return Array.from(map.values());
    });
    if (Array.isArray(result?.tasks)) {
      const ids = new Set(saved.map((row) => row.id));
      const fresh = result.tasks;
      setTaskRows((prev) => [...prev.filter((t) => !ids.has(t.planting_id)), ...fresh]);
    }
    // A change of status says what the seed log now holds for that planting.
    if (result && "seedLog" in result && saved.length === 1 && saved[0]?.id) {
      const id = saved[0].id;
      const log = result.seedLog ?? null;
      setSeedLogs((prev) => {
        const next = { ...prev };
        if (log) next[id] = log;
        else delete next[id];
        return next;
      });
    }
    setNotice(
      result?.tasksError
        ? `Saved — but ${result.tasksError.charAt(0).toLowerCase()}${result.tasksError.slice(1)} Save the planting again to retry.`
        : (result?.notice ?? null),
    );
  };

  function handleSaved(saved: PlantingRow[], result?: SaveResult) {
    const wasNew = sheet?.mode === "new";
    upsert(saved, result);
    setSheet(null);
    // A new planting usually starts in a month that isn't on screen — turn the timelines there.
    const first = saved[0];
    const start = first ? plantingSpan(first)?.start : null;
    if (wasNew && start && (start < win.start || start > win.end)) {
      setWinStart(shiftMonth(Number(start.slice(0, 4)), Number(start.slice(5, 7)), -1));
    }
  }

  const markDone = (planting: PlantingRow, kind: MilestoneKind, date: string) =>
    savePatch(planting.id, applyMilestone(planting, kind, date));

  /** Save a change to one planting. Resolves to an error message, or null when it saved. */
  async function savePatch(id: string, patch: Partial<PlantingRow>): Promise<string | null> {
    try {
      const res = await fetch(`/api/plantings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || !json.data?.id) return json.error ?? "That didn't save. Sign in again if this keeps happening.";
      upsert([json.data], json);
      return null;
    } catch {
      return "Couldn't reach the server. Check your connection and try again.";
    }
  }

  /**
   * Move a whole planting by dragging its bar (or from the strip that follows
   * a drag). The bar stays where it was dropped while the save is on its way
   * and goes back if it fails. `total` is how far it has moved in all since
   * the first drag, which is what Undo takes back.
   */
  async function moveBar(id: string, days: number, total = days) {
    const before = byId.get(id);
    if (!before || days === 0 || movingRef.current) return;
    const put = (row: PlantingRow) => setRows((prev) => prev.map((p) => (p.id === id ? row : p)));
    const patch = shiftPlanting(before, days);
    movingRef.current = true;
    setMoving(true);
    put({ ...before, ...patch });
    setMoved({ id, days: total, error: null });
    const error = await savePatch(id, patch);
    if (error) put(before);
    setMoved({ id, days: error ? total - days : total, error });
    movingRef.current = false;
    setMoving(false);
  }

  /** About what each planting should bring in; the crop's own yield per foot wins where one is entered. */
  const yields = useMemo(() => {
    const numbers = { rules: yieldRules, crops: new Map(items.map((i) => [i.id, i])), layout, all: rows };
    return new Map(Array.from(plantingYields(rows, numbers), ([id, texts]) => [id, texts[0]!]));
  }, [rows, items, layout, yieldRules]);

  // The greenhouse: starts are read from the whole calendar, then narrowed to what the filters show.
  const allBatches = useMemo(() => greenhouseBatches(live, greenhouseRules,
    hasMeasuredRows ? layout : {quadrants:{}}), [live, greenhouseRules, layout, hasMeasuredRows]);
  const capacityBatches = useMemo(() => greenhouseCapacity(live, allBatches, todayIso), [live, allBatches, todayIso]);
  const batches = useMemo(() => allBatches.filter((b) => b.plantingIds.some((id) => shownIds.has(id))), [allBatches, shownIds]);
  /** The starts, then trays in the greenhouse that have no planting-out date and so no start to show. */
  const startLanes = useMemo((): TimelineLane[] => {
    const inStarts = new Set(allBatches.flatMap((b) => [...b.plantingIds, ...b.trayIds]));
    const rest = laneGroups.find((g) => g.key === "greenhouse")?.lanes.flatMap((l) => l.plantingIds) ?? [];
    const list = rest.flatMap((id) => (!inStarts.has(id) && shownIds.has(id) ? (byId.get(id) ?? []) : []));
    const lanes = batches.length > 0 ? [greenhouseLane(batches, win)] : [];
    if (list.length > 0) lanes.push({ key: "trays", label: "Other trays", sub: "no plant-out date", ...laneBars(list, plantingLabel, todayIso, yields) });
    return lanes;
  }, [allBatches, batches, laneGroups, shownIds, byId, todayIso, yields, win]);

  // ── Timeline lanes ───────────────────────────────────────────────────
  const rowGroups = useMemo((): TimelineGroup[] => {
    const shared = new Set(overflows.flatMap((o) => o.plantingIds.map((id) => `${o.laneKey}|${id}`)));
    const over = new Set(overflows.map((o) => o.laneKey));
    const groups = laneGroups.filter((g) => g.key !== "greenhouse").map((group): TimelineGroup => {
      const quadrant = /^q\d+$/.test(group.key) ? Number(group.key.slice(1)) : null;
      const lanes = group.lanes.map((lane): TimelineLane => {
        const list = lane.plantingIds.flatMap((id) => (shownIds.has(id) ? (byId.get(id) ?? []) : []));
        const { bars, trackCount } = laneBars(list, plantingLabel, todayIso, yields, (p) => shared.has(`${lane.key}|${p.id}`));
        const rowNumber = lane.isRow ? Number(lane.key.split(":r")[1]) : null;
        const cornRow = cornFieldRowOf(lane.key);
        const use = useToday[lane.key];
        return {
          key: lane.key,
          label: lane.label,
          sub: over.has(lane.key)
            ? "over its length"
            : use?.rowFeet
              ? `${feetText(use.used)} of ${feetText(use.rowFeet)} ft`
              : undefined,
          subTone: over.has(lane.key) ? "warn" : undefined,
          rows: quadrant && rowNumber ? { quadrant, from: rowNumber, to: rowNumber } : undefined,
          bars,
          trackCount,
          onLabelClick:
            quadrant && rowNumber
              ? () => openNew({ location_quadrant: quadrant, location_rows: String(rowNumber) })
              : quadrant && cornRow
                ? () => openNew({ location_quadrant: quadrant, location_rows: `Corn Field ${cornRow}` })
                : undefined,
          labelHint:
            quadrant && rowNumber
              ? `Add a planting in quadrant ${quadrant}, row ${rowNumber}`
              : cornRow
                ? `Add a planting in the Corn Field, row ${cornRow}`
                : undefined,
        };
      });
      const rowCount = group.lanes.filter((l) => l.isRow).length;
      return {
        key: group.key,
        label: group.label,
        meta: rowCount > 0 ? `${freeToday[group.key] ?? 0}/${rowCount} free today` : undefined,
        // The band under the ruler: how much of the quadrant's row feet is in use, week by week.
        fill:
          rowCount > 0
            ? quadrantFill(live, group, layout, win).flatMap((s, i, all) => {
                const g = spanGeometry({ start: s.date, end: addDaysISO(all[i + 1]?.date ?? addDaysISO(win.end, 1), -1) }, win);
                return g && s.share > 0 ? [{ ...g, share: s.share }] : [];
              })
            : undefined,
        lanes,
      };
    });
    // The same starts as the Greenhouse view, so the two never disagree.
    if (startLanes.length > 0) {
      const at = groups.findIndex((g) => g.key === "planters" || g.key === "none");
      groups.splice(at < 0 ? groups.length : at, 0, { key: "greenhouse", label: "Greenhouse", meta: "in trays and pots", lanes: startLanes });
    }
    return groups;
  }, [laneGroups, overflows, byId, shownIds, freeToday, useToday, live, layout, win, openNew, todayIso, yields, startLanes]);

  /**
   * Fifty-five rows is a long scroll on a phone, so runs of rows with nothing
   * in them for the months on screen fold into one line ("Rows 6–12"). The
   * ground still shows as open, and tapping the line starts a planting there.
   */
  const rowGroupsShown = useMemo((): TimelineGroup[] => {
    if (everyRow) return rowGroups;
    return rowGroups.map((group) => {
      const lanes: TimelineLane[] = [];
      let run: TimelineLane[] = [];
      const flush = () => {
        const first = run[0]?.rows;
        const last = run[run.length - 1]?.rows;
        if (first && last) {
          const range = first.from === last.to ? `${first.from}` : `${first.from}-${last.to}`;
          lanes.push({
            key: `${group.key}:open:${range}`,
            label: first.from === last.to ? `Row ${first.from}` : `Rows ${first.from}–${last.to}`,
            sub: filtering ? "nothing matching" : "nothing planned",
            subTone: "good",
            bars: [],
            trackCount: 1,
            onLabelClick: () => openNew({ location_quadrant: first.quadrant, location_rows: range }),
            labelHint: `Add a planting in quadrant ${first.quadrant}, row${first.from === last.to ? "" : "s"} ${range}`,
          });
        }
        run = [];
      };
      for (const lane of group.lanes) {
        const open = lane.rows && !lane.bars.some((b) => b.span.start <= win.end && b.span.end >= win.start);
        if (open) run.push(lane);
        else {
          flush();
          lanes.push(lane);
        }
      }
      flush();
      return { ...group, lanes };
    });
  }, [rowGroups, everyRow, win, filtering, openNew]);

  const cropGroups = useMemo((): TimelineGroup[] => {
    const byCrop = new Map<string, PlantingRow[]>();
    for (const p of shown) {
      const key = p.crop_name.trim().toLowerCase();
      byCrop.set(key, [...(byCrop.get(key) ?? []), p]);
    }
    const lanes = Array.from(byCrop.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, list]): TimelineLane => {
        const gaps = supplyGaps(list);
        const { bars, trackCount } = laneBars(list, (p) => p.variety ?? plantingWhereShort(p) ?? "", todayIso, yields);
        return {
          key,
          label: list[0]!.crop_name,
          sub: `${list.length} sowing${list.length === 1 ? "" : "s"}${gaps.length ? ` · ${gaps.length} gap${gaps.length === 1 ? "" : "s"}` : ""}`,
          subTone: gaps.length > 0 ? "warn" : undefined,
          bars,
          trackCount,
          gaps,
        };
      });
    return lanes.length > 0 ? [{ key: "crops", label: "Crop", meta: `${lanes.length} ${filtering ? "shown" : "planned"}`, lanes }] : [];
  }, [shown, filtering, todayIso, yields]);

  const startGroups = useMemo(
    (): TimelineGroup[] => (startLanes.length > 0 ? [{ key: "greenhouse", label: "Starts", meta: `${batches.length} sowings`, lanes: startLanes }] : []),
    [startLanes, batches],
  );
  const timelineGroups = view === "rows" ? rowGroupsShown : view === "greenhouse" ? startGroups : view === "boxes" ? boxTimelineGroups : cropGroups;

  const windowLabel = `${win.months[0]!.label} ${win.months[0]!.year} – ${win.months[win.months.length - 1]!.label} ${win.months[win.months.length - 1]!.year}`;
  const step = MONTH_STEP[winMonths];
  const movedRow = moved ? byId.get(moved.id) : undefined;
  const movedPlanting = movedRow && plantingSpan(movedRow) ? movedRow : null;

  return (
    <div className="planting-calendar px-4 py-6 max-w-5xl mx-auto space-y-6">
      {/* The Greenhouse section opens straight on the starts. */}
      {fieldView && (
        <div className="grid grid-cols-4 gap-2">
          {[
            { value: String(stats.inGround), label: "In the ground" },
            { value: String(stats.inHarvest), label: "In harvest" },
            { value: String(stats.due), label: stats.late > 0 ? `Due · ${stats.late} late` : "Due in 14 days", warn: stats.late > 0 },
            { value: `${stats.freeRows}/${stats.totalRows}`, label: "Rows free" },
          ].map((s) => (
            <div key={s.label} className="card px-2 py-3 text-center">
              <p className={cn("text-lg font-bold tabular-nums", s.warn ? "text-red-700" : "text-farm-dark")}>{s.value}</p>
              <p className="text-[10px] leading-tight text-farm-muted mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      {!locationReady && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-700/15 rounded-xl px-4 py-3">
          The row map switches on once migration 112 has run. Plantings can be added now; they will sit under
          &ldquo;No location yet&rdquo; until then.
        </p>
      )}

      {notice && (
        <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-700/15 rounded-xl px-4 py-3 flex items-start justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-amber-900 underline min-h-[32px] flex-shrink-0">
            OK
          </button>
        </p>
      )}

      {fieldView && <ScheduledSowings sowings={scheduledSowings} todayIso={todayIso} />}

      {fieldView && (
        <ComingUp actions={actions} plantings={byId} tasks={tasksSoon} todayIso={todayIso} onOpen={openEdit} onDone={markDone} />
      )}

      {fieldView && overflows.length > 0 && (
        <section className="rounded-xl border border-amber-700/20 bg-amber-50 px-4 py-3">
          <h3 className="text-[11px] tracking-[0.18em] uppercase text-amber-800 font-semibold">
            {overflows.length} row{overflows.length === 1 ? "" : "s"} with more booked than fits
          </h3>
          <ul className="mt-1.5 space-y-1">
            {overflows.slice(0, 4).map((o) => {
              const crops = Array.from(new Set(o.plantingIds.map((id) => byId.get(id)?.crop_name).filter(Boolean)));
              const last = o.plantingIds[o.plantingIds.length - 1];
              return (
                <li key={o.laneKey}>
                  <button
                    type="button"
                    onClick={() => last && openEdit(last)}
                    className="text-left text-xs text-amber-900 hover:underline min-h-[32px]"
                  >
                    {o.laneLabel}:{" "}
                    {o.rowFeet ? `${feetText(o.used)} ft booked in a ${feetText(o.rowFeet)} ft row` : "two crops on the same days"},{" "}
                    {monthDay(o.span.start)} – {monthDay(o.span.end)} ({crops.join(", ")})
                  </button>
                </li>
              );
            })}
          </ul>
          {overflows.length > 4 && <p className="mt-1 text-[11px] text-amber-800">+{overflows.length - 4} more on the Rows view, outlined.</p>}
        </section>
      )}

      {/* View switch + add */}
      <div className="flex items-center gap-2">
        <div className="flex-1 flex rounded-xl border border-farm-dark/10 bg-white p-1" role="tablist" aria-label="Calendar view">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={view === v.key}
              onClick={() => chooseView(v.key)}
              className={cn(
                "min-h-[40px] min-w-0 flex-auto rounded-lg px-0.5 sm:px-1 text-xs sm:text-[13px] font-medium transition-colors",
                view === v.key ? "bg-farm-green text-white" : "text-farm-muted hover:text-farm-dark",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => (view === "boxes" ? boxes.openNew() : openNew())} aria-label="Add a planting" className="btn-primary inline-flex items-center gap-1.5 px-3">
          <Plus className="w-4 h-4" /> <span className="hidden sm:inline">Add</span>
        </button>
      </div>

      {/* The walk is the whole farm as it stands today, so the search and filters do not apply to it. */}
      {view !== "walk" && view !== "tools" && (
        <PlantingFilters
          filter={filter}
          onChange={changeFilter}
          places={places}
          categories={categories}
          years={years}
          total={listed.length}
          shown={view === "boxes" ? boxRowsShown.length : shown.length}
        />
      )}

      {view === "walk" && (
        <PlantingWalk
          groups={walk}
          notes={notes}
          items={items}
          todayIso={todayIso}
          onOpen={openEdit}
          onAddFull={(defaults) => openNew(defaults)}
          onPatch={savePatch}
          onAdded={upsert}
          onNote={(note) => setNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)])}
        />
      )}

      {view === "crops" && (
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-farm-dark/10 bg-white p-0.5" role="group" aria-label="Show crops as">
            {([false, true] as const).map((table) => (
              <button
                key={String(table)}
                type="button"
                aria-pressed={asTable === table}
                onClick={() => setAsTable(table)}
                className={cn("min-h-[36px] px-3 rounded-md text-xs font-medium", asTable === table ? "bg-farm-cream text-farm-dark" : "text-farm-muted")}
              >
                {table ? "Table" : "Timeline"}
              </button>
            ))}
          </div>
          <a href="/admin/calendar" className="text-xs text-farm-green underline underline-offset-2 min-h-[36px] inline-flex items-center">
            Dates by day are on the Calendar ›
          </a>
        </div>
      )}

      {view === "crops" && asTable && (
        <PlantingList plantings={shown} todayIso={todayIso} yields={yields} filtered={filtering} leaveOff={leaveOff} onOpen={openEdit} onMoved={upsert} yieldNumbers={{ rules: yieldRules, crops: new Map(items.map((i) => [i.id, i])), layout, all: rows }} />
      )}

      {(view === "rows" || view === "boxes" || view === "greenhouse" || (view === "crops" && !asTable)) && (
        <div className={cn(view === "greenhouse" && "print-hide", "bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden")}>
          <div className="flex items-center justify-between px-2 py-2 border-b border-farm-dark/5 bg-farm-cream/40">
            <button
              type="button"
              onClick={() => setWinStart((w) => shiftMonth(w.year, w.month, -step))}
              aria-label="Earlier"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-farm-muted hover:text-farm-dark rounded-xl"
            >
              <ChevronLeft className="w-5 h-5" strokeWidth={2} />
            </button>
            <p className="font-display text-base text-farm-dark leading-none">{windowLabel}</p>
            <button
              type="button"
              onClick={() => setWinStart((w) => shiftMonth(w.year, w.month, step))}
              aria-label="Later"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-farm-muted hover:text-farm-dark rounded-xl"
            >
              <ChevronRight className="w-5 h-5" strokeWidth={2} />
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 px-3 py-1.5 border-b border-farm-dark/5">
            <div className="inline-flex rounded-lg border border-farm-dark/10 p-0.5" role="group" aria-label="Months shown">
              {MONTH_CHOICES.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={winMonths === n}
                  onClick={() => chooseMonths(n)}
                  className={cn(
                    "min-h-[32px] px-3 rounded-md text-xs font-medium",
                    winMonths === n ? "bg-farm-cream text-farm-dark" : "text-farm-muted",
                  )}
                >
                  {n} mo
                </button>
              ))}
            </div>
            {view === "rows" && (
              <button
                type="button"
                aria-pressed={everyRow}
                onClick={() => setEveryRow((v) => !v)}
                className={cn(
                  "min-h-[32px] px-3 rounded-lg border text-xs font-medium",
                  everyRow ? "bg-farm-cream border-farm-dark/15 text-farm-dark" : "border-farm-dark/10 text-farm-muted",
                )}
              >
                Every row
              </button>
            )}
            <button
              type="button"
              onClick={() => setWinStart(shiftMonth(todayYear, todayMonth, -1))}
              className="text-[10px] tracking-[0.18em] uppercase text-farm-green hover:underline min-h-[32px] px-1"
            >
              Today
            </button>
          </div>

          {view !== "rows" && timelineGroups.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-farm-muted">
              {view === "boxes"
                ? "The planter boxes could not be read. Refresh to try again."
                : filtering
                ? "No plantings match. Clear the search or filters to see them all."
                : view === "greenhouse"
                  ? "Nothing is planned in trays. A planting with a transplant date after its sow date shows up here."
                  : "No plantings yet. Add the first one and its sowings line up here, with any break in harvest marked."}
            </p>
          ) : (
            <>
              {view === "greenhouse" ? <GreenhouseLegend /> : <CalendarLegend view={view} frost={frost} />}
              <PlantingTimeline
                groups={timelineGroups}
                window={win}
                todayIso={todayIso}
                labelWidth={view === "rows" || view === "boxes" ? 112 : 124}
                frost={frost}
                onBarClick={view === "boxes" ? boxes.openEdit : openEdit}
                onBarMove={view === "greenhouse" ? undefined : view === "boxes" ? boxes.move : moveBar}
                moveLocked={view === "boxes" ? boxes.moving : moving}
              />
            </>
          )}
        </div>
      )}

      {view === "greenhouse" && (
        <GreenhouseView
          batches={batches}
          allBatches={capacityBatches}
          racks={greenhouseRacks}
          microgreens={microgreenTrays}
          rackPractice={rackPractice}
          todayIso={todayIso}
          onOpen={openEdit}
          onRacksSaved={setGreenhouseRacks}
        />
      )}

      {view === "rows" && (
        <p className="text-[11px] text-farm-muted leading-relaxed px-1">
          Press and hold a bar, then slide it to change its sow date; its other dates move with it. Scroll sideways for
          later months. Tap a row&apos;s name to add a planting there. Rows with nothing planned in
          these months fold into one line — &ldquo;Every row&rdquo; lists them one by one. Under a row&apos;s name is how
          much of it is taken today. With no feet entered a planting counts as the whole row.
        </p>
      )}
      {view === "boxes" && (
        <p className="text-[11px] text-farm-muted leading-relaxed px-1">
          Every planter box, in walking order. Tap a box&apos;s name to plan something in it, or a bar to change it. Press
          and hold a bar, then slide it to move its dates. Two crops in a box at once sit one above the other. A crop
          with no first pick entered stays green, and a perennial is gold in the months it can be picked. Planned
          crops stay off the chefs&apos; list until they are marked as in the box.
        </p>
      )}
      {view === "crops" && !asTable && cropGroups.length > 0 && (
        <p className="text-[11px] text-farm-muted leading-relaxed px-1">
          Press and hold a bar, then slide it to change its sow date; its other dates move with it. Scroll sideways for
          later months.
        </p>
      )}
      {(view === "rows" || view === "boxes" || (view === "crops" && !asTable)) && (
        <p className="text-[11px] text-farm-muted leading-relaxed px-1 print-hide">
          The small dates under a bar are the day it is sown, transplanted and first picked, and its last day. The
          numbers under the months are week numbers. Frost dates, row lengths, rotation and the rest are under Plan tools.
        </p>
      )}

      {view === "tools" && (
        <>
          <p className="text-[11px] text-farm-muted leading-relaxed px-1">
            Everything for planning the season, in one place. Each card opens when tapped.
          </p>
          <SupplyWeeks plantings={live} items={items} layout={layout} todayIso={todayIso} orders={orders} ordersSpan={ordersSpan} onOpen={openEdit} />
          <GrowingCheck
            plantings={live}
            items={items}
            onSaved={(id, growing) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...growing } : i)))}
          />
          <RotationCard rotations={rotations} noFamily={noFamily} todayIso={todayIso} onOpen={openEdit} />
          {/* Copies are made from the whole calendar, whatever the search or filters show. */}
          <CopySeason plantings={live} todayIso={todayIso} onAdded={upsert} />
          <FieldLayoutSettings layout={layout} onSaved={next=>{setLayout(next);setHasMeasuredRows(true);}} />
          <FrostSettings frost={frost} onSaved={setFrost} />
          <CropRecommendations />
        </>
      )}

      {view !== "boxes" && undated.length > 0 && (
        <section>
          <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold mb-2">No dates yet</h3>
          <ul className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm divide-y divide-farm-dark/5 overflow-hidden">
            {undated.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => openEdit(p.id)} className="w-full min-h-[44px] px-4 py-2 text-left hover:bg-farm-cream/40">
                  <span className="block text-sm text-farm-dark truncate">{plantingLabel(p)}</span>
                  <span className="block text-[11px] text-farm-muted truncate">{plantingWhere(p) ?? "No location yet"}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view === "boxes" && boxes.overlays}

      {view !== "boxes" && movedPlanting && moved && !sheet && (
        <MovedBar
          title={plantingLabel(movedPlanting)}
          when={`${startWord(movedPlanting)} ${shortDate(plantingSpan(movedPlanting)!.start, true)}`}
          detail={moved.days === 0 ? "Back where it was" : moveText(moved.days)}
          error={moved.error}
          busy={moving}
          canGoLater={(latestMove(movedPlanting, todayIso) ?? 0) >= 1}
          onNudge={(by) => moveBar(moved.id, by, moved.days + by)}
          onUndo={moved.days === 0 ? null : () => moveBar(moved.id, -moved.days, 0)}
          onClose={() => setMoved(null)}
        />
      )}

      {sheet && (
        <PlantingSheet
          key={sheet.nonce}
          mode={sheet.mode}
          planting={sheet.planting}
          defaults={sheet.defaults}
          items={items}
          todayIso={todayIso}
          frost={frost}
          layout={layout}
          yieldRules={yieldRules}
          plantings={rows}
          findRows={findRows}
          rotations={rotations}
          seedLots={seedLots}
          seedLog={sheet.mode === "edit" ? (seedLogs[sheet.planting.id] ?? null) : null}
          onSeedLogged={(log) => setSeedLogs((prev) => ({ ...prev, [log.planting_id]: log }))}
          harvests={sheet.mode === "edit" ? harvests.filter((h) => h.planting_id === sheet.planting.id) : []}
          onHarvestsChange={(list) => {
            const id = sheet.planting?.id;
            if (id) setHarvests((prev) => [...prev.filter((h) => h.planting_id !== id), ...list]);
          }}
          tasks={sheet.mode === "edit" ? (taskMap[sheet.planting.id] ?? []) : []}
          people={people}
          locationReady={locationReady}
          onClose={() => setSheet(null)}
          onSaved={handleSaved}
          onDeleted={(id) => {
            setRows((prev) => prev.filter((p) => p.id !== id));
            setTaskRows((prev) => prev.filter((t) => t.planting_id !== id));
            setSheet(null);
          }}
          onCopy={(planting) => setSheet({ mode: "new", planting, nonce: Date.now() })}
        />
      )}
    </div>
  );
}
