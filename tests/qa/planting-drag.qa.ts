import { expect, test, type Locator, type Page } from "@playwright/test";

const fixture = "/tests/qa/planting-drag.html";
type Patch = { id: string; body: Record<string, string> };

/** Answers the calendar's saves the way the API does; `fail` makes the next ones refuse. */
async function api(page: Page) {
  const state = { patches: [] as Patch[], fail: false };
  await page.route("**/api/plantings/*", async (route) => {
    const id = route.request().url().split("/").pop()!;
    const body = route.request().postDataJSON() as Record<string, string>;
    state.patches.push({ id, body });
    if (state.fail) return route.fulfill({ status: 500, json: { error: "Database unavailable." } });
    const base = { crop_name: id === "turnip" ? "Turnip" : "Radish", variety: null, status: id === "turnip" ? "planted" : "planned",
      location_place: "farm", location_quadrant: 1, location_rows: id === "turnip" ? "4" : "1-2" };
    return route.fulfill({ json: { data: { id, ...base, ...body }, tasks: [] } });
  });
  return state;
}

const bar = (page: Page, crop: string) => page.getByRole("button", { name: new RegExp(`^${crop} · .*–`) }).first();
const strip = (page: Page) => page.getByRole("region", { name: "Moved planting" });

async function grip(target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const track = await target.evaluate((el) => el.closest("[data-track]")!.getBoundingClientRect().width);
  return { x: box.x + Math.min(30, box.width / 2), y: box.y + 10, day: track / 365 };
}

test.describe("with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("dragging moves every date together, in every row, and Undo puts them back", async ({ page }) => {
    const state = await api(page);
    await page.goto(fixture);
    const g = await grip(bar(page, "Radish"));
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x + g.day * 14, g.y + 3, { steps: 6 });
    await expect(page.getByText("Sow Wed, Feb 24, 2027")).toBeVisible();
    await expect(page.getByText("14 days later")).toBeVisible();
    // The planting is in rows 1 and 2: both bars travel.
    await expect(page.getByText("2/24", { exact: true })).toHaveCount(2);
    await page.mouse.up();
    await expect(strip(page)).toContainText("14 days later");
    expect(state.patches).toEqual([{ id: "radish", body: { sow_date: "2027-02-24", harvest_start: "2027-03-24", harvest_end: "2027-04-24", termination_date: "2027-04-26" } }]);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await strip(page).getByRole("button", { name: "+ 1 day" }).click();
    await expect(strip(page)).toContainText("15 days later");
    await strip(page).getByRole("button", { name: "Undo" }).click();
    await expect(strip(page)).toContainText("Back where it was");
    expect(state.patches.at(-1)!.body).toEqual({ sow_date: "2027-02-10", harvest_start: "2027-03-10", harvest_end: "2027-04-10", termination_date: "2027-04-12" });
  });

  test("a click still opens the planting; Escape drops a drag", async ({ page }) => {
    const state = await api(page);
    await page.goto(fixture);
    const g = await grip(bar(page, "Radish"));
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x + 60, g.y, { steps: 4 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(state.patches).toEqual([]);
    await page.mouse.click(g.x, g.y);
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("a sown planting stops at today, and a pulled one does not move", async ({ page }) => {
    const state = await api(page);
    await page.goto(fixture);
    const t = await grip(bar(page, "Turnip"));
    await page.mouse.move(t.x, t.y);
    await page.mouse.down();
    await page.mouse.move(t.x + t.day * 40, t.y, { steps: 6 });
    await expect(page.getByText("Already done, so today is the latest")).toBeVisible();
    await page.mouse.up();
    await expect(strip(page)).toContainText("Sown Sat, Dec 26, 2026");
    expect(state.patches[0]!.body.sow_date).toBe("2026-12-26");
    await expect(strip(page).getByRole("button", { name: "+ 1 day" })).toBeDisabled();

    const l = await grip(bar(page, "Lettuce"));
    await page.mouse.move(l.x, l.y);
    await page.mouse.down();
    await page.mouse.move(l.x + 60, l.y, { steps: 4 });
    await page.mouse.up();
    expect(state.patches).toHaveLength(1);
  });

  test("a failed save puts the bar back and says so", async ({ page }) => {
    const state = await api(page);
    state.fail = true;
    await page.goto(fixture);
    const before = (await bar(page, "Radish").boundingBox())!.x;
    const g = await grip(bar(page, "Radish"));
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x + 60, g.y, { steps: 4 });
    await page.mouse.up();
    await expect(strip(page).getByRole("alert")).toContainText("Not moved. Database unavailable.");
    expect((await bar(page, "Radish").boundingBox())!.x).toBeCloseTo(before, 0);
  });
});

test.describe("with a finger", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const scrollLeft = (page: Page) => bar(page, "Radish").evaluate((el) => el.closest(".overflow-x-auto")!.scrollLeft);

  async function finger(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    return {
      down: (x: number, y: number) => send("touchStart", x, y),
      slide: async (x0: number, x1: number, y: number) => {
        for (let i = 1; i <= 10; i++) await send("touchMove", x0 + ((x1 - x0) * i) / 10, y);
      },
      up: () => send("touchEnd"),
    };
  }

  test("hold then slide moves the bar without scrolling the page", async ({ page }) => {
    const state = await api(page);
    await page.goto(fixture);
    const g = await grip(bar(page, "Radish"));
    const at = await scrollLeft(page);
    const f = await finger(page);
    await f.down(g.x, g.y);
    await expect(page.getByText("same day")).toBeVisible();
    await f.slide(g.x, g.x - g.day * 10, g.y);
    await expect(page.getByText("10 days earlier")).toBeVisible();
    await page.screenshot({ path: "test-results/planting-drag-phone.png" });
    expect(await scrollLeft(page)).toBe(at);
    await f.up();
    await expect(strip(page)).toContainText("10 days earlier");
    await page.screenshot({ path: "test-results/planting-drag-phone-after.png" });
    expect(state.patches[0]!.body.sow_date).toBe("2027-01-31");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a quick swipe scrolls the months and moves nothing; a tap opens the planting", async ({ page }) => {
    const state = await api(page);
    await page.goto(fixture);
    const g = await grip(bar(page, "Radish"));
    const at = await scrollLeft(page);
    const f = await finger(page);
    await f.down(g.x, g.y);
    await f.slide(g.x, g.x - 90, g.y);
    await f.up();
    await expect.poll(() => scrollLeft(page)).toBeGreaterThan(at + 30);
    expect(state.patches).toEqual([]);
    const again = await grip(bar(page, "Radish"));
    await page.touchscreen.tap(again.x, again.y);
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("holding at the edge scrolls on to later months", async ({ page }) => {
    const state = await api(page);
    await page.goto(fixture);
    const g = await grip(bar(page, "Radish"));
    const at = await scrollLeft(page);
    const f = await finger(page);
    await f.down(g.x, g.y);
    await expect(page.getByText("same day")).toBeVisible();
    await f.slide(g.x, 370, g.y);
    await expect.poll(() => scrollLeft(page)).toBeGreaterThan(at + 60);
    await f.up();
    await expect(strip(page)).toBeVisible();
    expect(state.patches[0]!.body.sow_date! > "2027-05-01").toBe(true);
  });
});
