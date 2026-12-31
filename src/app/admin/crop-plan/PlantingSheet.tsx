"use client";

import { seedLogAmount } from "@/lib/planting-calendar/seed-log-amount";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Copy, Loader2, Trash2, X } from "lucide-react";
import { AssigneePicker } from "@/components/admin/tasks/AssigneePicker";
import { LocationPicker } from "@/components/admin/tasks/LocationPicker";
import type { TaskPerson } from "@/lib/tasks/people";
import { TASK_PLACES, type TaskLocation, type TaskPlace } from "@/lib/tasks/location";
import {
  MILESTONE_META,
  QUANTITY_UNITS,
  QUANTITY_UNIT_LABELS,
  STATUS_CHOICES,
  STATUS_META,
  CARE_LATE_DAYS,
  CARE_TITLE_JOIN,
  aboutAmount,
  applyMilestone,
  careDueDate,
  daysToMaturityFor,
  diffDays,
  draftLaneKeys,
  estimateYield,
  expandSuccession,
  expectedYield,
  feetText,
  fieldSpan,
  inFrost,
  isIsoDate,
  nextAction,
  nextFirstFrost,
  parseRows,
  plantingCategoryForItem,
  plantingLabel,
  replan,
  rotationWarnings,
  rowShare,
  seedNeedFor,
  seedUnit,
  sizeFromTarget,
  splitOverRows,
  wantedSteps,
} from "@/lib/planting-calendar";
import { UNIT_TYPES } from "@/lib/constants";
import { HarvestLog } from "./HarvestLog";
import { YieldCard } from "./YieldCard";
import type {
  DateSpan,
  FieldLayout,
  FrostDates,
  GroundRotation,
  HarvestSize,
  PlanAnchor,
  PlanDraft,
  PlanField,
  PlantingRow,
  HarvestRecord,
  PlantingSeedLog,
  PlantingStatus,
  PlantingStep,
  PlantingTaskInfo,
  RowRoom,
  SeedLot,
  YieldRule,
} from "@/lib/planting-calendar";
import { addDaysISO } from "@/lib/utils";
import { chipClass, monthDay, relativeDays, shortDate } from "./format";
import type { CatalogItem, SaveResult, SheetDefaults } from "./types";

interface Props {
  mode: "new" | "edit";
  /** The planting being edited, or the one a new planting is copied from. */
  planting: PlantingRow | null;
  defaults?: SheetDefaults;
  items: CatalogItem[];
  todayIso: string;
  frost: FrostDates;
  layout: FieldLayout;
  yieldRules: YieldRule[];
  /** Every planting, to see which ones split a row with this one. */
  plantings: PlantingRow[];
  /** Numbered rows with room for `feet` (null = a whole row) through `span`, leaving out the planting being edited. */
  findRows: (span: DateSpan, feet: number | null, excludeId?: string) => RowRoom[];
  /** What has grown in each piece of ground, for the same-family note under Where. */
  rotations: GroundRotation[];
  /** Seed lots on the shelf, for the "Seed lot" picker. */
  seedLots: SeedLot[];
  /** What this planting has already taken off a lot (edit only). */
  seedLog: PlantingSeedLog | null;
  onSeedLogged: (log: PlantingSeedLog) => void;
  /** What this planting has given so far (edit only). */
  harvests: HarvestRecord[];
  onHarvestsChange: (records: HarvestRecord[]) => void;
  /** The tasks this planting already has on the task list (edit only). */
  tasks: PlantingTaskInfo[];
  /** People its tasks can go to — the farm owner first. */
  people: TaskPerson[];
  /** False until migration 112 has run — the quadrant / rows fields are then left out. */
  locationReady: boolean;
  onClose: () => void;
  onSaved: (rows: PlantingRow[], result?: SaveResult) => void;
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
  /** Feet of each row it takes; "" = the whole row. */
  bedFeet: string;
  quantity: string;
  quantity_unit: string;
  status: PlantingStatus;
  notes: string;
  /** The size it is picked at, when the crop has days to maturity for both; null = full size. */
  harvestSize: HarvestSize | null;
  /** The seed lot it is sown from; null = not picked. */
  seedId: string | null;
  /** Keep its sow / transplant / pull-out on the task list. */
  tasksOn: boolean;
  /** Who those tasks go to; empty = the farm owner. */
  taskPeople: string[];
}

const ANCHOR_STORAGE_KEY = "pf-planting-plan-from";
const TASKS_STORAGE_KEY = "pf-planting-tasks-on";

const STEP_LABELS: Record<PlantingStep, string> = { sow: "Sow", transplant: "Transplant", pull: "Pull out" };
/** "Sow", "Transplant", "Pull out" — or, for one of the crop's standard jobs, the job ("Weed"). */
const taskLabel = (t: PlantingTaskInfo) => (t.step === "care" ? (t.title.split(CARE_TITLE_JOIN)[0] ?? t.title) : STEP_LABELS[t.step]);
const TASK_STATUS_LABELS: Record<string, string> = {
  open: "On the list",
  snoozed: "Snoozed",
  completed: "Finished",
  cancelled: "Cancelled on the task list",
};

/** Whether new plantings put their steps on the task list — the choice made last time, on unless it was turned off. */
function rememberedTasksOn(): boolean {
  try {
    return window.localStorage.getItem(TASKS_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

const ANCHOR_CHOICES: { key: PlanAnchor; label: string; note: string }[] = [
  { key: "sow", label: "Sow date", note: "Dates are worked forward from the day it is sown." },
  { key: "transplant", label: "Transplant", note: "The transplant date holds; the tray sowing is worked back from it." },
  { key: "harvest", label: "First harvest", note: "The first harvest date holds; sowing and transplant are worked back from it." },
];

/** The "plan from" choice used last time, for a planting started from the Add button. */
function rememberedAnchor(): PlanAnchor {
  try {
    const saved = window.localStorage.getItem(ANCHOR_STORAGE_KEY);
    return saved === "harvest" ? "harvest" : "sow";
  } catch {
    return "sow";
  }
}

// The date planner stores the offset between first and last picks. The
// catalog, forecasts and the form count both dates, including a one-day cut.
const harvestOffset = (days: number) => Math.max(0, days - 1);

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
    harvestDays: harvestOffset(30),
    transplant_date: null,
    harvest_start: null,
    harvest_end: null,
    termination_date: "",
    where: defaults?.location_quadrant
      ? { location_place: "farm", location_quadrant: defaults.location_quadrant, location_rows: defaults.location_rows ?? null }
      : null,
    area: "",
    bedFeet: "",
    quantity: "",
    quantity_unit: "rows",
    status: "planned",
    notes: "",
    harvestSize: null,
    seedId: null,
    tasksOn: rememberedTasksOn(),
    taskPeople: [],
  };
  // Opened from a day or a row, the sow date is the point; from the Add
  // button, plan the way it was planned last time. Either way the first set
  // of dates is worked forward from the sow date so every field has a value.
  const anchor: PlanAnchor = defaults?.sow_date ? "sow" : rememberedAnchor();
  return { ...base, ...replan(base, "sow_date"), anchor };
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
    harvestDays: p.harvest_start && p.harvest_end ? Math.max(0, diffDays(p.harvest_start, p.harvest_end)) : harvestOffset(30),
    transplant_date: tray ? p.transplant_date : null,
    harvest_start: p.harvest_start,
    harvest_end: p.harvest_end,
    termination_date: p.termination_date ?? "",
    where:
      place || p.location_quadrant || p.location_rows
        ? { location_place: place, location_quadrant: p.location_quadrant, location_rows: p.location_rows }
        : null,
    area: p.location ?? "",
    bedFeet: typeof p.bed_feet === "number" && p.bed_feet > 0 ? feetText(p.bed_feet) : "",
    quantity: p.quantity === null || p.quantity === undefined ? "" : String(p.quantity),
    quantity_unit: p.quantity_unit ?? "rows",
    status: (STATUS_CHOICES as string[]).includes(p.status ?? "") ? (p.status as PlantingStatus) : "planned",
    notes: p.notes ?? "",
    harvestSize: p.harvest_size ?? null,
    seedId: p.seed_id ?? null,
    tasksOn: p.tasks_on === true,
    taskPeople: p.task_assignee_ids ?? [],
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
    harvest_size: f.harvestSize,
    seed_id: f.seedId,
    quantity: f.quantity === "" ? null : Number(f.quantity),
    quantity_unit: f.quantity_unit,
    location: f.area,
    // Only a planting in numbered rows has feet of row to count.
    bed_feet: f.where?.location_quadrant && Number(f.bedFeet) > 0 ? Number(f.bedFeet) : null,
    status: f.status,
    notes: f.notes,
    tasks_on: f.tasksOn,
    task_assignee_ids: f.taskPeople,
  };
  if (locationReady) {
    body.location_place = place;
    body.location_quadrant = f.where?.location_quadrant ?? null;
    body.location_rows = f.where?.location_rows ?? null;
  }
  return body;
}

/** The planting the form describes, for the helpers that read one (days in the ground, steps on the task list). */
function draftRow(f: FormState, id: string): PlantingRow {
  return {
    id,
    crop_name: f.crop_name,
    variety: f.variety || null,
    category: null,
    item_id: f.item_id,
    status: f.status,
    planting_stock: f.transplant ? "transplants" : "seeds",
    sow_date: f.sow_date || null,
    transplant_date: f.transplant ? f.transplant_date : null,
    harvest_start: f.harvest_start,
    harvest_end: f.harvest_end,
    termination_date: f.termination_date || null,
    days_to_maturity: f.daysToMaturity || null,
    quantity: null,
    quantity_unit: null,
    location: null,
    location_place: null,
    location_quadrant: null,
    location_rows: null,
    notes: null,
  };
}

const NOT_SAVED = "That didn't save. Check your connection, or sign in again if this keeps happening.";
const sectionTitle = "text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold";

/**
 * Bottom sheet for adding or changing one planting. Dates work themselves
 * out from the sow date — or back from the transplant or first-harvest date,
 * whichever "Plan from" holds (`replan`) — and stay editable by hand. A new planting
 * can repeat as a run of sowings; an existing one gets a one-tap "mark the
 * next step done". With "Task list" on, saving puts its sow / transplant /
 * pull-out on the farm task list and keeps them on the planting's dates.
 */
export function PlantingSheet({
  mode,
  planting,
  defaults,
  items,
  todayIso,
  frost,
  layout,
  yieldRules,
  plantings,
  findRows,
  rotations,
  seedLots,
  seedLog,
  onSeedLogged,
  harvests,
  onHarvestsChange,
  tasks,
  people,
  locationReady,
  onClose,
  onSaved,
  onDeleted,
  onCopy,
}: Props) {
  const [form, setForm] = useState<FormState>(() =>
    planting
      ? {
          ...formFromPlanting(planting),
          // A copy is a new sowing: not started yet, and on the task list like other new plantings.
          ...(mode === "new" ? { status: "planned" as const, tasksOn: rememberedTasksOn() } : {}),
        }
      : blankForm(todayIso, defaults),
  );
  const [clearingDays, setClearingDays] = useState(false);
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

  const anchor: PlanAnchor = form.anchor ?? "sow";
  function chooseAnchor(next: PlanAnchor) {
    set({ anchor: next });
    if (mode === "new" && next !== "transplant") {
      try {
        window.localStorage.setItem(ANCHOR_STORAGE_KEY, next);
      } catch {
        // ignore
      }
    }
  }
  /** Direct-seeded plantings have no transplant date to hold. */
  const setMethod = (transplant: boolean) =>
    plan({ transplant, ...(!transplant && anchor === "transplant" ? { anchor: "sow" as const } : {}) }, "transplant");

  // Worked back from a date that is too close: the sowing should already have happened.
  const sowLateBy =
    anchor !== "sow" && form.status === "planned" && isIsoDate(form.sow_date) && form.sow_date < todayIso
      ? diffDays(form.sow_date, todayIso)
      : 0;
  // Tender summer crops are often picked until the first frost ends them.
  const frostEnd =
    isIsoDate(form.harvest_start) && !inFrost(form.harvest_start, frost) ? nextFirstFrost(form.harvest_start, frost) : null;

  // ── Room in the rows ──────────────────────────────────────────────
  const [showRows, setShowRows] = useState(false);
  const quadrant = form.where?.location_quadrant ?? null;
  const rowLength = quadrant ? (layout.quadrants[quadrant]?.rowFeet ?? null) : null;
  const feetWanted = Number(form.bedFeet) > 0 ? Number(form.bedFeet) : null;
  /** The days it is in the ground, as the dates on the form have it. */
  const groundSpan = fieldSpan(draftRow(form, planting?.id ?? "draft"));
  const roomyRows = showRows && groundSpan ? findRows(groundSpan, feetWanted, planting?.id) : [];
  const roomyShown = quadrant ? roomyRows.filter((r) => r.quadrant === quadrant) : roomyRows;

  const pickedItem = form.item_id ? items.find((i) => i.id === form.item_id) : undefined;
  // Rotation (build 21): the ground chosen, where the last crop out was the same family.
  const sameFamily = rotationWarnings(
    {
      id: mode === "edit" ? (planting?.id ?? null) : null,
      family: pickedItem?.plant_family ?? null,
      span: groundSpan,
      laneKeys: draftLaneKeys({
        ...draftRow(form, planting?.id ?? "draft"),
        location: form.area || null,
        location_place: form.where?.location_place ?? null,
        location_quadrant: quadrant,
        location_rows: form.where?.location_rows ?? null,
      }),
    },
    rotations,
  );
  const query = form.crop_name.trim().toLowerCase();
  const suggestions = !query || pickedItem?.name.toLowerCase() === query
    ? []
    : items.filter((item) => item.name.toLowerCase().includes(query)).slice(0, 6);

  function pickItem(item: CatalogItem) {
    setForm((f) => {
      const next: FormState = {
        ...f,
        crop_name: item.name,
        item_id: item.id,
        category: plantingCategoryForItem(item.category),
        // A lot of another crop cannot be the seed for this one.
        seedId: f.item_id === item.id ? f.seedId : null,
      };
      // Only a brand-new planting takes the catalog's timing; an existing one keeps its dates.
      if (mode !== "new" || planting) return next;
      next.transplant = item.sow_method === "transplant";
      next.harvestSize = null;
      if (item.days_to_maturity && item.days_to_maturity > 0) next.daysToMaturity = item.days_to_maturity;
      if (item.indoor_start_weeks && item.indoor_start_weeks > 0) next.trayDays = item.indoor_start_weeks * 7;
      if (item.harvest_window_days && item.harvest_window_days > 0) next.harvestDays = harvestOffset(item.harvest_window_days);
      if (!next.transplant && next.anchor === "transplant") next.anchor = "sow";
      // The numbers changed, not a date: whichever date "Plan from" holds stays put.
      return { ...next, ...replan(next, "daysToMaturity") };
    });
  }

  /** Full size or baby: the crop's days to maturity for that size replace the number on the form. */
  const sizeDays = {
    full: pickedItem ? daysToMaturityFor(pickedItem, "full") : null,
    baby: pickedItem ? daysToMaturityFor(pickedItem, "baby") : null,
  };
  function chooseSize(size: HarvestSize) {
    const days = sizeDays[size];
    if (!days) return;
    plan({ daysToMaturity: days }, "daysToMaturity");
    set({ harvestSize: size });
  }

  // ── Seed (build 5) ────────────────────────────────────────────────
  /** Lots of this crop with seed in them, plus the one already picked even if it has run out. */
  const lotsOfCrop = pickedItem
    ? seedLots.filter((l) => l.itemId === pickedItem.id && ((l.onHand > 0 && l.status !== "exhausted" && l.status !== "discarded") || l.id === form.seedId))
    : [];
  /** The lot saved on the planting — the one a "mark sown" takes seed from. */
  const savedLot = planting?.seed_id ? (seedLots.find((l) => l.id === planting.seed_id) ?? null) : null;
  const lotUnit = savedLot ? seedUnit(savedLot.unit) : "";
  /** Seeds this planting takes, when the crop's numbers and the planting's feet or plant count allow it. */
  // A hint must never turn into an explicit debit. The server rechecks
  // the saved crop and measured layout when no amount is supplied.
  const seedsForPlanting = mode === "edit" && planting && lotUnit === "seeds" ?
    seedNeedFor(planting, items.find(i => i.id === planting.item_id) ?? null, { quadrants:{} }).seeds : null;
  const [seedUsed, setSeedUsed] = useState("");
  const seedAmount = seedLogAmount(Number(seedUsed));
  const checkSeedLog = seedLog && ((!!planting?.seed_id && seedLog.seed_id !== planting.seed_id) || !(seedLog.amount_used > 0));
  const [seedBusy, setSeedBusy] = useState(false);
  const isSown = mode === "edit" && !!planting && !!planting.sow_date && !["planned", "cancelled"].includes(planting.status ?? "planned");
  async function logSeed() {
    if (!planting || !savedLot || seedLog || seedAmount === null) return;
    setSeedBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/seeds/${savedLot.id}/sowings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount_used: seedAmount, planting_id: planting.id, sown_on: planting.sow_date }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sowing?.id) throw new Error(json.error ?? NOT_SAVED);
      onSeedLogged({ planting_id: planting.id, seed_id: savedLot.id, amount_used: seedAmount, sown_on: planting.sow_date ?? todayIso });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't log the seed.");
    } finally {
      setSeedBusy(false);
    }
  }

  // ── Size it from what the kitchen needs (build 20) ────────────────
  const [sizePerWeek, setSizePerWeek] = useState("");
  const [sizeWeeks, setSizeWeeks] = useState("");
  const unitLabel = (unit: string | null) => UNIT_TYPES.find((u) => u.value === unit)?.label ?? unit ?? "";
  const sizeable = !!pickedItem?.yield_per_row_ft && !!pickedItem.harvest_window_days && !!pickedItem.yield_unit;
  const sized = pickedItem && sizeable ? sizeFromTarget(pickedItem, { perWeek: Number(sizePerWeek), weeks: Number(sizeWeeks) }) : null;
  const rowsChosen = quadrant ? parseRows(form.where?.location_rows).length : 0;
  const sizedRows = sized ? splitOverRows(sized.feetPerSowing, rowLength, rowsChosen) : null;
  const repeatIssue = mode === "new" && sized && sized.sowings > 1
    ? sized.everyDays > 365 ? "These sowings are more than a year apart. Add them individually."
      : sized.sowings > 26 ? "The calendar accepts up to 26 sowings at once. Shorten the request and plan the rest separately." : null
    : null;
  function applySize() {
    if (!sized || !sizedRows || repeatIssue) return;
    // An amount in row feet is read as feet of EACH row, so it is only filled in when one row is enough.
    const fillAmount = (form.quantity === "" || (form.quantity_unit === "row_ft" && mode === "new")) && sizedRows.rows === 1;
    setForm((f) => {
      const next = {
        ...f,
        bedFeet: feetText(sizedRows.feetEach),
        harvestDays: harvestOffset(sized.harvestDays),
        ...(fillAmount ? { quantity: String(sized.feetPerSowing), quantity_unit: "row_ft" } : {}),
      };
      return { ...next, ...replan(next, "harvestDays") };
    });
    if (mode === "new") {
      setRepeatOn(sized.sowings > 1);
      if (sized.sowings > 1) {
        setRepeatEvery(sized.everyDays);
        setRepeatCount(sized.sowings);
      }
    }
  }
  // Units for a harvest added by hand: the crop's own first, then every other one.
  const harvestUnits = Array.from(
    new Set([
      ...(pickedItem?.yield_unit ? [pickedItem.yield_unit] : []),
      ...(pickedItem?.unit_type ?? "").split(",").map((u) => u.trim().toLowerCase()).filter(Boolean),
      ...UNIT_TYPES.map((u) => u.value as string),
    ]),
  );
  /** What the planting on the form should give, when the crop's yield and the feet of row are known. */
  const drafted: PlantingRow = {
    ...draftRow(form, planting?.id ?? "draft"),
    bed_feet: Number(form.bedFeet) > 0 ? Number(form.bedFeet) : null,
    quantity: form.quantity === "" ? null : Number(form.quantity),
    quantity_unit: form.quantity_unit,
    location_quadrant: quadrant,
    location_rows: form.where?.location_rows ?? null,
  };
  const expected = pickedItem ? expectedYield(drafted, pickedItem, layout) : null;
  /** Our estimate, for a crop with no yield per foot of its own entered. */
  const guess = expected ? null : estimateYield(drafted, yieldRules, layout, rowShare(drafted, plantings));

  const repeatDates = useMemo(
    () =>
      repeatOn && Number.isInteger(repeatEvery) && repeatEvery >= 1 && repeatEvery <= 365 && isIsoDate(form.sow_date)
        ? expandSuccession({ sow_date: form.sow_date }, repeatEvery, repeatCount).map((r) => r.sow_date as string)
        : [],
    [repeatOn, form.sow_date, repeatEvery, repeatCount],
  );

  async function save() {
    if (!form.crop_name.trim()) {
      setError("Give the planting a crop name.");
      return;
    }
    if (mode === "new" && repeatOn && (!Number.isInteger(repeatCount) || repeatCount < 2 || repeatCount > 26 ||
        !Number.isInteger(repeatEvery) || repeatEvery < 1 || repeatEvery > 365)) {
      setError("Choose 2 to 26 sowings spaced 1 to 365 days apart, or turn off repeat.");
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
      if (mode === "new") {
        try {
          window.localStorage.setItem(TASKS_STORAGE_KEY, form.tasksOn ? "on" : "off");
        } catch {
          // ignore
        }
      }
      onSaved(saved, json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the planting.");
      setBusy(null);
    }
  }

  async function markDone() {
    if (!planting || !next) return;
    if (next.kind === "sow" && savedLot && !seedLog && seedUsed !== "" && seedAmount === null) {
      setError("Enter a positive seed amount that rounds to at least 0.01, or clear the field for automatic calculation.");
      return;
    }
    setBusy("done");
    setError(null);
    try {
      const res = await fetch(`/api/plantings/${planting.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...applyMilestone(planting, next.kind, doneOn),
          // Sowing from a picked lot: the amount it took, in the lot's unit.
          ...(next.kind === "sow" && savedLot && !seedLog && seedAmount !== null ? { seed_used: seedAmount } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data?.id) throw new Error(json.error ?? NOT_SAVED);
      onSaved([json.data], json);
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

  // ── Its steps on the task list ────────────────────────────────────
  const owner = people.find((p) => p.role === "admin") ?? null;
  const personName = (id: string) => people.find((p) => p.id === id)?.name ?? "Someone";
  /** The steps the dates on the form would put on the task list, in order. */
  const stepsOnForm = (Object.entries(
    wantedSteps({
      ...draftRow(form, planting?.id ?? "draft"),
      tasks_on: true,
    }),
  ) as [PlantingStep, ReturnType<typeof wantedSteps>[PlantingStep]][]).filter(([, want]) => want.state === "open");
  /** The crop's standard jobs (weed at day 14…) as the dates on the form would date them. */
  const careOnForm = (pickedItem?.standard_tasks ?? []).flatMap((job) => {
    const due = careDueDate(draftRow(form, planting?.id ?? "draft"), job);
    return due && due >= addDaysISO(todayIso, -CARE_LATE_DAYS) ? [{ label: job.title, due }] : [];
  });
  const addsOnSave = [
    ...stepsOnForm.flatMap(([step, want]) => (want.state === "open" ? [{ label: STEP_LABELS[step], due: want.due }] : [])),
    ...(form.status === "terminated" ? [] : careOnForm),
  ].sort((a, b) => a.due.localeCompare(b.due));
  const farmNoQuadrant = form.where?.location_place === "farm" && !form.where.location_quadrant;
  const title = mode === "edit" && planting ? plantingLabel(planting) : planting ? "Copy as a new sowing" : "New planting";

  return (
    // !mt-0: the calendar spaces its children with space-y-6, which would push
    // this backdrop 24px down and leave a strip of the page tappable above it.
    <div className="fixed inset-0 !mt-0 bg-black/50 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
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
          {guess && <YieldCard estimate={guess} />}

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
              {next.kind === "sow" && savedLot && !seedLog && (
                <div className="flex items-end gap-2">
                  <div className="w-32">
                    <label className="form-label" htmlFor="pc-seed-used">Seed used ({lotUnit})</label>
                    <input
                      id="pc-seed-used"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={seedUsed}
                      onChange={(e) => setSeedUsed(e.target.value)}
                      placeholder={seedsForPlanting ? "Auto · " + seedsForPlanting : "Optional"}
                      className="input-field"
                    />
                  </div>
                  <p className="flex-1 text-[11px] text-farm-muted leading-snug pb-1">
                    {savedLot.variety ?? "Selected lot"} · {Number(savedLot.onHand.toFixed(2))} {lotUnit} on hand.
                    {" "}Leave blank to calculate from saved quantities and rates when available.
                  </p>
                </div>
              )}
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
            {lotsOfCrop.length > 0 && (
              <div>
                <label className="form-label" htmlFor="pc-seed">
                  Seed lot <span className="normal-case tracking-normal text-farm-muted">· optional</span>
                </label>
                <select
                  id="pc-seed"
                  value={form.seedId ?? ""}
                  onChange={(e) => {
                    const lot = lotsOfCrop.find((l) => l.id === e.target.value);
                    // Picking a lot names the variety when none was typed.
                    set({ seedId: lot?.id ?? null, ...(lot?.variety && !form.variety.trim() ? { variety: lot.variety } : {}) });
                  }}
                  className="input-field"
                >
                  <option value="">Not picked</option>
                  {lotsOfCrop.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.variety ?? "Unnamed"} · {Number(l.onHand.toFixed(2))} {seedUnit(l.unit)}
                      {l.packedForYear ? ` · packed ${l.packedForYear}` : ""}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-farm-muted leading-snug">
                  With a lot picked, marking the sowing done takes the seed it used off that lot.
                </p>
              </div>
            )}
            {checkSeedLog && <p role="alert" className="text-sm font-semibold text-amber-900">
              The linked seed record has no usable amount or belongs to another lot. Review the seed log before recording any use.
            </p>}
            {isSown && savedLot && !checkSeedLog && (
              <div className="rounded-xl border border-farm-dark/10 p-3 space-y-2">
                {seedLog ? (
                  <p className="text-sm text-farm-dark">
                    Seed used: {Number(seedLog.amount_used.toFixed(2))} {lotUnit} of {savedLot.variety ?? "the lot"}
                    <span className="text-farm-muted"> · logged for {shortDate(seedLog.sown_on)}</span>
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-farm-dark">No use of {savedLot.variety ?? "the lot"} is linked to this sowing. Check the seed log before adding an entry.</p>
                    <div className="flex items-end gap-2">
                      <div className="w-32">
                        <label className="form-label" htmlFor="pc-seed-log">Seed used ({lotUnit})</label>
                        <input
                          id="pc-seed-log"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="any"
                          value={seedUsed}
                          onChange={(e) => setSeedUsed(e.target.value)}
                          className="input-field"
                        />
                      </div>
                      <button
                        type="button"
                        title="Log the amount in the lot's unit"
                        onClick={logSeed}
                        disabled={seedBusy || seedAmount === null}
                        className="min-h-[44px] px-3 rounded-md border border-pf-master-gold/30 text-sm text-farm-dark hover:bg-farm-cream inline-flex items-center gap-2 disabled:opacity-40"
                      >
                        {seedBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                        Log it
                      </button>
                    </div>
                    {seedUsed !== "" && seedAmount === null && <p role="alert" className="text-sm text-amber-900">
                      Check the unit and amount. The log records positive amounts to two decimal places.
                    </p>}
                  </>
                )}
              </div>
            )}
          </section>

          {/* Dates */}
          <section className="space-y-3">
            <h4 className={sectionTitle}>Timing</h4>
            <div className="flex gap-2" role="group" aria-label="How it is started">
              <button type="button" aria-pressed={!form.transplant} onClick={() => setMethod(false)} className={`${chipClass(!form.transplant)} flex-1`}>
                Direct seed
              </button>
              <button type="button" aria-pressed={form.transplant} onClick={() => setMethod(true)} className={`${chipClass(form.transplant)} flex-1`}>
                Start in trays
              </button>
            </div>
            <div>
              <p className="form-label" id="pc-anchor-label">Plan from</p>
              <div className="flex gap-2" role="group" aria-labelledby="pc-anchor-label">
                {ANCHOR_CHOICES.filter((c) => c.key !== "transplant" || form.transplant).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    aria-pressed={anchor === c.key}
                    onClick={() => chooseAnchor(c.key)}
                    className={`${chipClass(anchor === c.key)} flex-1`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-farm-muted leading-snug">
                {ANCHOR_CHOICES.find((c) => c.key === anchor)?.note}
              </p>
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
            {sizeDays.full && sizeDays.baby && (
              <div>
                <p className="form-label" id="pc-size-label">Picked at</p>
                <div className="flex gap-2" role="group" aria-labelledby="pc-size-label">
                  {(["full", "baby"] as const).map((size) => {
                    const active = (form.harvestSize ?? "full") === size && form.daysToMaturity === sizeDays[size];
                    return (
                      <button key={size} type="button" aria-pressed={active} onClick={() => chooseSize(size)} className={`${chipClass(active)} flex-1`}>
                        {size === "full" ? "Full size" : "Baby"}
                        <span className={`ml-1 font-normal ${active ? "text-white/80" : "text-farm-muted"}`}>{sizeDays[size]} days</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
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
                  min={1}
                  max={730}
                  step={1}
                  value={clearingDays ? "" : form.harvestDays + 1}
                  onBlur={() => setClearingDays(false)}
                  onChange={(e) => {
                    const days = e.target.valueAsNumber;
                    const valid = Number.isSafeInteger(days) && days >= 1 && days <= 730;
                    setClearingDays(!valid);
                    if (valid) plan({ harvestDays: harvestOffset(days) }, "harvestDays");
                  }}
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
            {frostEnd && frostEnd !== form.harvest_end && (
              <button
                type="button"
                onClick={() => plan({ harvest_end: frostEnd }, "harvest_end")}
                className="min-h-[44px] px-3 rounded-md border border-pf-master-gold/30 text-sm text-farm-dark hover:bg-farm-cream"
              >
                Pick until first frost ({monthDay(frostEnd)})
              </button>
            )}
            {sowLateBy > 0 && (
              <p role="status" className="rounded-xl border border-amber-700/15 bg-amber-50 px-3 py-2 text-xs text-amber-800 leading-snug">
                To make that date this needed sowing on {shortDate(form.sow_date)} — {sowLateBy} day{sowLateBy === 1 ? "" : "s"} ago.
                Move the date later, or shorten the days if it is going in as bigger plants.
              </p>
            )}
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
            {locationReady && form.where?.location_place === "farm" && (
              <div className="space-y-3">
                {quadrant && (
                  <div>
                    <label className="form-label" htmlFor="pc-feet">
                      Feet of each row <span className="normal-case tracking-normal text-farm-muted">· optional</span>
                    </label>
                    <input
                      id="pc-feet"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={rowLength ?? 500}
                      step={0.5}
                      value={form.bedFeet}
                      onChange={(e) => set({ bedFeet: e.target.value })}
                      placeholder={rowLength ? `Whole row (${feetText(rowLength)} ft)` : "Whole row"}
                      className="input-field"
                    />
                    <p className="mt-1 text-[11px] text-farm-muted leading-snug">
                      Leave empty when it fills the row. With feet entered, other crops can share the row until it is full.
                    </p>
                  </div>
                )}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowRows((v) => !v)}
                    aria-expanded={showRows}
                    className="min-h-[44px] px-3 rounded-md border border-pf-master-gold/30 text-sm text-farm-dark hover:bg-farm-cream"
                  >
                    {showRows ? "Hide rows with room" : "Find a row with room"}
                  </button>
                  {showRows && (
                    <div className="mt-2">
                      {!groundSpan ? (
                        <p className="text-xs text-farm-muted">Set the dates first, so the rows can be checked for those days.</p>
                      ) : roomyShown.length === 0 ? (
                        <p className="text-xs text-amber-800">
                          No row{quadrant ? ` in quadrant ${quadrant}` : ""} has {feetWanted ? `${feetText(feetWanted)} ft` : "a whole row"} free for{" "}
                          {monthDay(groundSpan.start)} – {monthDay(groundSpan.end)}.
                          {quadrant ? " Clear the quadrant to look across the whole field." : ""}
                        </p>
                      ) : (
                        <>
                          <p className="text-[11px] text-farm-muted mb-1.5">
                            Free for {monthDay(groundSpan.start)} – {monthDay(groundSpan.end)}
                            {quadrant ? `, quadrant ${quadrant}` : ""}. Tap one to use it.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {roomyShown.slice(0, 12).map((r) => (
                              <button
                                key={r.laneKey}
                                type="button"
                                onClick={() => {
                                  set({ where: { location_place: "farm", location_quadrant: r.quadrant, location_rows: String(r.row) } });
                                  setShowRows(false);
                                }}
                                className={chipClass(false)}
                              >
                                Q{r.quadrant} · Row {r.row}
                                {r.free !== null && <span className="ml-1 text-farm-muted font-normal">{feetText(r.free)} ft</span>}
                              </button>
                            ))}
                          </div>
                          {roomyShown.length > 12 && (
                            <p className="mt-1 text-[11px] text-farm-muted">+{roomyShown.length - 12} more rows have room.</p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            {sameFamily.map((w) => (
              <p key={w.where} role="status" className="rounded-xl border border-amber-700/15 bg-amber-50 px-3 py-2 text-xs text-amber-800 leading-snug">
                {w.where}: this follows {w.after} (out {monthDay(w.until)}) — the same family, {w.familyLabel.toLowerCase()}.
              </p>
            ))}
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

          {/* What it has given — once it is in the ground, or as soon as anything is recorded */}
          {mode === "edit" && planting && (harvests.length > 0 || (planting.status !== "planned" && planting.status !== "cancelled")) && (
            <HarvestLog
              plantingId={planting.id}
              records={harvests}
              units={harvestUnits}
              expected={expected}
              todayIso={todayIso}
              onChange={onHarvestsChange}
            />
          )}

          {/* Size it from what the kitchen needs — needs the crop's yield per foot and harvest length */}
          {pickedItem && (
            <section className="space-y-3">
              <h4 className={sectionTitle}>What it should give</h4>
              {expected && (
                <p className="text-sm text-farm-dark">
                  About {aboutAmount(expected.total)} {unitLabel(expected.unit)} from {feetText(expected.feet)} ft of row
                  <span className="text-farm-muted">
                    {" "}
                    · about {aboutAmount(expected.perWeek)} a week for {Math.max(1, Math.round(expected.days / 7))} week
                    {Math.round(expected.days / 7) > 1 ? "s" : ""}
                  </span>
                </p>
              )}
              {sizeable ? (
                <div className="rounded-xl border border-farm-dark/10 p-3 space-y-3">
                  <p className="text-sm text-farm-dark">Calculate row feet from kitchen demand</p>
                  <div className="grid grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="form-label" htmlFor="pc-size-week">{unitLabel(pickedItem.yield_unit)} a week</label>
                      <input
                        id="pc-size-week"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="any"
                        value={sizePerWeek}
                        onChange={(e) => setSizePerWeek(e.target.value)}
                        placeholder="e.g. 12"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="pc-size-weeks">For (weeks)</label>
                      <input
                        id="pc-size-weeks"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={sizeWeeks}
                        onChange={(e) => setSizeWeeks(e.target.value)}
                        placeholder="e.g. 8"
                        className="input-field"
                      />
                    </div>
                  </div>
                  {sized && sizedRows && (
                    <>
                      <p role="status" className="text-sm text-farm-dark leading-snug">
                        <span className="font-medium">
                          {sized.sowings === 1 ? "1 sowing" : `${sized.sowings} sowings, ${sized.everyDays} days apart`}
                        </span>{" "}
                        · {sized.feetPerSowing} ft of row{sized.sowings === 1 ? "" : " each"}
                        {sizedRows.rows > 1 ? ` (${sizedRows.rows} rows, ${feetText(sizedRows.feetEach)} ft of each)` : ""}.
                        {sized.sowings * sized.harvestDays > Math.round(Number(sizeWeeks) * 7) &&
                          " The last harvest continues beyond the requested weeks. Allow for extra produce and row space."}
                        {mode === "edit" && sized.sowings > 1 ? " This planting is one of them. Add the others as their own plantings." : ""}
                        {sizedRows.rows > Math.max(1, rowsChosen) && quadrant ? " Pick that many rows under Where." : ""}
                      </p>
                      {repeatIssue && <p role="alert" className="text-sm text-amber-900">{repeatIssue}</p>}
                      <button
                        type="button"
                        disabled={!!repeatIssue}
                        onClick={applySize}
                        className="min-h-[44px] px-3 rounded-md border border-pf-master-gold/30 text-sm text-farm-dark hover:bg-farm-cream disabled:opacity-50"
                      >
                        Use these numbers
                      </button>
                    </>
                  )}
                  <p className="text-[11px] text-farm-muted leading-snug">
                    Each foot of {pickedItem.name} yields about {aboutAmount(pickedItem.yield_per_row_ft ?? 0)}{" "}
                    {unitLabel(pickedItem.yield_unit)} over {pickedItem.harvest_window_days} days. The estimate spreads that yield
                    evenly and rounds up to whole feet for each sowing.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-farm-muted leading-snug">
                  To use your own numbers, or size a planting from what the kitchen needs, {pickedItem.name} needs a yield per
                  foot of row and a harvest length. Enter them under Growing defaults on the Crops view.
                </p>
              )}
            </section>
          )}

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
                      <span className="block">The selected status applies to the first sowing. Later sowings start as planned.</span>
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

          {/* Task list */}
          <section className="space-y-3">
            <h4 className={sectionTitle}>Task list</h4>
            <label className="flex items-center gap-3 min-h-[44px]">
              <input
                type="checkbox"
                checked={form.tasksOn}
                onChange={(e) => set({ tasksOn: e.target.checked })}
                className="w-5 h-5 accent-farm-green"
              />
              <span className="text-sm text-farm-dark">
                Put its sow, transplant and pull-out on the task list
                {(pickedItem?.standard_tasks.length ?? 0) > 0 ? ", with the crop's standard jobs" : ""}
              </span>
            </label>
            {form.tasksOn ? (
              <>
                {/* The first chip is the farm owner (nobody picked), so the owner is not listed a second time. */}
                <AssigneePicker
                  people={people.filter((p) => p.role !== "admin")}
                  value={form.taskPeople.filter((id) => id !== owner?.id)}
                  onChange={(ids) => set({ taskPeople: ids ?? [] })}
                  autoHint={owner?.name ?? "Farm owner"}
                  label="Tasks go to"
                />
                {tasks.length > 0 ? (
                  <ul className="rounded-xl border border-farm-dark/10 divide-y divide-farm-dark/5 overflow-hidden">
                    {tasks.map((t) => (
                      <li key={t.id}>
                        <Link
                          href={`/admin/tasks/${t.id}/edit`}
                          className="flex items-center justify-between gap-3 min-h-[44px] px-3 py-2 hover:bg-farm-cream/50"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm text-farm-dark truncate">
                              {taskLabel(t)} · {shortDate(t.due_date)}
                            </span>
                            <span className="block text-[11px] text-farm-muted truncate">
                              {t.assignee_ids.length > 0 ? t.assignee_ids.map(personName).join(", ") : (owner?.name ?? "Farm owner")}
                            </span>
                          </span>
                          <span
                            className={`text-[11px] whitespace-nowrap ${t.status === "completed" ? "text-farm-green" : t.status === "cancelled" ? "text-amber-800" : "text-farm-muted"}`}
                          >
                            {TASK_STATUS_LABELS[t.status] ?? t.status}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  form.status !== "terminated" && (
                    <p className="text-xs text-farm-muted leading-relaxed">
                      {addsOnSave.length > 0 ? (
                        <>
                          <span className="text-farm-dark font-medium">Saving adds:</span>{" "}
                          {addsOnSave.map((t) => `${t.label} ${monthDay(t.due)}`).join(" · ")}
                        </>
                      ) : (
                        "Nothing to add yet — every step with a date is already done."
                      )}
                    </p>
                  )
                )}
                <p className="text-[11px] text-farm-muted leading-snug">
                  Moving a date here moves its task. Finishing a task on the task list records that day here and moves the
                  later dates. A task cancelled on the task list stays cancelled. Like every task, one due this week is
                  listed in the Monday chef update.
                </p>
              </>
            ) : (
              <p className="text-[11px] text-farm-muted leading-snug">
                Off: this planting stays on the calendar only{tasks.some((t) => t.status === "open") ? ", and its open tasks leave the task list when you save" : ""}.
              </p>
            )}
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
