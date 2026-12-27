/**
 * The printed planting calendar: one January–December page per quadrant, then
 * the ground outside the rows. Pure; tested in tests/lib/meeting-docs.test.ts.
 */
import {
  buildLaneGroups,
  cornFieldRowOf,
  hasKnownEnd,
  hasTrayStage,
  packTracks,
  plantingSegments,
  plantingSpan,
  rowsByQuadrant,
  spanGeometry,
  timelineWindow,
  type FieldLayout,
  type PlantingRow,
  type StageKey,
} from "@/lib/planting-calendar";
import { CORN_FIELD } from "@/lib/tasks/location";
import { mapCropName } from "./farm-map";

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
  /** The crop without its variety, for a bar with little room. */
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
  /** Height of one line, in points. */
  trackHeight: number;
  lanes: SheetLane[];
}

/** Height available to the lanes on a page, in points. */
export const LANES_HEIGHT = 446;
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

export function calendarPages(plantings: PlantingRow[], layout: FieldLayout, year: number, yields: Map<string, string[]> = new Map()): CalendarPage[] {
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
    for (const track of tracks) {
      track.sort((a, b) => a.left - b.left);
      track.forEach((bar, i) => (bar.room = track[i + 1]?.left ?? 1));
    }
    // "Corn Field 4": the full label is wider than the column, and would lose its row number.
    const corn = cornFieldRowOf(l.key);
    return { key: l.key, label: corn ? `${CORN_FIELD.name} ${corn}` : l.label, tracks };
  };

  const groups = buildLaneGroups(live, rowsByQuadrant(layout)).map((g) => ({
    key: g.key,
    title: g.label,
    lanes: g.lanes.map(lane).filter((l) => /^q\d+:/.test(l.key) || l.tracks.some((t) => t.length > 0)),
  }));
  const quadrants = groups.filter((g) => /^q\d+$/.test(g.key));
  const rest = groups.filter((g) => !/^q\d+$/.test(g.key)).flatMap((g) => g.lanes);
  const all = rest.length > 0 ? [...quadrants, { key: "rest", title: "Greenhouse and other ground", lanes: rest }] : quadrants;
  return all.flatMap(paginate);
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
      title: i === 0 ? group.title : `${group.title} (continued)`,
      trackHeight: Math.min(MAX_TRACK, LANES_HEIGHT / Math.max(1, count)),
      lanes,
    };
  });
}
