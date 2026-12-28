/**
 * The crop decision sheet (/admin/meeting/decisions): each crop under each
 * season it is picked in, with its estimated yield a week, by month and for
 * the year, and a Yes or No for "do we want it".
 *
 * The amounts are the planting calendar's own yield table, so the two
 * printouts agree. An answer is only a record: it changes no planting.
 * Pure; tested in tests/lib/crop-decisions.test.ts.
 */

import type { PlantingRow, YieldTable } from "@/lib/planting-calendar";

/** farm_settings: the answers, by year. */
export const DECISIONS_KEY = "crop_decisions";
/** farm_settings: crop names decided one variety at a time, as a JSON list. Names stay out of this public repo. */
export const DECISION_SPLIT_KEY = "crop_decision_split";

/** The seasons the farm's production sheets use. Winter takes both ends of the calendar year. */
export const SEASONS = [
  { key: "winter", label: "Winter", months: [0, 1, 11] },
  { key: "spring", label: "Spring", months: [2, 3, 4] },
  { key: "summer", label: "Summer", months: [5, 6, 7] },
  { key: "fall", label: "Fall", months: [8, 9, 10] },
] as const;

/** A crop picked for fewer days than this in a season is decided in its main season only. */
export const MIN_SEASON_DAYS = 14;

export interface DecisionLine {
  what: string;
  /** An average week, counting only the days it is picked in this season. */
  week: number | null;
  /** One amount for each of the season's months. */
  months: number[] | null;
  year: number | null;
}

export interface DecisionCrop {
  id: string;
  crop: string;
  lines: DecisionLine[];
}

export interface DecisionGroup {
  key: string;
  label: string;
  /** Month numbers, January = 0; empty for crops with no yield yet. */
  months: readonly number[];
  crops: DecisionCrop[];
}

export type Answer = "yes" | "no";
export type Answers = Record<string, Answer>;

export function parseSplitCrops(value: string | null | undefined): Set<string> {
  try {
    const list: unknown = JSON.parse(value ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((w): w is string => typeof w === "string").map((w) => w.trim().toLowerCase()) : []);
  } catch {
    return new Set();
  }
}

/** The name a planting is decided under: "Crop, Variety" for a crop on the split list. */
export function decisionName(p: Pick<PlantingRow, "crop_name" | "variety">, split: Set<string>): string {
  const crop = p.crop_name.trim();
  const variety = p.variety?.trim();
  return variety && split.has(crop.toLowerCase()) ? `${crop}, ${variety}` : crop;
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const inMonths = (values: number[], months: readonly number[]) => months.map((m) => values[m] ?? 0);

export function decisionGroups(table: YieldTable): DecisionGroup[] {
  const groups: DecisionGroup[] = SEASONS.map((s) => ({ key: s.key, label: s.label, months: s.months, crops: [] }));
  const unknown: DecisionCrop[] = [];
  const idOf = (group: string, crop: string) => `${group}:${crop.toLowerCase()}`;

  for (const { crop, lines } of table.crops) {
    const days = SEASONS.map((s) => Math.max(0, ...lines.map((l) => (l.days ? sum(inMonths(l.days, s.months)) : 0))));
    const most = Math.max(...days);
    if (most === 0) {
      unknown.push({ id: idOf("unknown", crop), crop, lines: lines.map((l) => ({ what: l.what, week: null, months: null, year: l.year })) });
      continue;
    }
    SEASONS.forEach((season, i) => {
      const listed = days[i]! >= MIN_SEASON_DAYS || (most < MIN_SEASON_DAYS && i === days.indexOf(most));
      if (!listed) return;
      groups[i]!.crops.push({
        id: idOf(season.key, crop),
        crop,
        lines: lines.flatMap((l): DecisionLine[] => {
          if (!l.months || !l.days) return [];
          const months = inMonths(l.months, season.months);
          const total = sum(months);
          if (total <= 0) return [];
          return [{ what: l.what, week: total / Math.max(1, sum(inMonths(l.days, season.months)) / 7), months, year: l.year }];
          // "and flower heads" has nothing to follow in a season with no leaf.
        }).map((l, at) => (at === 0 ? { ...l, what: l.what.replace(/^(and|or) /, "") } : l)),
      });
    });
  }

  const counted = new Set(table.crops.map((c) => c.crop.toLowerCase()));
  // Still a decision, even with its estimate switched off.
  for (const crop of [...table.uncounted, ...table.leftOut]) {
    if (!counted.has(crop.toLowerCase())) unknown.push({ id: idOf("unknown", crop), crop, lines: [] });
  }
  if (unknown.length > 0) groups.push({ key: "unknown", label: "No yield estimate", months: [], crops: unknown });
  return groups.filter((g) => g.crops.length > 0);
}

/** The to-go containers, by volume (Micheal, 2026-12-27). */
export const CONTAINER_SIZES = "LG = large to-go, 32 oz by volume. SM = small to-go, 8 oz by volume.";

export function decisionNotes(table: YieldTable): string[] {
  const counted = new Set(table.crops.map((c) => c.crop.toLowerCase()));
  const partly = table.uncounted.filter((c) => counted.has(c.toLowerCase()));
  return [
    `“A week” is an average over the weeks it is picked that season. “Year” is all seasons. Under ${MIN_SEASON_DAYS} days in a season, a crop is listed only in its main one.`,
    "“or” is picked instead of the line above; “and” comes off the same plants as well.",
    ...(partly.length > 0 ? [`Some rows not counted, because the first-pick date or a yield rate is missing: ${partly.join(", ")}.`] : []),
  ];
}

const isYear = (key: string) => /^20\d\d$/.test(key);

/** Null when the shape is wrong. */
export function cleanAnswers(value: unknown): Answers | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const list = Object.entries(value);
  if (list.length > 1000 || !list.every(([id, a]) => id.length <= 200 && (a === "yes" || a === "no"))) return null;
  return Object.fromEntries(list) as Answers;
}

/** Every year's answers. Throws on a damaged value, so a save can never replace answers that were not read. */
export function parseDecisions(value: string | null | undefined): Record<string, Answers> {
  if (!value) return {};
  const raw: unknown = JSON.parse(value);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("The crop decisions are not readable");
  return Object.fromEntries(
    Object.entries(raw).map(([year, answers]) => {
      const clean = cleanAnswers(answers);
      if (!isYear(year) || !clean) throw new Error("The crop decisions are not readable");
      return [year, clean];
    }),
  );
}
