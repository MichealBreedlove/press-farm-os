import { fetchAllRows } from "@/lib/fetch-all";
import { addDaysISO, todayPacific } from "@/lib/utils";

export class IncompleteReport extends Error {
  constructor() { super("Some farm records could not be loaded. No report was sent. Please retry."); }
}

/** A subtotal from a failed page must never become an authoritative total. */
export async function reportRows<T = any>(query: (lo: number, hi: number) =>
  PromiseLike<{ data: T[] | null; error: unknown }>) {
  const result = await fetchAllRows<T>(async (lo, hi) => {
    const page = await Promise.resolve(query(lo, hi)).catch(() => { throw new IncompleteReport(); });
    if (!Array.isArray(page.data)) throw new IncompleteReport();
    return page;
  });
  if (result.error) throw new IncompleteReport();
  return result;
}

export function digestWindow(now = new Date()) {
  const today = todayPacific(now);
  return { start: addDaysISO(today, -7), end: addDaysISO(today, -1) };
}

export function measure(row: { item_id: string; unit?: string | null; size_label?: string | null }) {
  const unit = row.unit?.trim().toUpperCase() || "";
  const size = row.size_label?.trim() || "";
  return { key: JSON.stringify([row.item_id, unit, size]), unit, size };
}
