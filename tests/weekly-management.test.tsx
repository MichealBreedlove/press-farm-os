import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import config from "../vercel.json";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { closedWeek, compareWeeks, parseWeek, summarizeWeek, weeklyCsv, weeklyKey, type WeeklyInput } from "@/lib/reports/weekly";
import { weeklyPair } from "@/lib/reports/weekly-server";
import { GET } from "@/app/api/cron/management-weekly/route";
import WeeklyPage from "@/app/admin/reports/weekly/page";
import ReportSample from "@/app/about/phase-9/ReportSample";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw Error(to); } }));

const today = "2026-12-30";
const week = closedWeek(today);
const empty: WeeklyInput = { deliveries: [], shifts: [], expenses: [], lines: [], tasks: [], harvests: [] };
const stamp = "2026-12-30T12:15:00Z";
const cronUrl = "https://example.invalid/api/cron/management-weekly";

function database(fail?: string) {
  const records = new Map<string, string>();
  const upsert = vi.fn((rows: { key: string; value: string }[]) => {
    rows.forEach(r => records.set(r.key, r.value));
    return { error: null };
  });
  const db = { from(table: string) {
    const q: any = {
      select: () => q, eq: () => q, gte: () => q, lte: () => q, order: () => q, upsert,
      in: () => table === "farm_settings" ? {
        data: Array.from(records, ([key, value]) => ({ key, value })), error: null,
      } : q,
      single: () => ({ data: { id: "farm" }, error: null }),
      range: () => ({ data: [], error: fail === table ? "unavailable" : null }),
    };
    return q;
  } };
  return { db: db as any, records, upsert };
}

describe("weekly management reports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CRON_SECRET", "test-only");
    vi.useFakeTimers({ now: new Date(stamp), toFake: ["Date"] });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

  it("waits until Monday, respecting both Pacific midnight offsets", () => {
    expect(closedWeek("2027-01-03")).toEqual(week);
    expect(closedWeek("2027-01-04")).toMatchObject({ start: "2026-12-28", end: "2027-01-03" });
    expect(closedWeek("2026-03-09")).toMatchObject({ from:"2026-03-02T08:00:00Z", until:"2026-03-09T07:00:00Z" });
    expect(closedWeek("2026-11-02")).toMatchObject({ from:"2026-10-26T07:00:00Z", until:"2026-11-02T08:00:00Z" });
  });

  it("excludes void tasks and private names, escapes spreadsheet input and distinguishes missing amounts", () => {
    const d = { id: "1", closed_at: stamp, closed_by_name: "Private", total_value: 15.50,
      delivery_date: week.start, restaurant_id: "a", restaurants: { name: "  =Unsafe" } };
    const result = summarizeWeek(week, { ...empty,
      deliveries: [d, { ...d, id: "2", closed_by_name: "  ", total_value: null }],
      lines: [{ is_shorted: true }], tasks: [
        { status: "completed", completed_at: "2026-12-28T07:59:59Z" },
        { status: "completed", completed_at: week.until },
        { status: "cancelled", completed_at: null }, { status: "superseded", completed_at: null },
      ] }, stamp);
    const prior = summarizeWeek(closedWeek(today, 1), empty, stamp);
    expect(result.totals).toMatchObject({ value: null, unsigned: 1, short: 1, due: 2, unfinished: 1 });
    expect(JSON.stringify(result)).not.toContain("Private");
    expect(weeklyCsv(result, prior)).toContain("'=Unsafe");
    expect(compareWeeks(result, prior).find(m => m.key === "short")?.delta).toBe(1);
    expect(compareWeeks(result, prior).find(m => m.key === "value")?.delta).toBeNull();
    expect(parseWeek(JSON.stringify(result), week)).toEqual(result);
    expect(parseWeek(JSON.stringify(prior), week)).toBeNull();
    expect(parseWeek("{}", week)).toBeNull();
  });

  it("allows only an active admin to reach report data", async () => {
    for (const data of [{ role: "chef", is_active: true }, { role: "admin", is_active: false }]) {
      const q: any = { select: () => q, eq: () => q, single: () => ({ data }) };
      vi.mocked(createClient).mockResolvedValue({ auth: { getUser: () => ({ data: { user: { id: "a" } } }) },
        from: () => q } as any);
      await expect(WeeklyPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("/order");
    }
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("never archives in a preview, without a secret, or under an invalid token", async () => {
    const req = new Request(cronUrl, { headers: { Authorization: "Bearer test-only" } });
    expect((await GET(new Request(cronUrl))).status).toBe(401);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await GET(req)).status).toBe(403);
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(req)).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("catches up once per farm/week and keeps reads and live comparisons write-free", async () => {
    expect(config.crons.filter(c => c.path === "/api/cron/management-weekly").map(c => c.schedule)).toEqual(["15 12 * * *"]);
    const { db, records, upsert } = database();
    vi.mocked(createAdminClient).mockReturnValue(db);
    const req = new Request(cronUrl, { headers: { Authorization: "Bearer test-only" } });
    expect((await weeklyPair(db, today, "2099-12-31")).current.report.start).toBe(week.start);
    expect(upsert).not.toHaveBeenCalled();
    expect((await GET(req)).status).toBe(200);
    expect((await GET(req)).status).toBe(200);
    expect(records.size).toBe(2);
    expect(records.has(weeklyKey(week))).toBe(true);
    expect((await weeklyPair(db, today)).prior.saved).toBe(true);
    expect((await weeklyPair(db, today, week.start, "live")).current.saved).toBe(false);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(expect.any(Array), { onConflict: "farm_id,key", ignoreDuplicates: true });
  });

  it("does not freeze partial weeks after a source fails", async () => {
    const { db, upsert } = database("order_items");
    await expect(weeklyPair(db, today, undefined, "archive")).rejects.toThrow("Incomplete");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("renders the fictional example without a database or manager links", () => {
    const html = renderToStaticMarkup(<ReportSample />);
    expect(html).toContain("Dec 21 – Dec 27, 2026");
    expect(html).not.toContain("/admin/");
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
