/** The printed planter box maps: boxes in walking order with what is in each. Pure; tested in tests/lib/meeting-docs.test.ts. */

export interface BoxRecord {
  name: string;
  location: string | null;
  size: string | null;
  sort_order: number | null;
  plantings: { name: string; lifecycle: string | null }[];
}

export interface MapBox {
  name: string;
  /** Feet along the fence or the run. */
  feet: number;
  crops: string[];
  /** Anything in it that stays all year. */
  perennial: boolean;
}

export interface PlanterMap {
  west: MapBox[];
  east: MapBox[];
  grapes: MapBox[];
  understudy: MapBox[];
  /** Boxes with no spot on the drawing yet; listed under it so none goes missing. */
  other: MapBox[];
}

/** "6-ft · 23.5"…" → 6; "Long · 2'6" × 12' …" → 12; "Square …" → 2.5. */
export function boxFeet(size: string | null): number {
  const text = size ?? "";
  const tank = /^(\d+(?:\.\d+)?)-ft/i.exec(text);
  if (tank) return Number(tank[1]);
  if (/^half/i.test(text)) return 6;
  if (/^long/i.test(text)) return 12;
  return 2.5;
}

export function planterMap(boxes: BoxRecord[]): PlanterMap {
  const out: PlanterMap = { west: [], east: [], grapes: [], understudy: [], other: [] };
  const sorted = [...boxes].sort(
    (a, b) => (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || a.name.localeCompare(b.name, "en", { numeric: true }),
  );
  for (const box of sorted) {
    const isPerennial = (p: { lifecycle: string | null }) => p.lifecycle?.startsWith("perennial") === true;
    const plantings = [...box.plantings].sort((a, b) => Number(isPerennial(b)) - Number(isPerennial(a)) || a.name.localeCompare(b.name));
    const entry: MapBox = {
      name: box.name,
      feet: boxFeet(box.size),
      crops: Array.from(new Set(plantings.map((p) => p.name))),
      perennial: plantings.some(isPerennial),
    };
    if (/^ST\d+$/.test(box.name)) (/west fence/i.test(box.location ?? "") ? out.west : out.east).push(entry);
    else if (/^G[1-4]$/.test(box.name)) out.grapes.push(entry);
    else if (/^U\d+$/.test(box.name)) out.understudy.push(entry);
    else out.other.push(entry);
  }
  return out;
}
