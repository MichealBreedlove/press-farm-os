import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Deliveries from "@/app/admin/deliveries/View";
import Items from "@/app/admin/reports/items/View";
import { createAdminClient } from "@/lib/supabase/admin";
import { makeSupabaseMock } from "./helpers/supabase-mock";

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireAdmin: async () => ({ ok: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), redirect: () => { throw Error("redirect"); } }));

function load(data: Parameters<typeof makeSupabaseMock>[0]) {
  const db = makeSupabaseMock(data);
  vi.mocked(createAdminClient).mockReturnValue(db as unknown as ReturnType<typeof createAdminClient>);
  return db;
}

const delivery = (id: string, date: string) => ({
  id, delivery_date: date, total_value: 10, status: "logged", restaurants: { name: "PRESS" },
});
const history = async (month?: string) => renderToStaticMarkup(
  await Deliveries({ searchParams: Promise.resolve({ month }) })
);

describe("consolidated delivery and item views", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-01T02:00:00Z")); // Dec 31 in California
  });
  afterEach(() => { vi.useRealTimers(); });

  it("shows the bookmarked month without suggesting current dates or finalization", async () => {
    load({
      deliveries: [delivery("a", "2026-11-30"), delivery("b", "2026-12-31")],
      delivery_dates: [{ date: "2026-12-31" }],
    });
    const html = await history("2026-11");
    expect(html).toContain("November 2026 Total");
    expect(html).toContain("$10.00");
    expect(html).toContain("1 delivery logged");
    expect(html).not.toContain("Finalize Month");
    expect(html).not.toContain("2026-12-31");
    expect(html).toContain('href="/admin/orders?view=deliveries&amp;month=2026-11"');
    expect(html).toContain('href="/admin/deliveries/2026-11-30?month=2026-11"');
    expect(html).toContain('href="/admin/orders?view=deliveries"');
  });

  it("counts every delivery in a busy month and ignores malformed month filters", async () => {
    load({
      deliveries: Array.from({ length: 64 }, (_, n) => delivery(String(n), "2026-12-31")),
      delivery_dates: [{ date: "2026-12-31" }],
    });
    const html = await history("2026-13");
    expect(html).toContain("December 2026 Total");
    expect(html).toContain("$640.00");
    expect(html).toContain("64 deliveries logged");
    expect(html).toContain("Finalize Month");
    expect(html).not.toContain("Next up");
    expect(html).not.toContain("Filtered to");
  });

  it("counts a crop once, counts kitchens separately and preserves units and fractions", async () => {
    const line = (date: string, deliveryId: string, unit: string, size: string) => ({
      delivery_id: deliveryId, quantity: 1.25, unit, size_label: size, line_total: 5,
      items: { id: "pepper", name: "Pepper", is_archived: false },
      deliveries: { delivery_date: date }, "deliveries.delivery_date": date,
    });
    load({ items: [{ id: "pepper", is_archived: false }], delivery_items: [
      line("2026-12-02", "a", "lbs", "Small"), line("2026-12-02", "a", "lbs", "Large"),
      line("2026-12-31", "b", "bu", ""), line("2026-12-01", "older", "lbs", "Expired"),
      line("2027-01-01", "future", "lbs", "Future"),
    ] });
    const html = renderToStaticMarkup(await Items({ searchParams: Promise.resolve({ window: "month" }) }));
    expect(html).toMatch(/>1<\/p><p[^>]*>Active Items/);
    expect(html).toMatch(/>2<\/p><p[^>]*>Deliveries/);
    expect(html).toContain("$15.00");
    expect(html).toContain("1.25 LBS");
    expect(html).toContain("1.25 BU");
    expect(html).toContain("Pepper · Small");
    expect(html).toContain("Pepper · Large");
    expect(html).not.toMatch(/Expired|Future|Total Units/);
    expect(html).toContain("/admin/reports?section=items&amp;window=quarter");
  });

  it("does not render a misleading empty report when the catalog fails", async () => {
    const db = load({});
    const build = db.from.getMockImplementation()!;
    db.from.mockImplementation(table => {
      const query = build(table);
      if (table === "items") {
        const failure = { data: null, error: "offline" };
        query.then = (resolve: (value: typeof failure) => void) => Promise.resolve(failure).then(resolve);
      }
      return query;
    });
    await expect(Items({ searchParams: Promise.resolve({ window: "quarter" }) })).rejects.toThrow("Could not load all delivery items");
  });
});
