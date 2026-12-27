/**
 * The printed planting calendar: one January–December page per quadrant, then
 * the ground outside the rows. Pure; tested in tests/lib/meeting-docs.test.ts.
 */
import {
  buildLaneGroups,
  cornFieldRowOf,
  greenhouseBatches,
  hasKnownEnd,
  hasTrayStage,
  packTracks,
  plantingSegments,
  plantingSpan,
  rowsByQuadrant,
  spanGeometry,
  timelineWindow,
  type FieldLayout,
  type GreenhouseBatch,
  type GreenhouseRule,
  type PlantingRow,
  type StageKey,
} from "@/lib/planting-calendar";
import { addDaysISO } from "@/lib/utils";
import { CORN_FIELD } from "@/lib/tasks/location";
import { mapCropName } from "./farm-map";
import { textWidth } from "./text";

export interface SheetBar {
  id: string;
  /** Fractions of the year's width. */
  left: number;
  right: number;
  /** Where the next bar on the same line starts (1 = the end of the year): how far the text may run. */
  room: number;
  segments: { stage: StageKey; left: number; width: number }[];
  planned: boolean;
  name: string;
  /** What a bar with little room says instead: the crop without its variety, or a start's count and day. */
  crop: string;
  /** The dates in words, longest form first. */
  dates: string[];
  /** About what it should give in this row, longest form first; empty when it is not known. */
  yields: string[];
}

export interface SheetLane {
  key: string;
  label: string;
  /** Bars that share days are on separate lines. */
  tracks: SheetBar[][];
}

export interface CalendarPage {
  key: string;
  title: string;
  /** The greenhouse page: its bars are starts in trays and pots, not rows. */
  starts: boolean;
  /** Height of one line, in points. */
  trackHeight: number;
  lanes: SheetLane[];
}

/** Height available to the lanes on a page, in points. */
export const LANES_HEIGHT = 446;
/** Width of the column that names each line, in points. */
export const LABEL_WIDTH = 60;
const MIN_TRACK = 14;
const MAX_TRACK = 34;
const MAX_TRACKS = Math.floor(LANES_HEIGHT / MIN_TRACK);

/** December's meetings are about next year. */
export function defaultYear(today: string): number {
  return Number(today.slice(0, 4)) + (today.slice(5, 7) === "12" ? 1 : 0);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Feb 10", with the year when it is not the sheet's own. */
function day(iso: string, year: number): string {
  const text = `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
  return iso.startsWith(String(year)) ? text : `${text} ’${iso.slice(2, 4)}`;
}

/** Dates in words, longest first. Dates the notes call placeholders are not printed; estimates say so. */
export function dateTexts(p: PlantingRow, year: number): string[] {
  if (/^\s*PLACEHOLDER DATES/i.test(p.notes ?? "")) return [];
  const est = /^\s*ESTIMATED DATES/i.test(p.notes ?? "") ? "est. " : "";
  const span = plantingSpan(p);
  if (!span) return [];
  const tray = hasTrayStage(p);
  const steps = [
    p.sow_date ? `sow ${day(p.sow_date, year)}` : null,
    p.transplant_date ? `plant ${day(p.transplant_date, year)}` : null,
    p.harvest_start ? `pick ${day(p.harvest_start, year)}${p.harvest_end ? `–${day(p.harvest_end, year)}` : ""}` : null,
    p.termination_date ? `out ${day(p.termination_date, year)}` : null,
  ].filter((s): s is string => s !== null);
  const start = tray && p.sow_date ? p.sow_date : span.start;
  const short = hasKnownEnd(p) ? `${day(start, year)}–${day(span.end, year)}` : `from ${day(start, year)}`;
  return Array.from(new Set([est + steps.join(" · "), est + short]));
}

/** True when a planting has something to draw. */
export const isDated = (p: PlantingRow) => plantingSpan(p) !== null;

export function calendarPages(plantings: PlantingRow[], layout: FieldLayout, year: number, yields: Map<string, string[]> = new Map(), greenhouseRules: GreenhouseRule[] = []): CalendarPage[] {
  const win = timelineWindow(year, 1, 12);
  const live = plantings.filter((p) => p.status !== "cancelled");
  const byId = new Map(live.map((p) => [p.id, p]));

  const lane = (l: { key: string; label: string; plantingIds: string[] }): SheetLane => {
    const drawn = l.plantingIds.flatMap((id) => {
      const p = byId.get(id)!;
      const span = plantingSpan(p);
      const at = span && spanGeometry(span, win);
      return span && at ? [{ p, span, at }] : [];
    });
    const packed = packTracks(drawn.map(({ p, span }) => ({ id: p.id, ...span })));
    const tracks: SheetBar[][] = Array.from({ length: packed.count }, () => []);
    for (const { p, at } of drawn) {
      tracks[packed.tracks[p.id]!]!.push({
        id: p.id,
        left: at.left,
        right: at.left + at.width,
        room: 1,
        segments: plantingSegments(p).flatMap((s) => {
          const g = spanGeometry(s, win);
          return g ? [{ stage: s.stage, ...g }] : [];
        }),
        planned: (p.status ?? "planned") === "planned",
        name: mapCropName(p),
        crop: p.crop_name,
        dates: dateTexts(p, year),
        yields: yields.get(p.id) ?? [],
      });
    }
    setRoom(tracks);
    // "Corn Field 4": the full label is wider than the column, and would lose its row number.
    const corn = cornFieldRowOf(l.key);
    return { key: l.key, label: corn ? `${CORN_FIELD.name} ${corn}` : l.label, tracks };
  };

  // The greenhouse prints the starts the Greenhouse tab shows, with any other trays standing there after them.
  const batches = greenhouseBatches(live, greenhouseRules, layout);
  const inStarts = new Set(batches.flatMap((b) => [...b.plantingIds, ...b.trayIds]));
  const starts = startLanes(batches, year);

  const groups = buildLaneGroups(live, rowsByQuadrant(layout)).map((g) => ({
    key: g.key,
    title: g.label,
    lanes: g.lanes.map((l) => lane(g.key === "greenhouse" ? { ...l, plantingIds: l.plantingIds.filter((id) => !inStarts.has(id)) } : l)).filter((l) => /^q\d+:/.test(l.key) || l.tracks.some((t) => t.length > 0)),
  }));
  const quadrants = groups.filter((g) => /^q\d+$/.test(g.key));
  const rest = groups.filter((g) => !/^q\d+$/.test(g.key)).flatMap((g) => g.lanes);
  return [
    ...quadrants,
    ...(starts.length > 0 ? [{ key: "greenhouse", title: "Greenhouse", lanes: starts }] : []),
    ...(rest.length > 0 ? [{ key: "rest", title: starts.length > 0 ? "Other ground" : "Greenhouse and other ground", lanes: rest }] : []),
  ].flatMap(paginate);
}

/** How far each bar's words may run: up to the next bar on its line. */
function setRoom(tracks: SheetBar[][]) {
  for (const track of tracks) {
    track.sort((a, b) => a.left - b.left);
    track.forEach((bar, i) => (bar.room = track[i + 1]?.left ?? 1));
  }
}

/** One line per crop: each sowing from its trays, through pots, to the day it is planted out. */
function startLanes(batches: GreenhouseBatch[], year: number): SheetLane[] {
  const win = timelineWindow(year, 1, 12);
  const byCrop = new Map<string, GreenhouseBatch[]>();
  for (const b of batches) if (spanGeometry({ start: b.sow, end: b.out }, win)) byCrop.set(b.crop, [...(byCrop.get(b.crop) ?? []), b]);
  return Array.from(byCrop, ([crop, list]): SheetLane => {
    const packed = packTracks(list.map((b) => ({ id: b.key, start: b.sow, end: b.out })));
    const tracks: SheetBar[][] = Array.from({ length: packed.count }, () => []);
    for (const b of list) {
      const at = spanGeometry({ start: b.sow, end: b.out }, win)!;
      const stages: { stage: StageKey; start: string; end: string }[] = b.pots
        ? [{ stage: "tray", start: b.sow, end: addDaysISO(b.pots.date, -1) }, { stage: "growing", start: b.pots.date, end: b.out }]
        : [{ stage: "tray", start: b.sow, end: b.out }];
      const [sow, out] = [day(b.sow, year), day(b.out, year)];
      tracks[packed.tracks[b.key]!]!.push({
        id: b.key,
        left: at.left,
        right: at.left + at.width,
        room: 1,
        segments: stages.flatMap(({ stage, ...span }) => {
          const g = spanGeometry(span, win);
          return g ? [{ stage, ...g }] : [];
        }),
        planned: !b.started,
        // The line's own label names the crop, unless it is too long to print whole there.
        name: textWidth(b.crop, 6, true) <= LABEL_WIDTH ? (b.label === b.crop ? b.crop : b.label.slice(b.label.indexOf(" · ") + 3)) : b.label,
        crop: b.started || b.sowCells === null ? sow : `sow ${b.sowCells} · ${sow}`,
        dates: [...(b.pots ? [`sow ${sow} · pots ${day(b.pots.date, year)} · out ${out}`] : []), `sow ${sow} · out ${out}`, `${sow}–${out}`],
        yields: b.started ? [] : b.sowCells !== null ? [`sow ${b.sowCells}`] : [],
      });
    }
    setRoom(tracks);
    return { key: `start:${crop}`, label: crop, tracks };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

function paginate(group: { key: string; title: string; lanes: SheetLane[] }): CalendarPage[] {
  // A lane with more lines than a page holds runs on to the next page.
  const pieces = group.lanes.flatMap((l) => {
    const parts: SheetLane[] = [];
    for (let i = 0; i < l.tracks.length; i += MAX_TRACKS) parts.push({ ...l, tracks: l.tracks.slice(i, i + MAX_TRACKS) });
    return parts;
  });
  const pages: SheetLane[][] = [[]];
  let used = 0;
  for (const piece of pieces) {
    if (used > 0 && used + piece.tracks.length > MAX_TRACKS) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1]!.push(piece);
    used += piece.tracks.length;
  }
  return pages.map((lanes, i) => {
    const count = lanes.reduce((n, l) => n + l.tracks.length, 0);
    return {
      key: `${group.key}-${i}`,
      starts: group.key === "greenhouse",
      title: i === 0 ? group.title : `${group.title} (continued)`,
      trackHeight: Math.min(MAX_TRACK, LANES_HEIGHT / Math.max(1, count)),
      lanes,
    };
  });
}
