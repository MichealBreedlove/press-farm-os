import type { BoardTask } from "./board";
import { isForPerson } from "./assign";
import { dueStart } from "./due";
import { groupWorkday } from "./workday";
import { workAlerts } from "@/lib/operations/alerts";

const units = new Map<string, [string, string]>([
  ["ea", ["each", "pieza"]], ["bu", ["bunch", "manojo"]],
  ["sm", ["small to-go container", "envase pequeño"]], ["lg", ["large to-go container", "envase grande"]],
  ["gb", ["green bin", "caja verde"]], ["lbs", ["pounds", "libras"]],
  ["qt", ["quart", "cuarto de galón"]], ["pt", ["pint", "pinta"]],
  ["bx", ["box", "caja"]], ["cs", ["case", "caja grande"]], ["kit", ["kit", "kit"]],
]);

export function cropReference(item: { image_url?: unknown; unit_type?: unknown }) {
  const image = typeof item.image_url === "string" ? item.image_url : "";
  const options = typeof item.unit_type === "string"
    ? item.unit_type.split(",").map(code => code.trim().toLowerCase()).filter(code => units.has(code)) : [];
  // Only the existing public item photo bucket. No arbitrary remote images,
  // signed query strings, path traversal or third-party requests on crew phones.
  const safe = /^https:\/\/rxdfjaseilmjvcwamqyk\.supabase\.co\/storage\/v1\/object\/public\/item-photos\/(?:items\/)?[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:jpe?g|png|webp|avif|gif)$/i;
  return { photo: safe.test(image) ? image : null, unit: Array.from(new Set(options)).join(",") || null };
}

/** A default pack is useful for packing and picking, never a sowing rate or quantity. */
export function packLabel(task: Pick<BoardTask, "type" | "crop">, lang: "en" | "es") {
  const code = task.crop?.unit;
  if (!code || !["harvest", "inventory", "delivery-prep", "chef-request"].includes(task.type)) return null;
  const labels = code.split(",").flatMap(value => {
    const label = units.get(value)?.[lang === "es" ? 1 : 0];
    return label ? [label + " (" + value.toUpperCase() + ")"] : [];
  });
  return labels.length ? (lang === "es" ? "Catálogo · " : "Catalog · ") + labels.join(lang === "es" ? " o " : " or ") : null;
}

/** Inputs are the portal's visible open stages, already filtered by role. */
export function crewDay(rows: BoardTask[], me: string, today: string) {
  const alerts = workAlerts(rows, me, today);
  const mine = rows.filter(t => dueStart(t) <= today && isForPerson(t.assignee_ids, me));
  const { urgent, overdue, due, week, month } = groupWorkday(mine, today);
  // Match the work card order even when a low-priority task is overdue.
  const ordered = [...urgent, ...overdue, ...due, ...week, ...month];
  const sites = new Map<BoardTask["location_place"], { first: BoardTask; count: number }>();
  for (const task of ordered) {
    const site = sites.get(task.location_place);
    if (site) site.count++;
    else sites.set(task.location_place, { first: task, count: 1 });
  }
  return { ...alerts, first: ordered[0] ?? alerts.first, sites };
}
