/**
 * Crops kept off the meeting printouts. The words live in farm_settings
 * (`print_leave_off`, comma separated, edited on /admin/meeting), never in
 * code. A planting is left off when its crop, variety or place holds a word,
 * unless it also holds a word written with a minus ("tomato, -cherry").
 */
import type { PlantingRow } from "@/lib/planting-calendar";

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function parseLeaveOff(value: string | null | undefined): string[] {
  return Array.from(new Set((value ?? "").split(/[,\n]/).map(plain).filter(Boolean)));
}

export function isLeftOff(p: Pick<PlantingRow, "crop_name" | "variety" | "location">, words: string[]): boolean {
  const text = plain([p.crop_name, p.variety, p.location].filter(Boolean).join(" "));
  const keep = words.filter((w) => w.startsWith("-")).map((w) => w.slice(1).trim()).filter(Boolean);
  return words.some((w) => !w.startsWith("-") && text.includes(w)) && !keep.some((w) => text.includes(w));
}

export function splitLeftOff(plantings: PlantingRow[], words: string[]): { shown: PlantingRow[]; leftOff: PlantingRow[] } {
  const shown: PlantingRow[] = [];
  const leftOff: PlantingRow[] = [];
  for (const p of plantings) (isLeftOff(p, words) ? leftOff : shown).push(p);
  return { shown, leftOff };
}
