import { beforeEach, expect, it, vi } from "vitest";
import { PATCH, DELETE } from "@/app/api/orders/[orderId]/route";

const { materialize, data, audit, email } = vi.hoisted(() => ({
  materialize: vi.fn(), data: vi.fn(), audit: vi.fn(), email: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({
  auth: { getUser: () => ({ data: { user: { id: "admin" } } }) },
  from: () => ({ select: () => ({ eq: () => ({ single: () => ({ data: { role: "admin", is_active: true } }) }) }) }),
}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({
  from: data, auth: { admin: { getUserById: () => ({ data: { user: { email: "chef@example.test" } } }) } },
}) }));
vi.mock("@/lib/email", () => ({ sendOrderConfirmedEmail: email }));
vi.mock("@/lib/order-audit", () => ({ recordOrderAudit: audit }));
vi.mock("@/lib/materialize-deliveries", () => ({ materializeDeliveryItems: materialize }));

const params = { params: Promise.resolve({ orderId: "o1" }) };
const request = () => new Request("https://example.invalid/", { method: "PATCH", body: JSON.stringify({ status: "fulfilled" }) });
const original = { id: "o1", status: "in_progress", delivery_date: "2026-12-28" };
beforeEach(() => { vi.clearAllMocks(); });

it("prevents manual fulfillment of an unchecked kitchen line", async () => {
  const q = { select: () => q, eq: () => q, is: () => q, not: () => q,
    maybeSingle: () => ({ data: original }), limit: () => ({ data: [{ id: "unchecked" }] }) };
  data.mockReturnValue(q);
  const response = await PATCH(request(), params);
  expect(response.status).toBe(409);
  expect(materialize).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
  expect(email).not.toHaveBeenCalled();
});

it("does not delete any child separately when harvest history prevents a cascade", async () => {
  const q = { delete: () => q, eq: () => q, in: () => q, select: () => ({ error: { code: "23503" } }) };
  data.mockReturnValue(q);
  expect((await DELETE(request(), params)).status).toBe(409);
  expect(data.mock.calls.map(c => c[0])).toEqual(["orders"]);
});

it("sends the chosen unit on a complete order when the catalog has multiple choices", async () => {
  materialize.mockResolvedValue({ created: 1, failed: false });
  const line = { unit_type: "lg", quantity_requested: 2, quantity_fulfilled: 2,
    availability_item: { item: { name: "Kale", unit_type: "sm,lg" } } };
  const q = { select: () => q, eq: () => q, is: () => q, not: () => q, update: () => q,
    data: [], maybeSingle: () => ({ data: original }), limit: () => ({ data: [] }),
    single: () => ({ data: { ...original, status: "fulfilled", order_items: [line] } }) };
  data.mockReturnValue(q);
  expect((await PATCH(request(), params)).status).toBe(200);
  expect(email.mock.calls[0][0].items).toMatchObject([{ unit: "lg", fulfilledQty: 2 }]);
});
