import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "@/app/api/orders/[orderId]/shortage/route";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(), email: vi.fn(), audit: vi.fn(), preview: vi.fn(), lease: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "manager" } } }) },
    from: () => ({
      select() { return this; }, eq() { return this; },
      single: async () => ({ data: { role: "admin", is_active: true, full_name: "Manager" } }),
    }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/email", () => ({ sendShortageEmail: mocks.email }));
vi.mock("@/lib/order-audit", () => ({ recordOrderAudit: mocks.audit }));
vi.mock("@/lib/operations/preview", () => ({ previewOnly: mocks.preview }));
vi.mock("@/lib/delivery-write", async (original) => ({
  ...await original<typeof import("@/lib/delivery-write")>(), withDeliveryWrite: mocks.lease,
}));

const version = "00000000-0000-4000-8000-000000000004";
const input = { order_item_id: "line", expected_quantity: 5, expected_version: null, quantity_fulfilled: 3, shortage_reason: "Weather" };
const order = { id: "order", delivery_date: "2026-12-31", restaurant_id: "PRESS", status: "submitted", chef_id: "chef" };
const baseLine = {
  id: "line", order_id: "order", quantity_requested: 5, unit_type: "lbs", field_version: null,
  packed_at: null, dropped_at: null, received_at: null,
  availability_item: { item: { name: "Sungold", unit_type: "each,lbs" } },
};

async function send(change: Record<string, unknown> = {}, batch = false) {
  const items = batch ? [input, input] : [{ ...input, ...change }];
  return PATCH(new Request("https://farm.test/api/orders/order/shortage", {
    method: "PATCH", body: JSON.stringify({ items }),
  }), { params: Promise.resolve({ orderId: order.id }) });
}

// Evaluate the actual UPDATE filters against the row present *at write time*.
function setup(changes: Record<string, unknown> = {}, delivery: Record<string, unknown> | null = null) {
  const line: Record<string, unknown> = { ...baseLine, ...changes };
  const mutate = vi.fn();
  const client = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "test@example.invalid" } } }) } },
    from(table: string) {
      let patch: Record<string, unknown> = {};
      const conditions: [string, unknown][] = [];
      return {
        select() { return this; },
        update(values: Record<string, unknown>) { patch = values; return this; },
        eq(field: string, value: unknown) {
          if (value === null) throw new Error("SQL null requires is()");
          conditions.push([field, value]); return this;
        },
        is(field: string, value: unknown) { conditions.push([field, value]); return this; },
        single: async () => ({ data: { ...order, order_items: [line] } }),
        async maybeSingle() {
          if (table === "deliveries") return { data: delivery };
          if (!conditions.every(([field, value]) => line[field] === value)) return { data: null };
          mutate(patch);
          Object.assign(line, patch);
          return { data: line };
        },
      };
    },
  };
  mocks.admin.mockReturnValue(client);
  return mutate;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.preview.mockReturnValue(false);
  mocks.lease.mockImplementation((_client, _date, write) => write());
});

describe("shortage snapshot and receiving safeguards", () => {
  it.each([
    { quantity_requested: 8 }, { field_version: version }, { packed_at: "now" },
    { received_at: "now" }, { dropped_at: "now" }, { order_id: "other" }, { id: "other" },
  ])("does not save, email or audit a stale row %j", async (change) => {
    const mutate = setup(change);
    expect((await send()).status).toBe(409);
    expect(mutate).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("does not clear a shortage when another check replaced the version", async () => {
    const mutate = setup({ is_shorted: true });
    expect((await send({ expected_version: version, clear: true })).status).toBe(409);
    expect(mutate).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });
  it("requires an explicit snapshot and a single line per save", async () => {
    expect((await send({ expected_version: undefined })).status).toBe(409);
    expect((await send({ expected_quantity: undefined })).status).toBe(409);
    expect((await send({}, true)).status).toBe(400);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("respects receiver sign-off and the existing delivery lease", async () => {
    const mutate = setup({}, { closed_at: "now" });
    expect((await send()).status).toBe(409);
    mocks.lease.mockResolvedValueOnce(null);
    expect((await send()).status).toBe(409);
    expect(mutate).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });
  it("blocks previews without accessing field columns", async () => {
    mocks.preview.mockReturnValue(true);
    expect((await send()).status).toBe(403);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("saves 3 of 5 on a legacy line and uses the selected container in the chef notice", async () => {
    const mutate = setup();
    expect((await send({ replacement: { label: "Cherry", quantity: 2, unit: "lbs" } })).status).toBe(200);
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ quantity_fulfilled: 3, is_shorted: true, replacement_label: "Cherry" }));
    expect(mocks.email).toHaveBeenCalledWith(expect.objectContaining({
      shortages: [expect.objectContaining({ requestedQty: 5, fulfilledQty: 3, unit: "lbs", replacement: "Cherry (2 LBS)" })],
    }));
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });
  it("clears the correct version and removes the substitution", async () => {
    const mutate = setup({ field_version: version, is_shorted: true, replacement_label: "Cherry" });
    expect((await send({ expected_version: version, clear: true })).status).toBe(200);
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ quantity_fulfilled: 5, is_shorted: false, replacement_label: null }));
    expect(mocks.email).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });
});
