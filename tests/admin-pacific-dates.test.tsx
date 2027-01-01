import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { todayPacific } from "@/lib/utils";
import { EmailSettingsClient } from "@/app/admin/settings/emails/EmailSettingsClient";
import { SuggestionBoxClient } from "@/app/admin/settings/suggestions/SuggestionBoxClient";
import { SeedForm } from "@/components/admin/seeds/SeedForm";
import { LogGermTestModal } from "@/components/admin/seeds/LogGermTestModal";
import ExecutiveDashboard from "@/app/admin/reports/executive/ExecutiveDashboard";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

describe("Pacific calendar dates on signed-in pages", () => {
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ["2027-01-01T07:59:59Z", "2026-12-31", "Q3 2026", "2025"],
    ["2027-01-01T08:00:00Z", "2027-01-01", "Q4 2026", "2026"],
    ["2027-04-01T06:59:59Z", "2027-03-31", "Q4 2026", "2026"],
    ["2027-04-01T07:00:00Z", "2027-04-01", "Q1 2027", "2026"],
  ])("uses farm midnight for email defaults and germination dates at %s", (instant, date, quarter, annualYear) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(instant));
    const today = todayPacific();
    expect(today).toBe(date);
    const settings = renderToStaticMarkup(<EmailSettingsClient settings={{}} farmId="farm" today={today} />);
    expect(settings).toContain("Send " + quarter + " Partner Report");
    expect(settings).toContain("Send " + annualYear + " Year-End Report to Partner");
    const germination = renderToStaticMarkup(<LogGermTestModal seedId="seed" onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(germination).toContain('value="' + date + '"');
  });

  it("keeps the server's date if the browser opens the report or form after midnight", () => {
    const today = todayPacific(new Date("2027-01-01T07:59:59Z"));
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-01T08:00:01Z"));
    const form = renderToStaticMarkup(<SeedForm mode="create" items={[]} currentYear={Number(today.slice(0, 4))} />);
    expect(form).toContain('placeholder="2026"');
    expect(form).toContain('min="2016"');
    expect(form).toContain('max="2028"');
    const report = renderToStaticMarkup(<ExecutiveDashboard today={today} data={{
      currentYear: "2026", annualSummaries: [], monthlyRevenue: [], topItemsByRevenue: [], topItemsByQty: [],
      restaurantByYear: [], expenseCategories: [], planterSqFt: 0, greenhouseSqFt: 0, fieldAcres: 1,
      yoyGrowth: null, totalRevenueAllTime: 0, topItemName: "",
    }} />);
    expect(report).toContain("Generated December 31, 2026");
  });

  it("shows the farm date of an evening suggestion", () => {
    const html = renderToStaticMarkup(<SuggestionBoxClient farmId="farm" suggestions={[{
      id: "one", text: "Grow peas", status: "new", author: "Chef", created_at: "2027-01-01T02:00:00Z",
    }]} />);
    expect(html).toContain("Dec 31");
  });
});
