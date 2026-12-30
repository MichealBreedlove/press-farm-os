export const stockSites = {
  farm: "Farm", greenhouse: "Greenhouse", press: "PRESS", understudy: "Understudy", unplaced: "No location",
};
type Site = keyof typeof stockSites;
type Details = { name: string; site: Site; category: "Supply" | "Fertilizer"; unit: string; threshold: number; target?: number | null };
export const stockActions = {
  create: "Opening count", receive: "Receive stock", use: "Use stock", count: "Correct count", edit: "Edit details",
};
type Action = keyof typeof stockActions;
type Entry = {
  at: string; actor: string; action: Action; previous: number; after: number; site: Site; threshold: number; target?: number | null;
};
export type Stock = Details & { id: string; revision: number; quantity: number; history: Entry[] };
export type SeedLot = {
  id: string; name: string; quantity: number | null; unit: string; low: boolean;
  itemId?: string; variety?: string; status?: string; packedForYear?: number | null;
  checkDelivery?: boolean;
};
export type InventoryData = { stock: Stock[]; seeds: SeedLot[]; seedIssue?: boolean };
export type InventoryChange = { id: string; revision: number; action: Action; amount?: number } & Partial<Details>;

// Saves may resolve after a panel switch or after another item's request.
// Apply only a newer revision to the current inventory, never a render snapshot.
export function mergeStock(latest: InventoryData | null, saved: Stock): InventoryData | null {
  if (!latest) return null;
  const current = latest.stock.find(s => s.id === saved.id);
  if (current && current.revision >= saved.revision) return latest;
  return { ...latest, stock: [saved, ...latest.stock.filter(s => s.id !== saved.id)] };
}

export function lowSeed(lot:SeedLot) {
  return lot.status !== "exhausted" && lot.status !== "discarded" && lot.low;
}

export function inventorySummary(data: InventoryData, site: string) {
  const stock = data.stock.filter(s => site === "all" || s.site === site);
  const seeds = site === "all" || site === "unplaced" ? data.seeds : [];
  return {
    total: stock.length + seeds.length,
    low: stock.filter(s => s.quantity <= s.threshold).length + seeds.filter(lowSeed).length,
  };
}

export class StockError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const staleStock = () => new StockError("Inventory changed. Refresh and check the latest count before retrying.", 409);

function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1_000_000_000 ||
      Math.round(value * 1000) / 1000 !== value) {
    throw new StockError("Enter a nonnegative amount with up to three decimal places.");
  }
  return value;
}
function label(value: unknown, limit: number) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > limit || /[\u0000-\u001f]/.test(value)) {
    throw new StockError("Enter a valid item name and unit.");
  }
  return value.trim();
}
function details(raw: Record<string, unknown>): Details {
  if ((raw.category !== "Supply" && raw.category !== "Fertilizer") ||
      typeof raw.site !== "string" || !Object.hasOwn(stockSites, raw.site)) {
    throw new StockError("Choose a category and location.");
  }
  const threshold = number(raw.threshold);
  const target = raw.target == null ? raw.target : number(raw.target);
  if (target != null && target <= threshold) {
    throw new StockError("Restock to an amount above the reorder point, or leave the target blank.");
  }
  return { category: raw.category, site: raw.site as Site, threshold,
    ...(target === undefined ? {} : { target }),
    name: label(raw.name, 80), unit: label(raw.unit, 24) };
}

// The browser supplies an item ID and expected revision, never a database key,
// signed-in identity, audit history, or computed balance.
export function parseChange(input: unknown): InventoryChange {
  const raw = input as Record<string, unknown>;
  if (!raw || typeof raw.id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(raw.id) ||
      typeof raw.action !== "string" || !Object.hasOwn(stockActions, raw.action) ||
      typeof raw.revision !== "number" || !Number.isSafeInteger(raw.revision) ||
      raw.revision < 0 || (raw.action === "create") !== (raw.revision === 0)) {
    throw new StockError("Invalid supply update.");
  }
  const change: InventoryChange = { id: raw.id, revision: raw.revision, action: raw.action as Action };
  if (raw.action !== "edit") {
    change.amount = number(raw.amount);
    if ((raw.action === "use" || raw.action === "receive") && change.amount === 0) {
      throw new StockError("Enter an amount greater than zero.");
    }
  }
  if (raw.action === "create" || raw.action === "edit") Object.assign(change, details(raw));
  return change;
}

export function readStock(id: string, value: string | null): Stock {
  try {
    const row = JSON.parse(value ?? "null");
    const info = details(row);
    if (row.id !== id || !Number.isSafeInteger(row.revision) || row.revision < 1 ||
      !Array.isArray(row.history) || row.history.some((h: Entry) =>
        !h || typeof h.actor !== "string" || !Object.hasOwn(stockActions, h.action) ||
        !Object.hasOwn(stockSites, h.site) || !Number.isFinite(Date.parse(h.at)) ||
        [h.previous,h.after,h.threshold].some(n => number(n) !== n))) throw Error();
    return { ...info, id, revision: row.revision, quantity: number(row.quantity), history: row.history };
  } catch {
    throw new StockError("A supply record could not be read. Check inventory before making changes.", 409);
  }
}

export function applyChange(current: Stock | null, input: unknown, actor: string, at: string): Stock {
  const c = parseChange(input);
  if (c.revision !== (current?.revision ?? 0) || (current && current.id !== c.id)) throw staleStock();
  // Older clients omit the target. A blank field on the new form explicitly clears it.
  const info = c.action === "create" || c.action === "edit"
    ? details({ ...c, target: c.target === undefined ? current?.target : c.target })
    : details(current!);
  if (current && current.unit !== info.unit) throw new StockError("Keep the original unit when adjusting stock.");
  const previous = current?.quantity ?? 0;
  const delta = Math.round((c.amount ?? 0) * 1000);
  const next = c.action === "use" || c.action === "receive"
    ? (Math.round(previous * 1000) + (c.action === "use" ? -delta : delta)) / 1000 : c.amount ?? previous;
  if (next < 0) throw new StockError("That exceeds the amount on hand. Check the count first.");
  const entry = { at, actor, action: c.action, previous, after: next, site: info.site, threshold: info.threshold,
    ...(info.target === undefined ? {} : { target:info.target }) };
  return { ...info, id: c.id, revision: c.revision + 1, quantity: number(next),
    history: [entry, ...(current?.history ?? [])].slice(0, 12) };
}
