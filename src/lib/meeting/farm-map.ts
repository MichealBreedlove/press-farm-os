/**
 * The printed farm map: what is in each row today, or on a day ahead by the plan, with the permanent
 * landmarks between rows. Pure; tested in tests/lib/meeting-docs.test.ts.
 */
import { buildLaneGroups, cornFieldRowOf, fieldSpan, parseRowLaneKey, rowsByQuadrant, type FieldLayout, type PlantingRow } from "@/lib/planting-calendar";

/** Trees and trellises that sit between two rows; `above` = on the far side of that row from the entrance. */
interface Landmark {
  above: number;
  label: string;
  short: string;
}

const trees = (above: number): Landmark => ({ above, label: "FRUIT TREES (peach / nectarine) · permanent", short: "fruit trees" });
const peaches = (above: number): Landmark => ({ above, label: "PEACH TREES · nectarine–peach–peach · permanent", short: "peach trees" });

const LANDMARKS: Record<number, Landmark[]> = {
  1: [trees(9), trees(7), trees(5), { above: 3, label: "PASSION FRUIT TRELLIS · permanent · about 4 ft tall · shades row 3", short: "passion fruit trellis" }],
  2: [peaches(11), peaches(9), peaches(7), peaches(5)],
};

/** What stands in a row when nothing is growing in it. */
const EMPTY_ROW: Record<string, string> = { "q1:r10": "Bean trellis (dormant)", "q1:r11": "Bean trellis (dormant)" };

/** Named ground that is always drawn, even with nothing in it. */
const NAMED_GROUND: Record<number, string[]> = { 3: ["Corn Field"] };

export type MapLine =
  | { kind: "row"; row: number; text: string }
  | { kind: "landmark"; label: string; short: string };

export interface MapQuadrant {
  quadrant: number;
  rows: number;
  rowFeet: number | null;
  /** Back of the quadrant first, row 1 last — the way the map is drawn. */
  lines: MapLine[];
}

/** In the ground today, going by what has been recorded: planned plantings and trays not yet marked transplanted are out. */
export function inGround(p: PlantingRow): boolean {
  if (p.status === "growing" || p.status === "harvesting") return true;
  return p.status === "planted" && !p.transplant_date;
}

/** In the ground on a day, going by the dates on the calendar, planned plantings included. */
export function inGroundOn(p: PlantingRow, day: string): boolean {
  const span = fieldSpan(p);
  return !!span && span.start <= day && day <= span.end;
}

/** The day the summer map shows: July 20, this year until it has passed. */
export function summerDay(today: string): string {
  const year = Number(today.slice(0, 4));
  return today <= `${year}-07-20` ? `${year}-07-20` : `${year + 1}-07-20`;
}

/** "Romanetto Cauliflower", "Lettuce". */
export function mapCropName(p: Pick<PlantingRow, "crop_name" | "variety">): string {
  const variety = p.variety?.trim();
  return variety && !p.crop_name.toLowerCase().includes(variety.toLowerCase()) ? `${variety} ${p.crop_name}` : p.crop_name;
}

/**
 * `leftOff` are plantings kept off printouts: a row that holds one reads "Not
 * listed" instead of a false "Empty". With `day`, the map is the plan for that
 * day instead of what is recorded as in the ground now.
 */
export function farmMap(plantings: PlantingRow[], leftOff: PlantingRow[], layout: FieldLayout, day?: string): MapQuadrant[] {
  const hidden = new Set(leftOff.map((p) => p.id));
  const ground = [...plantings, ...leftOff].filter((p) => (day ? inGroundOn(p, day) : inGround(p)));
  const byId = new Map(ground.map((p) => [p.id, p]));
  const contents = (ids: string[], empty: string) => {
    const names = ids.flatMap((id) => (hidden.has(id) ? "Not listed" : mapCropName(byId.get(id)!)));
    return Array.from(new Set(names)).join(" + ") || empty;
  };

  return buildLaneGroups(ground, rowsByQuadrant(layout)).flatMap((group) => {
    const m = /^q(\d+)$/.exec(group.key);
    if (!m) return [];
    const quadrant = Number(m[1]);
    const rows = group.lanes.flatMap((l) => {
      const row = parseRowLaneKey(l.key)?.row;
      return row ? [{ row, text: contents(l.plantingIds, EMPTY_ROW[l.key] ?? "Empty") }] : [];
    });
    const named = new Map((NAMED_GROUND[quadrant] ?? []).map((n) => [n.toLowerCase(), { name: n, text: "empty" }]));
    // The Corn Field's rows share one line: "Fava (rows 1–3) + empty (rows 4–8)".
    const cornRows = group.lanes.flatMap((l) => {
      const row = cornFieldRowOf(l.key);
      return row ? [{ row, text: contents(l.plantingIds, "empty") }] : [];
    });
    if (cornRows.length > 0) {
      const runs: { text: string; from: number; to: number }[] = [];
      for (const { row, text } of cornRows) {
        const last = runs[runs.length - 1];
        if (last && last.text === text) last.to = row;
        else runs.push({ text, from: row, to: row });
      }
      const text = runs.map((r) => `${r.text} (${r.from === r.to ? `row ${r.from}` : `rows ${r.from}–${r.to}`})`).join(" + ");
      named.set("corn field", { name: "Corn Field", text });
    }
    for (const l of group.lanes.filter((x) => !x.isRow && !cornFieldRowOf(x.key))) {
      const hiddenPlace = l.plantingIds.every((id) => hidden.has(id));
      const name = hiddenPlace ? (named.get(l.label.toLowerCase())?.name ?? "Other ground") : l.label;
      named.set(l.label.toLowerCase(), { name, text: contents(l.plantingIds, "empty") });
    }
    const lines: MapLine[] = Array.from(named.values()).map(({ name, text }) => ({
      kind: "landmark",
      label: `${name.toUpperCase()} — ${text}`,
      short: `${name}: ${text}`,
    }));
    for (const { row, text } of rows.sort((a, b) => b.row - a.row)) {
      for (const mark of LANDMARKS[quadrant] ?? []) if (mark.above === row) lines.push({ kind: "landmark", label: mark.label, short: mark.short });
      lines.push({ kind: "row", row, text });
    }
    return [{ quadrant, rows: rows.length, rowFeet: layout.quadrants[quadrant]?.rowFeet ?? null, lines }];
  });
}

/** The overview's short list: neighbouring rows with the same crop share a line ("8–11"). */
export function overviewLines(lines: MapLine[]): { rows: string | null; text: string }[] {
  const out: { rows: string | null; text: string; hi: number }[] = [];
  let joins = false;
  for (const line of lines) {
    if (line.kind === "landmark") {
      out.push({ rows: null, text: line.short, hi: 0 });
      joins = false;
      continue;
    }
    const last = out[out.length - 1];
    if (joins && last && last.text === line.text) last.rows = `${line.row}–${last.hi}`;
    else out.push({ rows: String(line.row), text: line.text, hi: line.row });
    joins = true;
  }
  return out.map(({ rows, text }) => ({ rows, text }));
}
