import { beforeEach, expect, it, vi } from "vitest";
import { POST as notify } from "@/app/api/availability/notify/route";
import { POST as receipts } from "@/app/api/expenses/receipts/send/route";

const { mail, receipt, db } = vi.hoisted(() => ({ mail: vi.fn(), receipt: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: db,
    auth: { admin: { listUsers: () => ({ data: { users: ["a","b","c"].map(id => ({ id, email: id + "@example.test" })) } }) } },
    storage: { from: () => ({ download: async () => ({ data: new Blob(["receipt"]) }) }) },
  }),
}));
vi.mock("@/lib/api-auth", () => ({ requireAdmin: () => ({ ok: true }) }));
vi.mock("@/lib/email", () => ({ sendAvailabilityPublishedEmail: mail }));
vi.mock("@/lib/resend/client", () => ({ safeResendSend: receipt }));
vi.mock("@/lib/receipts-server", () => ({
  loadReceiptMonth: async () => ({ month: "2026-12", adminEmail: "admin@example.test", recipient: "live@example.test", sent: null }),
  receiptsToSend: () => [{ id: "one", receipt_path: "one.pdf", date: "2026-12-10", category: "seeds", vendor: "Farm", amount: 8, receipt_type: "application/pdf" }],
}));

const request = (body: object) => new Request("https://example.invalid/", { method: "POST", body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); });

it("counts only accepted chef messages and can target just the failed accounts", async () => {
  const rows: Record<string, unknown[]> = {
    restaurants: [{ id: "r", name: "Farm" }],
    restaurant_users: ["a","b","c"].map(user_id => ({ user_id, restaurant_id: "r" })),
    profiles: ["a","b","c"].map(id => ({ id })),
  };
  db.mockImplementation((table: string) => {
    const q = { data: rows[table] ?? [], select: () => q, order: () => q, range: () => q, eq: () => q, neq: () => q, in: () => q };
    return q;
  });
  mail.mockResolvedValueOnce({ ok: true, id: "accepted" }).mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error("offline"));
  const failed = await notify(request({ delivery_date: "2026-12-30" }));
  expect(failed.status).toBe(502);
  expect(await failed.json()).toMatchObject({ emailsSent: 1, failed: 2, failedIds: ["b","c"] });
  mail.mockClear().mockResolvedValue({ ok: true, id: "ok" });
  const retry = await notify(request({ delivery_date: "2026-12-30", retryIds: ["b","c"] }));
  expect(await retry.json()).toMatchObject({ emailsSent: 2, failed: 0 });
  expect(mail.mock.calls.map(([m]) => m.toEmail)).toEqual(["b@example.test","c@example.test"]);
});

it("does not write settings or contact purchasing on a receipt test", async () => {
  receipt.mockResolvedValue({ data: { id: "preview" } });
  const result = await receipts(request({ month: "2026-12", recipient: "different@example.test", test: true }));
  expect(result.status).toBe(200);
  expect(receipt.mock.calls[0][0].to).toBe("admin@example.test");
  expect(receipt.mock.calls[0][0].cc).toBeUndefined();
  expect(db).not.toHaveBeenCalled();
});
