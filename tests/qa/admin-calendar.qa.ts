import { expect, test } from "@playwright/test";

const fixture = "/tests/qa/admin-calendar.html";

test("the active month keeps its own spinner and retry while nearby months load", async ({ page }) => {
  let failFebruary!: () => void;
  const gate = new Promise<void>((resolve) => { failFebruary = resolve; });
  let februaryAttempts = 0;
  await page.route("**/api/calendar**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const year = Number(params.get("year"));
    const month = Number(params.get("month"));
    if (month === 2 && ++februaryAttempts === 1) {
      await gate;
      return route.fulfill({ status: 503 });
    }
    const key = `${year}-${String(month).padStart(2, "0")}`;
    return route.fulfill({ json: {
      year, month, key, from: key + "-01", to: key + "-" + new Date(Date.UTC(year, month, 0)).getUTCDate(),
      days: {}, restaurants: [], foraging: [], generatedAt: "2026-01-12T12:00:00Z",
    } });
  });
  await page.addInitScript(() => {
    const key = "pf-admin-calendar-layers";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(["tasks", "labor", "unknown"]));
  });
  await page.goto(fixture);
  const orders = page.getByRole("button", { name: "Order days", exact: true });
  await expect(orders).toHaveAttribute("aria-pressed", "false");
  await orders.click();
  expect(await page.evaluate(() => localStorage.getItem("pf-admin-calendar-layers"))).toBe('["tasks","orders"]');
  const next = page.getByRole("button", { name: "Next month" });
  const march = page.waitForResponse((res) => res.url().includes("/api/calendar?year=2026&month=3"));
  await next.click();
  await march;
  await expect(page.getByLabel("Loading", { exact: true })).toBeVisible();
  failFebruary();
  await expect(page.getByText("Agenda unavailable.")).toBeVisible();
  await expect(page.getByLabel("Loading", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Nothing on the active layers.")).toBeVisible();
  expect(februaryAttempts).toBe(2);
  await next.click();
  await expect(page).toHaveURL(/year=2026&month=3/);
  await expect(page.getByText("Agenda · March 2026")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
});

test("a failed prefetch never reports the displayed month as broken", async ({ page }) => {
  await page.route("**/api/calendar**", (route) => route.fulfill({ status: 503 }));
  const failed = page.waitForResponse((res) => res.url().includes("/api/calendar") && res.status() === 503);
  await page.goto(fixture);
  await failed;
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page.getByText("Nothing on the active layers.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("copy season respects the saved task default and retains a local change", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pf-planting-tasks-on", "off"));
  await page.goto(fixture + "?screen=copy");
  const expand = page.getByRole("button", { name: /Copy plantings to next year/ });
  const tasks = page.getByRole("checkbox", { name: /Task list/ });
  await expand.click();
  await expect(tasks).not.toBeChecked();
  await tasks.check();
  await expand.click();
  await expand.click();
  await expect(tasks).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem("pf-planting-tasks-on"))).toBe("off");
});

test("species changes use the right cached photo without contacting external services", async ({ page }) => {
  const external: string[] = [];
  await page.route("https://**", (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    const url = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
    localStorage.setItem("forage-img-v3:First", JSON.stringify({ url, ts: Date.now() }));
    localStorage.setItem("forage-img-v3:Second", JSON.stringify({ url: null, ts: Date.now() }));
  });
  await page.goto(fixture + "?screen=photo");
  await expect(page.getByRole("img", { name: "First" })).toBeVisible();
  await page.getByRole("button", { name: "Change species" }).click();
  await expect(page.getByText("No photo")).toBeVisible();
  await expect(page.getByRole("img")).toHaveCount(0);
  expect(external).toEqual([]);
});

test("Monday stays at 4 PM Pacific as later times expire without losing edits or sending", async ({ page }) => {
  const writes: string[] = [];
  await page.route("**/api/**", (route) => {
    writes.push(route.request().url());
    return route.abort();
  });
  // Monday, December 21 at 4:57 PM Pacific.
  await page.clock.install({ time: new Date("2026-12-22T00:57:00Z") });
  await page.goto(fixture + "?screen=weekly");
  const automatic = page.getByText(/Automatic send.*4:00\sPM–4:59\sPM Pacific/);
  await expect(automatic).toBeVisible();
  const note = page.getByPlaceholder(/First tomatoes/);
  await note.fill("Leave this draft intact");
  const later = page.getByRole("button", { name: "Send later" });
  await later.click();
  const five = page.getByRole("button", { name: "5:00 PM" });
  await expect(five).toBeVisible();
  await page.clock.fastForward(4 * 60_000);
  await expect(five).toHaveCount(0);
  await expect(page.getByRole("button", { name: "6:00 PM" })).toBeVisible();
  await page.clock.fastForward(5 * 60 * 60_000);
  await expect(later).toHaveCount(0);
  await expect(automatic).toBeVisible();
  await expect(note).toHaveValue("Leave this draft intact");
  expect(writes).toEqual([]);
});

test("Today shortcut keeps Retry available after a failed jump", async ({page}) => {
  await page.route("**/api/calendar**", route => route.fulfill({ status: 503 }));
  await page.goto(fixture + "?screen=other-month");
  const next = page.getByRole("button", { name: "Next month" });
  await next.click();
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await next.press("t");
  await expect(page).toHaveURL(/date=2026-02-12/);
  await expect(retry).toBeVisible();
  await expect(page.getByLabel("Loading", { exact: true })).toHaveCount(0);
});

test("four kitchen orders share one pending calendar day and keep separate details", async ({page}) => {
  await page.route("**/api/calendar**", route => {
    const params = new URL(route.request().url()).searchParams;
    const year = Number(params.get("year"));
    const month = Number(params.get("month"));
    const key = year + "-" + String(month).padStart(2, "0");
    return route.fulfill({json: {year, month, key, days: {}, restaurants: [], foraging: []}});
  });
  await page.goto(fixture + "?screen=order-days");
  await expect(page.getByText("1 order day (1 pending)", {exact: true})).toBeVisible();
  await expect(page.getByText("4 kitchen orders", {exact: true})).toBeVisible();
  await expect(page.getByRole("button", {name: /^Order days\s*1$/})).toBeVisible();
  const date = page.getByRole("button", {name: /Jan 15, 1 order day/});
  await expect(date).toContainText("1 order day");
  await expect(page.getByText("Press, Under-Study, Press Bar, Events")).toBeVisible();
  await date.click();
  const panel = page.getByRole("region", {name: /Details for/});
  await expect(panel.getByText(/Kitchen orders\s*4/)).toBeVisible();
  for (const kitchen of ["Press", "Under-Study", "Press Bar", "Events"]) {
    await expect(panel.getByText(kitchen, {exact: true})).toBeVisible();
  }
  await expect(panel.getByText(/1 line.*1 short/)).toBeVisible();
  await page.getByRole("button", {name:"Next month"}).click();
  await expect(page.getByText("0 order days", {exact: true})).toBeVisible();
  await expect(page.getByText("4 kitchen orders", {exact: true})).toHaveCount(0);
});

test("a failed order read does not appear as zero and Retry restores counts", async ({page}) => {
  await page.route("**/api/calendar**", route => {
    const params = new URL(route.request().url()).searchParams;
    const year = Number(params.get("year"));
    const month = Number(params.get("month"));
    return route.fulfill({json: {year, month, key: year + "-" + String(month).padStart(2,"0"), days: {}, restaurants: [], foraging: []}});
  });
  await page.goto(fixture + "?screen=orders-failed");
  await expect(page.getByText("Order counts unavailable")).toBeVisible();
  await expect(page.getByText("0 order days", {exact: true})).toHaveCount(0);
  await page.getByRole("button", {name:"Retry"}).click();
  await expect(page.getByText("0 order days", {exact: true})).toBeVisible();
  await expect(page.getByText("Order counts unavailable")).toHaveCount(0);
});
