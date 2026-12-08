"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Loader2, Plus, StickyNote } from "lucide-react";
import { TaskPhotoField } from "@/components/admin/tasks/TaskPhotoField";
import { uploadNotePhoto } from "@/lib/photo-upload";
import {
  MILESTONE_META,
  WALK_HORIZON_DAYS,
  applyMilestone,
  extendHarvest,
  feetPerRow,
  feetText,
  nextAction,
  notesForStop,
  plantingCategoryForItem,
  plantingFoundOnWalk,
  plantingLabel,
  pushDates,
  stageOn,
  walkActions,
} from "@/lib/planting-calendar";
import type { MilestoneKind, PlantingRow, RowNote, WalkGroup, WalkStop } from "@/lib/planting-calendar";
import { addDaysISO, cn } from "@/lib/utils";
import { chipClass, monthDay, relativeDays, shortDate } from "./format";
import type { CatalogItem, SaveResult, SheetDefaults } from "./types";

interface Props {
  groups: WalkGroup[];
  notes: RowNote[];
  items: CatalogItem[];
  todayIso: string;
  onOpen: (id: string) => void;
  /** Open the full planting sheet for a row ("More details"). */
  onAddFull: (defaults: SheetDefaults) => void;
  /** Save a change to a planting; resolves to an error message, or null when it saved. */
  onPatch: (id: string, patch: Partial<PlantingRow>) => Promise<string | null>;
  /** A planting was added on the walk. */
  onAdded: (rows: PlantingRow[], result?: SaveResult) => void;
  /** A note was saved, or turned into a task. */
  onNote: (note: RowNote) => void;
}

/** What the one-tap button says once the step is on record. */
const DONE_BUTTON: Record<MilestoneKind, string> = {
  sow: "Sowed",
  transplant: "Transplanted",
  harvest_start: "First harvest",
  pull: "Pulled",
};
const DONE_TEXT: Record<MilestoneKind, string> = {
  sow: "Marked sown today",
  transplant: "Marked transplanted today",
  harvest_start: "Harvest started today",
  pull: "Marked pulled out today",
};

const STAGE_TONE: Record<string, string> = {
  planned: "bg-blue-50 text-blue-700",
  tray: "bg-blue-50 text-blue-700",
  growing: "bg-farm-green-light text-farm-green",
  harvest: "bg-amber-50 text-amber-800",
  holding: "bg-gray-100 text-gray-600",
  over: "bg-red-50 text-red-700",
};

const SOWN_ABOUT: { label: string; daysAgo: number }[] = [
  { label: "This week", daysAgo: 3 },
  { label: "2 weeks ago", daysAgo: 14 },
  { label: "A month ago", daysAgo: 30 },
  { label: "2 months ago", daysAgo: 60 },
  { label: "3 months ago", daysAgo: 90 },
];

/** A step this many days off (or late) gets its one-tap "done" button — things do come ready a few weeks early. */
const DONE_WITHIN_DAYS = 30;

const NOT_SAVED = "That didn't save. Sign in again if this keeps happening.";
const smallButton =
  "min-h-[44px] px-3 rounded-xl border text-sm font-medium whitespace-nowrap disabled:opacity-40 inline-flex items-center justify-center gap-1.5";

/** What an action changed, so it can be put back. */
interface Flash {
  stopKey: string;
  plantingId: string;
  text: string;
  undo: Partial<PlantingRow>;
}

function previous(p: PlantingRow, patch: Partial<PlantingRow>): Partial<PlantingRow> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(patch) as (keyof PlantingRow)[]) out[key] = p[key] ?? null;
  return out as Partial<PlantingRow>;
}

/**
 * The field walk: the farm row by row, in the order it is walked. Each row
 * says what is in it today; one tap records what happened; an empty row
 * takes "what's here"; a note with a photo stays with the row.
 */
export function PlantingWalk({ groups, notes, items, todayIso, onOpen, onAddFull, onPatch, onAdded, onNote }: Props) {
  const [plantedOnly, setPlantedOnly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [problem, setProblem] = useState<{ stopKey: string; text: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [noting, setNoting] = useState<string | null>(null);

  const planted = groups.reduce((n, g) => n + g.stops.filter((s) => s.plantings.length > 0).length, 0);
  const total = groups.reduce((n, g) => n + g.stops.length, 0);

  async function act(stop: WalkStop, planting: PlantingRow, patch: Partial<PlantingRow>, text: string) {
    if (Object.keys(patch).length === 0) return;
    setBusy(planting.id);
    setProblem(null);
    const error = await onPatch(planting.id, patch);
    setBusy(null);
    if (error) setProblem({ stopKey: stop.key, text: error });
    else setFlash({ stopKey: stop.key, plantingId: planting.id, text, undo: previous(planting, patch) });
  }

  async function undo() {
    if (!flash) return;
    setBusy(flash.plantingId);
    const error = await onPatch(flash.plantingId, flash.undo);
    setBusy(null);
    if (error) setProblem({ stopKey: flash.stopKey, text: error });
    else setFlash(null);
  }

  return (
    <section className="space-y-4" aria-label="Field walk">
      <div className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm px-4 py-3 space-y-3">
        <p className="text-xs text-farm-muted leading-relaxed">
          <span className="text-farm-dark font-medium">{planted}</span> of {total} places have something in them today. Tap what happened as
          you pass each row; add what is already growing where the calendar shows nothing.
        </p>
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <a
              key={g.key}
              href={`#walk-${g.key}`}
              className="min-h-[44px] px-3 rounded-md border border-pf-master-gold/30 bg-white text-sm font-medium text-farm-dark hover:bg-farm-cream inline-flex items-center"
            >
              {g.label.replace("Quadrant ", "Q")}
            </a>
          ))}
          <button type="button" aria-pressed={plantedOnly} onClick={() => setPlantedOnly((v) => !v)} className={chipClass(plantedOnly)}>
            Planted rows only
          </button>
        </div>
      </div>

      {groups.map((group) => {
        const stops = plantedOnly ? group.stops.filter((s) => s.plantings.length > 0) : group.stops;
        return (
          <div key={group.key} id={`walk-${group.key}`} className="scroll-mt-4">
            <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold mb-2 px-1">
              {group.label} · {group.stops.filter((s) => s.plantings.length > 0).length} of {group.stops.length} planted
            </h3>
            {stops.length === 0 ? (
              <p className="text-sm text-farm-muted/80 italic px-1">Nothing planted here today.</p>
            ) : (
              <ul className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm divide-y divide-farm-dark/5 overflow-hidden">
                {stops.map((stop) => {
                  const stopNotes = notesForStop(notes, stop);
                  const empty = stop.plantings.length === 0;
                  return (
                    <li key={stop.key} className="px-4 py-3 space-y-3">
                      <div className="flex items-center justify-between gap-3 min-h-[44px]">
                        <p className="min-w-0">
                          <span className="text-sm font-semibold text-farm-dark">{stop.label}</span>
                          <span className="block text-[11px] text-farm-muted">
                            {stop.use
                              ? stop.use.rowFeet
                                ? `${feetText(stop.use.used)} of ${feetText(stop.use.rowFeet)} ft in use`
                                : "In use"
                              : empty
                                ? "Empty on the calendar"
                                : null}
                          </span>
                        </p>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => setNoting(noting === stop.key ? null : stop.key)}
                            aria-pressed={noting === stop.key}
                            aria-label={`Add a note for ${group.label} ${stop.label}`}
                            className={cn(smallButton, "px-2.5 border-farm-dark/10 text-farm-muted hover:text-farm-dark hover:bg-farm-cream")}
                          >
                            <StickyNote className="w-4 h-4" aria-hidden="true" /> Note
                          </button>
                          {stop.quadrant !== null && (
                            <button
                              type="button"
                              onClick={() => setAdding(adding === stop.key ? null : stop.key)}
                              aria-pressed={adding === stop.key}
                              className={cn(
                                smallButton,
                                empty ? "border-farm-green/60 text-farm-green hover:bg-farm-green-light" : "px-2.5 border-farm-dark/10 text-farm-muted hover:text-farm-dark hover:bg-farm-cream",
                              )}
                            >
                              <Plus className="w-4 h-4" aria-hidden="true" /> {empty ? "Add what's here" : "Add"}
                            </button>
                          )}
                        </div>
                      </div>

                      {stop.plantings.map((p) => (
                        <WalkPlanting
                          key={p.id}
                          planting={p}
                          todayIso={todayIso}
                          busy={busy === p.id}
                          onOpen={() => onOpen(p.id)}
                          onDone={(kind) => act(stop, p, applyMilestone(p, kind, todayIso), DONE_TEXT[kind])}
                          onShift={(shift) =>
                            act(
                              stop,
                              p,
                              shift === "extend" ? extendHarvest(p, 7, todayIso) : pushDates(p, 7, todayIso),
                              shift === "extend" ? "Harvest extended a week" : "Pushed a week",
                            )
                          }
                        />
                      ))}

                      {flash?.stopKey === stop.key && (
                        <p role="status" className="text-xs text-farm-green bg-farm-green/[0.06] rounded-lg px-3 py-2 flex items-center justify-between gap-3">
                          <span>{flash.text}.</span>
                          <button type="button" onClick={undo} disabled={busy !== null} className="underline min-h-[32px] font-medium disabled:opacity-40">
                            Undo
                          </button>
                        </p>
                      )}
                      {problem?.stopKey === stop.key && (
                        <p role="alert" className="text-xs text-red-700 bg-red-50 rounded-lg px-3 py-2">
                          {problem.text}
                        </p>
                      )}

                      {adding === stop.key && stop.quadrant !== null && stop.row !== null && (
                        <WalkAdd
                          quadrant={stop.quadrant}
                          row={stop.row}
                          items={items}
                          todayIso={todayIso}
                          onCancel={() => setAdding(null)}
                          onFull={() => {
                            setAdding(null);
                            onAddFull({ location_quadrant: stop.quadrant ?? undefined, location_rows: String(stop.row) });
                          }}
                          onAdded={(rows, result) => {
                            setAdding(null);
                            onAdded(rows, result);
                          }}
                        />
                      )}

                      {(noting === stop.key || stopNotes.length > 0) && (
                        <WalkNotes
                          stop={stop}
                          notes={stopNotes}
                          writing={noting === stop.key}
                          todayIso={todayIso}
                          onClose={() => setNoting(null)}
                          onNote={(note) => {
                            setNoting(null);
                            onNote(note);
                          }}
                          onTask={onNote}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

function WalkPlanting({
  planting,
  todayIso,
  busy,
  onOpen,
  onDone,
  onShift,
}: {
  planting: PlantingRow;
  todayIso: string;
  busy: boolean;
  onOpen: () => void;
  onDone: (kind: MilestoneKind) => void;
  onShift: (shift: "push" | "extend") => void;
}) {
  const stage = stageOn(planting, todayIso);
  const next = nextAction(planting, todayIso);
  const { shift } = walkActions(planting, todayIso);
  const feet = feetPerRow(planting);
  const facts = [
    planting.sow_date ? `sown ${monthDay(planting.sow_date)}` : null,
    planting.transplant_date && planting.transplant_date !== planting.sow_date ? `out ${monthDay(planting.transplant_date)}` : null,
    planting.harvest_start ? `harvest ${monthDay(planting.harvest_start)}${planting.harvest_end ? ` – ${monthDay(planting.harvest_end)}` : ""}` : null,
    feet ? `${feetText(feet)} ft` : null,
  ].filter(Boolean);

  return (
    <div className="rounded-xl border border-farm-dark/10 bg-farm-cream/30 p-3 space-y-2">
      <button type="button" onClick={onOpen} className="w-full text-left min-h-[44px]">
        <span className="flex items-start justify-between gap-2">
          <span className="text-sm font-medium text-farm-dark break-words">{plantingLabel(planting)}</span>
          <span className={cn("px-1.5 py-0.5 rounded text-[10px] leading-tight whitespace-nowrap flex-shrink-0", STAGE_TONE[stage.kind])}>{stage.label}</span>
        </span>
        <span className="block text-[11px] text-farm-muted mt-0.5">{facts.join(" · ") || "No dates yet"}</span>
        {next && (
          <span className={cn("block text-[11px] mt-0.5", next.overdue ? "text-red-700 font-medium" : "text-farm-dark/80")}>
            Next: {MILESTONE_META[next.kind].label} · {shortDate(next.date)} · {relativeDays(next.inDays)}
          </span>
        )}
      </button>
      {/* One-tap buttons only for a step that is near or late: a harvest six months off is not a button to brush past. */}
      {next && next.inDays <= DONE_WITHIN_DAYS && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onDone(next.kind)}
            className={cn(smallButton, "border-farm-green/60 text-farm-green bg-white hover:bg-farm-green-light")}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {DONE_BUTTON[next.kind]}
          </button>
          {shift && next.inDays <= WALK_HORIZON_DAYS && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onShift(shift)}
              className={cn(smallButton, "border-farm-dark/10 text-farm-dark bg-white hover:bg-farm-cream")}
            >
              {shift === "extend" ? "Extend a week" : "Push a week"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function WalkAdd({
  quadrant,
  row,
  items,
  todayIso,
  onCancel,
  onFull,
  onAdded,
}: {
  quadrant: number;
  row: number;
  items: CatalogItem[];
  todayIso: string;
  onCancel: () => void;
  onFull: () => void;
  onAdded: (rows: PlantingRow[], result?: SaveResult) => void;
}) {
  const [name, setName] = useState("");
  const [itemId, setItemId] = useState<string | null>(null);
  const [sowDate, setSowDate] = useState(addDaysISO(todayIso, -SOWN_ABOUT[2]!.daysAgo));
  const [feet, setFeet] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const picked = itemId ? items.find((i) => i.id === itemId) : undefined;
  const suggestions = useMemo(() => {
    const q = name.trim().toLowerCase();
    if (!q || (picked && picked.name.toLowerCase() === q)) return [];
    return items.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 5);
  }, [name, items, picked]);
  const id = `walk-add-q${quadrant}-r${row}`;

  async function save() {
    if (!name.trim()) {
      setError("Say what is growing here.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/plantings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          plantingFoundOnWalk({
            cropName: name,
            itemId: picked?.id ?? null,
            category: picked ? plantingCategoryForItem(picked.category) : "other",
            sowDate,
            quadrant,
            row,
            feet: Number(feet) > 0 ? Number(feet) : null,
            daysToMaturity: picked?.days_to_maturity ?? null,
            harvestDays: picked?.harvest_window_days ?? null,
            today: todayIso,
          }),
        ),
      });
      const json = await res.json().catch(() => ({}));
      const saved: PlantingRow[] = Array.isArray(json.data) ? json.data : [];
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || saved.length === 0) throw new Error(json.error ?? NOT_SAVED);
      onAdded(saved, json);
    } catch (err) {
      setError(err instanceof Error ? err.message : NOT_SAVED);
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-farm-green/30 bg-farm-green/[0.04] p-3 space-y-3">
      <div>
        <label className="form-label" htmlFor={`${id}-crop`}>What is growing here</label>
        <input
          id={`${id}-crop`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setItemId(null);
          }}
          placeholder="Chard, Radish, Calendula…"
          autoComplete="off"
          className="input-field bg-white"
        />
        {suggestions.length > 0 && (
          <ul className="mt-1 rounded-xl border border-farm-dark/10 bg-white divide-y divide-farm-dark/5 overflow-hidden">
            {suggestions.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setName(item.name);
                    setItemId(item.id);
                  }}
                  className="w-full text-left px-3 min-h-[44px] text-sm text-farm-dark hover:bg-farm-cream/60"
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <span className="form-label">Sown about</span>
        <div className="flex flex-wrap gap-2">
          {SOWN_ABOUT.map((choice) => {
            const date = addDaysISO(todayIso, -choice.daysAgo);
            return (
              <button key={choice.label} type="button" aria-pressed={sowDate === date} onClick={() => setSowDate(date)} className={chipClass(sowDate === date)}>
                {choice.label}
              </button>
            );
          })}
        </div>
        <label className="block mt-2">
          <span className="sr-only">Or the day it was sown</span>
          <input type="date" value={sowDate} max={todayIso} onChange={(e) => setSowDate(e.target.value || todayIso)} className="input-field bg-white" />
        </label>
      </div>

      <div className="w-40">
        <label className="form-label" htmlFor={`${id}-feet`}>Feet of the row</label>
        <input
          id={`${id}-feet`}
          type="number"
          inputMode="decimal"
          min={0}
          step="0.5"
          value={feet}
          onChange={(e) => setFeet(e.target.value)}
          placeholder="Whole row"
          className="input-field bg-white"
        />
      </div>

      <p className="text-[11px] text-farm-muted leading-snug">
        {picked?.days_to_maturity
          ? `Harvest dates are worked out from the catalog (${picked.days_to_maturity} days to maturity) and feed the chef calendar — open the planting to correct them.`
          : "No days to maturity in the catalog for this, so it gets no harvest dates. Open the planting to add them."}
      </p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={saving} className="btn-primary inline-flex items-center gap-2">
          {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          Add to Q{quadrant} row {row}
        </button>
        <button type="button" onClick={onFull} disabled={saving} className="btn-ghost min-h-[44px]">
          More details
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="btn-ghost min-h-[44px]">
          Cancel
        </button>
      </div>
    </div>
  );
}

function WalkNotes({
  stop,
  notes,
  writing,
  todayIso,
  onClose,
  onNote,
  onTask,
}: {
  stop: WalkStop;
  notes: RowNote[];
  writing: boolean;
  todayIso: string;
  onClose: () => void;
  onNote: (note: RowNote) => void;
  onTask: (note: RowNote) => void;
}) {
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tasking, setTasking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? notes : notes.slice(0, 2);

  async function save() {
    if (!text.trim()) {
      setError("Write the note first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          date: todayIso,
          category: "observation",
          photo_urls: photos,
          // A numbered row is the place; ground outside the rows is known by what grows there.
          ...(stop.quadrant !== null && stop.row !== null
            ? { location_place: "farm", location_quadrant: stop.quadrant, location_rows: String(stop.row) }
            : { planting_id: stop.plantings[0]?.id ?? null }),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data?.id) throw new Error(json.error ?? NOT_SAVED);
      setText("");
      setPhotos([]);
      onNote(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : NOT_SAVED);
    } finally {
      setSaving(false);
    }
  }

  async function makeTask(note: RowNote) {
    setTasking(note.id);
    setError(null);
    try {
      const res = await fetch(`/api/notes/${note.id}/task`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      const taskId: string | undefined = json.task?.id ?? json.task_id;
      if (!taskId) throw new Error(json.error ?? NOT_SAVED);
      // Spanish for the crew, the same way the task form does it: best effort, not waited for.
      if (res.ok) void fetch(`/api/tasks/${taskId}/translate`, { method: "POST", keepalive: true }).catch(() => {});
      onTask({ ...note, task_id: taskId });
    } catch (err) {
      setError(err instanceof Error ? err.message : NOT_SAVED);
    } finally {
      setTasking(null);
    }
  }

  return (
    <div className="space-y-2">
      {writing && (
        <div className="rounded-xl border border-farm-dark/10 bg-white p-3 space-y-3">
          <label className="block">
            <span className="form-label">Note for {stop.label.toLowerCase()}</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              placeholder="Aphids on the north end. Drip line loose. Ready a week early…"
              className="input-field bg-farm-cream/40"
            />
          </label>
          <TaskPhotoField urls={photos} onChange={setPhotos} onBusyChange={setUploading} upload={uploadNotePhoto} caption="kept with the note" />
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={saving || uploading} className="btn-primary inline-flex items-center gap-2">
              {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Save note
            </button>
            <button type="button" onClick={onClose} disabled={saving} className="btn-ghost min-h-[44px]">
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}

      {visible.map((note) => (
        <div key={note.id} className="rounded-xl bg-amber-50/60 border border-amber-700/10 px-3 py-2 space-y-2">
          <p className="text-xs text-farm-dark whitespace-pre-wrap break-words">
            <span className="text-farm-muted">{monthDay(note.date)} · </span>
            {note.text}
          </p>
          {note.photo_urls.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {note.photo_urls.map((url) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer" className="block relative w-16 h-16 rounded-lg overflow-hidden border border-farm-dark/10 bg-farm-cream">
                    <Image src={url} alt="Photo taken with the note" fill sizes="64px" className="object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {note.task_id ? (
            <Link href={`/admin/tasks/${note.task_id}/edit`} className="inline-flex items-center min-h-[32px] text-[11px] text-farm-green underline">
              On the task list
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => makeTask(note)}
              disabled={tasking !== null}
              className="inline-flex items-center gap-1.5 min-h-[32px] text-[11px] text-farm-green underline disabled:opacity-40"
            >
              {tasking === note.id && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
              Make it a task
            </button>
          )}
        </div>
      ))}
      {notes.length > 2 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[11px] text-farm-muted underline min-h-[32px]">
          {showAll ? "Show fewer notes" : `Show all ${notes.length} notes`}
        </button>
      )}
    </div>
  );
}
