import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/orders/route";

const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), mail: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ from: mock.from, rpc: mock.rpc }) }));
vi.mock("@/lib/api-auth", () => ({
  requireUser: async () => ({ ok: true, user: { id: "chef-two" } }),
  requireAdmin: vi.fn(),
}));
vi.mock("@/lib/email", () => ({
  sendOrderSubmittedEmail: mock.mail,
  sendOrderConfirmationEmail: mock.mail,
}));

it("stops a shared tablet submission after the signed-in account changes, before reading or writing the kitchen order", async () => {
  const response = await POST(new Request("https://example.invalid/api/orders", {
    method: "POST",
    body: JSON.stringify({
      restaurant_id: "press", delivery_date: "2026-12-28", draft_actor_id: "chef-one",
      items: [{ availability_item_id: "mint", quantity: 2 }],
    }),
  }));
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/sign-in changed/i);
  expect(mock.from).not.toHaveBeenCalled();
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.mail).not.toHaveBeenCalled();
});
