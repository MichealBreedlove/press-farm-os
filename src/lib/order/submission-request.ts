import { capText } from "@/lib/order-line-validation";

type Line = {
  availability_item_id: string;
  quantity: number;
  unit_type?: string | null;
  size_label?: string | null;
  color_key?: string | null;
  variety_key?: string | null;
  menu_section?: string | null;
  notes?: string | null;
};

// Capture the actual choices before stale availability IDs are remapped or
// prices are looked up again. The same draft survives a catalog price change.
export function submissionRequest(input: {
  restaurant: string;
  date: string;
  notes?: string | null;
  edit?: string | null;
  revision?: string | null;
  eventDate?: string;
  eventName?: string;
  lines: Line[];
}) {
  return JSON.stringify([
    input.restaurant, input.date, input.notes ?? null, input.edit ?? null, input.revision ?? null,
    input.eventDate ?? null, input.eventName ?? null,
    input.lines.map(l => [
      l.availability_item_id, l.quantity, l.unit_type ?? null, capText(l.size_label), capText(l.color_key),
      capText(l.variety_key), l.menu_section === "events" ? "events" : null, capText(l.notes),
    ]),
  ]);
}
