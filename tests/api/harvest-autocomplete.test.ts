import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ materialize: vi.fn(), picks: vi.fn(), audit: vi.fn(), log: [] as string[] }));
vi.mock("@/lib/materialize-deliveries", () => ({ materializeDeliveryItems: mocks.materialize }));
vi.mock("@/lib/planting-calendar/server", () => ({ recordPicks: mocks.picks }));
vi.mock("@/lib/order-audit", () => ({ recordOrderAudit: mocks.audit }));

import { autoCompleteHarvestLists } from "@/lib/harvest-autocomplete-server";

const PICK = "2026-12-28T22:00:00Z";
const at = (hours: number) => new Date(Date.parse(PICK) + hours * 3_600_000);
type Row = Record<string, any>;
let tables: { orders: Row[]; order_items: Row[] };

/** Just enough of the query builder: filters, select, update. */
function admin() {
  const get = (r: Row, k: string) => r[k] ?? null;
  return { from(name: "orders" | "order_items") {
    let rows = tables[name];
    let patch: Row | null = null;
    const q: any = {
      select: () => q, order: () => q, range: () => q,
      update: (p: Row) => { patch = p; return q; },
      in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
      is: (k: string, v: unknown) => { rows = rows.filter((r) => get(r, k) === v); return q; },
      not: (k: string, _op: string, v: unknown) => { rows = rows.filter((r) => get(r, k) !== v); return q; },
      gte: (k: string, v: string) => { rows = rows.filter((r) => r[k] >= v); return q; },
      lte: (k: string, v: string) => { rows = rows.filter((r) => r[k] <= v); return q; },
      then: (ok: (v: unknown) => unknown) => {
        if (patch) { mocks.log.push(`${name}:${Object.keys(patch)[0]}`); rows.forEach((r) => Object.assign(r, patch)); }
        const data = name === "orders" ? rows.map((r) => ({ ...r, order_items: tables.order_items.filter((l) => l.order_id === r.id) })) : rows.map((r) => ({ ...r }));
        return Promise.resolve({ data, error: null }).then(ok);
      },
    };
    return q;
  } } as any;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.log.length = 0;
  mocks.materialize.mockImplementation(async () => { mocks.log.push("delivery"); return { created: 1, failed: false }; });
  tables = {
    orders: [{ id: "a", restaurant_id: "r", delivery_date: "2026-12-28", status: "submitted" }],
    order_items: [
      { id: "1", order_id: "a", quantity_requested: 4, picked_at: PICK, updated_at: PICK, is_shorted: false },
      { id: "2", order_id: "a", quantity_requested: 2, picked_at: null, updated_at: PICK, is_shorted: false },
      { id: "3", order_id: "a", quantity_requested: 9, quantity_fulfilled: 1, picked_at: null, updated_at: PICK, is_shorted: true },
    ],
  };
});

describe("autoCompleteHarvestLists", () => {
  it("changes nothing while a list with unchecked items is only at the reminder", async () => {
    expect(await autoCompleteHarvestLists(admin(), at(40))).toMatchObject({ ok: true, completed: [] });
    expect(mocks.log).toEqual([]);
  });
  it("at 48 hours records the delivery, marks the rest harvested, then completes", async () => {
    expect(await autoCompleteHarvestLists(admin(), at(48))).toMatchObject({ ok: true, completed: ["2026-12-28"] });
    expect(mocks.log[0]).toBe("delivery");
    expect(mocks.log.at(-1)).toBe("orders:status");
    expect(mocks.materialize).toHaveBeenCalledWith(expect.anything(), "2026-12-28", { assumeFulfilledOrderIds: ["a"] });
    expect(mocks.picks).toHaveBeenCalledWith(expect.anything(), ["2"], true, null, "delivery");
    expect(tables.order_items.map((l) => l.quantity_fulfilled)).toEqual([4, 2, 1]); // short stays short
    expect(tables.order_items[2].picked_at).toBeNull();
    expect(tables.orders[0].status).toBe("fulfilled");
    expect(mocks.audit.mock.calls[0][1]).toMatchObject({ action: "fulfilled", detail: { automatic: true, marked_harvested: 1 } });
    expect(await autoCompleteHarvestLists(admin(), at(50))).toMatchObject({ completed: [] }); // once only
  });
  it("completes a fully checked list at 12 hours without touching the checks", async () => {
    tables.order_items[1].picked_at = PICK;
    expect(await autoCompleteHarvestLists(admin(), at(12))).toMatchObject({ completed: ["2026-12-28"] });
    expect(mocks.picks).not.toHaveBeenCalled();
    expect(tables.orders[0].status).toBe("fulfilled");
  });
  it("leaves the list open when the delivery record fails", async () => {
    mocks.materialize.mockResolvedValue({ created: 0, failed: true, error: "busy" });
    expect(await autoCompleteHarvestLists(admin(), at(48))).toMatchObject({ ok: false, failed: [{ date: "2026-12-28", error: "busy" }] });
    expect(tables.orders[0].status).toBe("submitted");
    expect(tables.order_items[1].picked_at).toBeNull();
  });
});
