import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/reports/weekly-update/route";

// Exercise the server's skip paths without a database, a draft or email delivery.
const { settings, attempt, send } = vi.hoisted(() => ({
  settings: vi.fn(), attempt: vi.fn(), send: vi.fn(),
}));
vi.mock("@/lib/api-auth", () => ({ requireCronSecret: () => null }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ in: settings }) }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/emails/weekly-update", () => ({ default: vi.fn() }));
vi.mock("@/lib/weekly-update", () => ({
  upcomingMondayISO: () => "2026-12-21", recordWeeklyUpdateAttempt: attempt,
}));
vi.mock("@/lib/resend/client", () => ({ safeResendSend: send }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it.each([
  ["2026-12-21T23:59:59.999Z", "", "", "Before this week"],
  ["2026-12-22T00:00:00.000Z", "weekly_update_last_sent_week", "2026-12-21", "Already sent"],
  ["2026-12-22T00:59:59.999Z", "weekly_update_postponed_week", "2026-12-21", "Postponed"],
  ["2026-12-22T00:01:00.000Z", "weekly_update_send_after", "2026-12-22T00:30:00Z", "5:00 PM"],
  ["2026-12-22T01:00:00.000Z", "", "", "Not this week"],
])("skips %s with %s", async (instant, key, value, reason) => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(instant));
  settings.mockResolvedValue({ data: key ? [{ key, value }] : [] });
  const response = await GET(new Request("https://example.invalid/api/reports/weekly-update"));
  expect(await response.json()).toMatchObject({
    success: true, skipped: true, message: expect.stringContaining(reason),
  });
  expect(send).not.toHaveBeenCalled();
});
