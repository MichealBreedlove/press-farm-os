import { beforeEach, expect, it, vi } from "vitest";
import { POST as add, DELETE as remove } from "@/app/api/orders/[orderId]/extras/route";
import { POST as edit } from "@/app/api/deliveries/route";
import { materializeDeliveryItems } from "@/lib/materialize-deliveries";
import { rollupByMonth } from "@/lib/reports/aggregate";
import { isAddedExtra } from "@/lib/delivery-write";

// Run the real handlers against a private, in-memory store. There is no
// Supabase connection, live delivery or notification client in this suite.
const { from, rpc, access } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), access: {role:"admin"} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from, rpc }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/api-auth", () => ({
  requireRole: () => ({ ok: true, role: access.role }),
  requireAdmin: () => ({ ok: true, role: "admin" }),
}));

const date = "2026-12-21";
const restaurant = "kitchen";
const params = { params: Promise.resolve({ orderId: "order" }) };
const requestId = "a8424cc9-6448-4d31-9fcc-cbfa92bdee51";
const make = (body: unknown) => new Request("https://example.invalid/", { method: "POST", body: JSON.stringify(body) });
const extra = (id = requestId, price = 1.5) => add(make({
  request_id: id, item_id: "crop", quantity: 3, unit: "lg", unit_price: price,
}), params);
type Row = Record<string, any>;
let tables: Record<string, Row[]>;
let sequence: number;
const store = { from };
const lines = () => tables.delivery_items;
const header = () => tables.deliveries[0];
function save(rows: Row[], override = {}) {
  return edit(make({
    delivery_date: date, restaurant_id: restaurant, items: rows,
    expected_line_ids: lines().map(r => r.id), expected_updated_at: header().updated_at, ...override,
  }));
}

beforeEach(() => {
  sequence = 0;
  const item = { id: "crop", unit_type: "lg", default_price: 10 };
  tables = {
    farms: [{ id: "farm" }], farm_settings: [], items: [item], deliveries: [], delivery_items: [],
    orders: [{ id: "order", delivery_date: date, status: "in_progress", restaurant_id: restaurant,
      order_items: [{ id: "order-line", availability_item: { item }, quantity_requested: 8,
        size_label: "Large", unit_type: "lg", unit_price_at_order: 2, picked_at: "yes" }] }],
  };
  // Manual edits use the transaction tested in delivery-postgres.test.ts.
  // Emulate its successful writes and version/lock errors in this flow.
  rpc.mockImplementation(async (name: string, args: Row) => {
    expect(name).toBe("save_delivery_logs");
    expect(args).toMatchObject({ p_import: false, p_preview: false });
    const g = args.p_logs[0];
    if (header().closed_at || header().status === "finalized") return { error: { message: "LOCKED_DELIVERY" } };
    if (header().updated_at !== g.updated_at) return { error: { message: "STALE_DELIVERY" } };
    await from("delivery_items").upsert(g.lines.map((line: Row) => ({ ...line, delivery_id: header().id })));
    if (g.removed_line_ids.length) await from("delivery_items").delete().in("id", g.removed_line_ids);
    return { data: { deliveries: [header()], actions: ["Update"], lines: g.lines.length } };
  });
  from.mockImplementation((table: string) => {
    if (!(table in tables)) throw Error("Unexpected table " + table);
    const filters: ((row: Row) => boolean)[] = [];
    let operation = "read", data: any, fields = "*", single = false;
    const chain: any = {
      select(columns: string) { fields = columns; return chain; },
      eq(k: string, v: any) { filters.push(r => r[k] === v); return chain; },
      is(k: string, v: null) { filters.push(r => (r[k] ?? null) === v); return chain; },
      in(k: string, values: any[]) { filters.push(r => values.includes(r[k])); return chain; },
      lt(k: string, v: any) { filters.push(r => r[k] < v); return chain; },
      order() { return chain; }, limit() { return chain; },
      single() { single = true; return chain; }, maybeSingle() { single = true; return chain; },
      upsert(value: Row[]) { data = value; operation = "upsert"; return chain; },
      insert(value: any) { data = [value].flat(); operation = "insert"; return chain; },
      update(value: any) { data = value; operation = "update"; return chain; },
      delete() { operation = "delete"; return chain; },
      then(resolve: (result: any) => void) {
        const all = tables[table];
        let rows = all.filter(r => filters.every(f => f(r)));
        if (operation === "read" && table === "delivery_items" && fields.includes("delivery_id")) {
          expect(fields.split(/,\s*/)).toEqual(expect.arrayContaining(["id", "unit", "is_bonus", "size_label"]));
        }
        if (operation === "insert") {
          if (data.some((r: Row) => all.some(a => (r.id && a.id === r.id) ||
              (table === "farm_settings" && r.key === a.key && r.farm_id === a.farm_id)))) {
            resolve({ data: null, error: { code: "23505" } });
            return;
          }
          rows = data.map((r: Row) => ({ id: "new-" + ++sequence, ...r }));
          all.push(...rows);
        }
        if (operation === "upsert") {
          expect(data.every((row: Row) => !!row.id)).toBe(true);
          expect(new Set(data.map((row: Row) => row.id)).size).toBe(data.length);
          for (const row of data) {
            const prior = all.find(r => r.id === row.id);
            if (prior) Object.assign(prior, row);
            else all.push({ ...row });
          }
        }
        if (operation === "delete") tables[table] = all.filter(r => !rows.includes(r));
        if (operation === "update") rows.forEach(r => Object.assign(r, data));
        if (table === "delivery_items" && operation !== "read") {
          for (const row of lines()) row.line_total = Math.round(row.quantity * row.unit_price * 100) / 100;
          header().total_value = lines().reduce((sum, r) => sum + r.line_total, 0);
          header().updated_at = "version-" + ++sequence;
        }
        const result = rows.map(r => fields.includes("delivery:deliveries") ? { ...r, delivery: header() } : { ...r });
        resolve({ data: single ? result[0] ?? null : result, error: null });
      },
    };
    return chain;
  });
});

it("counts an early extra once, retries safely and includes both prices in the monthly report", async () => {
  expect((await extra()).status).toBe(200);
  expect((await extra()).status).toBe(200);
  expect(lines()).toHaveLength(1);
  expect(await materializeDeliveryItems(store, date)).toMatchObject({ created: 1, failed: false });
  expect(await materializeDeliveryItems(store, date)).toMatchObject({ created: 0, failed: false });
  expect(lines().map(r => [r.quantity, r.unit_price])).toEqual([[3, 1.5], [8, 2]]);
  expect(rollupByMonth([header() as any], [], () => restaurant)["2026-12"])
    .toMatchObject({ total_value: 20.5, by_restaurant: { kitchen: 20.5 } });
  expect((await extra("94572a39-88ec-4121-88d4-df61ba507fc6", 0)).status).toBe(200);
  expect(lines()).toHaveLength(3);
  expect(header().total_value).toBe(20.5);
  expect(tables.farm_settings).toHaveLength(0);
});

it.each(["before", "after"])("counts eight ordered plus eight paid extras %s logging, then reverses only the extra", async timing => {
  const log = () => materializeDeliveryItems(store, date);
  if (timing === "after") expect((await log()).created).toBe(1);
  const submit = () => add(make({
    request_id: requestId, item_id: "crop", quantity: 8, unit: "lg", unit_price: 2,
  }), params);
  expect((await submit()).status).toBe(200);
  expect((await log()).failed).toBe(false);
  expect((await submit()).status).toBe(200);
  expect((await log()).created).toBe(0);
  expect(lines()).toHaveLength(2);
  expect(lines().reduce((total, row) => total + row.quantity, 0)).toBe(16);
  expect(header().total_value).toBe(32);
  const bonus = lines().find(isAddedExtra)!;
  const undo = await remove(new Request("https://example.invalid/?lineId=" + bonus.id), params);
  expect(undo.status).toBe(200);
  expect((await log()).created).toBe(0);
  expect(lines()).toHaveLength(1);
  expect(isAddedExtra(lines()[0])).toBe(false);
  expect(lines()[0].quantity).toBe(8);
  expect(header().total_value).toBe(16);
});

it("keeps a real addition through a manual correction and rejects a stale replacement", async () => {
  await extra();
  const old = lines()[0];
  expect((await save([{ ...old, quantity: 4 }])).ok).toBe(true);
  expect(isAddedExtra(lines()[0])).toBe(true);
  expect(lines()[0].id).toBe(old.id);
  expect((await extra()).status).toBe(409);
  expect((await save([lines()[0]], { expected_line_ids: ["missing"] })).status).toBe(409);
  expect((await save([lines()[0]], { expected_updated_at: "stale" })).status).toBe(409);
  expect((await materializeDeliveryItems(store, date)).created).toBe(1);
  expect(header().total_value).toBe(22);
  expect((await save(lines().map(row => ({ ...row })))).status).toBe(200);
  expect(lines()).toHaveLength(2);
  expect(lines().filter(isAddedExtra)).toHaveLength(1);
  expect(header().total_value).toBe(22);
});

it("keeps a manually reclassified base from becoming a charge again", async () => {
  await materializeDeliveryItems(store, date);
  expect((await save([{ ...lines()[0], is_bonus: true, unit_price: 0 }])).ok).toBe(true);
  expect(isAddedExtra(lines()[0])).toBe(false);
  expect((await materializeDeliveryItems(store, date)).created).toBe(0);
  expect(header().total_value).toBe(0);
});

it.each(["closed_at", "finalized"])("blocks extra add, remove, edit and automatic writes after %s", async lock => {
  await extra();
  if (lock === "closed_at") header().closed_at = "signed";
  else header().status = "finalized";
  const before = JSON.stringify(lines());
  expect((await extra()).status).toBe(409);
  expect((await remove(new Request("https://example.invalid/?lineId=" + lines()[0].id), params)).status).toBe(409);
  expect((await save(lines())).status).toBe(409);
  expect((await materializeDeliveryItems(store, date)).created).toBe(0);
  expect(JSON.stringify(lines())).toBe(before);
});

it("does not duplicate the order if two close-outs run together", async () => {
  await extra();
  const results = await Promise.all([materializeDeliveryItems(store, date), materializeDeliveryItems(store, date)]);
  expect(results.reduce((sum, r) => sum + r.created, 0)).toBe(1);
  expect(lines()).toHaveLength(2);
  expect(header().total_value).toBe(20.5);
  expect((await materializeDeliveryItems(store, date)).created).toBe(0);
});

it.each(["received_at", "packed_at", "dropped_at"])("keeps an extra after %s, even before sign-off", async stage => {
  expect((await extra()).ok).toBe(true);
  const line = lines()[0];
  line[stage] = "2026-12-21T19:00:00Z";
  const res = await remove(new Request("https://example.invalid/?lineId=" + line.id), params);
  expect(res.status).toBe(409);
  expect(lines()).toHaveLength(1);
  expect(header().total_value).toBe(4.5);
});

it("rejects stale and accepts current versions for an extra with the same line ID", async () => {
  expect((await extra()).ok).toBe(true);
  const line = lines()[0];
  line.field_version = requestId;
  const undo = (v: string) => remove(new Request("https://example.invalid/?lineId=" + line.id + "&version=" + v), params);
  expect((await undo("initial")).status).toBe(409);
  expect(lines()).toHaveLength(1);
  expect((await undo(requestId)).ok).toBe(true);
  expect(lines()).toHaveLength(0);
});

it.each(["admin","harvester"])("prevents %s removing a regular line marked as bonus through extras", async role => {
  await materializeDeliveryItems(store,date);
  expect((await save([{...lines()[0],is_bonus:true,unit_price:0}])).ok).toBe(true);
  access.role=role;
  try {
    expect((await remove(new Request("https://example.invalid/?lineId="+lines()[0].id),params)).status).toBe(403);
    expect(lines()).toHaveLength(1);
  } finally { access.role="admin"; }
});

it("requires explicit removals and never interprets a blank price as a deletion", async () => {
  await extra();
  await materializeDeliveryItems(store,date);
  const [bonus, regular] = lines();
  const before = JSON.stringify(lines());
  expect((await save([regular])).status).toBe(409);
  expect((await save([regular, { ...bonus, unit_price: "" }])).status).toBe(400);
  expect((await save([regular, { ...bonus, quantity: 0 }])).status).toBe(400);
  expect(JSON.stringify(lines())).toBe(before);
  expect((await save([{ ...regular, unit_price: 0 }], { removed_line_ids: [bonus.id] })).status).toBe(200);
  expect(lines()).toHaveLength(1);
  expect(header().total_value).toBe(0);
});
