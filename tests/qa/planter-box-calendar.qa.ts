import { expect, test, type Page } from "@playwright/test";

const fixture = "/tests/qa/planting-drag.html?view=boxes";
const bar = (page: Page, crop: string) => page.getByRole("button", { name: new RegExp(`^${crop} · `) }).first();

async function api(page: Page) {
  const calls: { method: string; id: string; body: Record<string, unknown> }[] = [];
  await page.route("**/api/planter-boxes/plantings**", async (route) => {
    const req = route.request();
    const id = req.url().split("/plantings")[1]!.replace("/", "") || "new";
    const body = JSON.parse(req.postData() || "{}");
    calls.push({ method: req.method(), id, body });
    const base = { id, box_id: "ST14", name: "Gem Marigold", lifecycle: "annual", planted_date: "2027-04-20", harvest_start: "2027-06-10", harvest_end: "2027-10-20", end_date: "2027-10-25", value_amount: 0, seasonal_months: [], status: "planned" };
    return route.fulfill({ json: { planting: { ...base, ...body } } });
  });
  return calls;
}

for (const width of [375, 1280]) {
  test(`every box is a lane at ${width}px, and no tab is cut off`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(fixture);
    for (const name of ["ST1", "ST14", "ST15", "G1", "U1", "U22"]) await expect(page.getByRole("button", { name: `Add a planting in ${name}`, exact: true })).toBeVisible();
    await expect(page.locator("[data-planned]")).toHaveCount(2);
    const tabs = page.getByRole("tab");
    expect(await tabs.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/boxes-${width}.png`, fullPage: true });
    await page.getByRole("tab", { name: "Rows" }).click();
    await expect(page.getByRole("button", { name: /^Add a planting in quadrant 1/ }).first()).toBeVisible();
    await page.getByRole("tab", { name: "Boxes" }).click();
    await expect(bar(page, "Cucumber")).toBeVisible();
  });
}

test("dragging a box planting moves all its dates, and Undo puts them back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await api(page);
  await page.goto(fixture);
  const target = bar(page, "Gem Marigold");
  await target.scrollIntoViewIfNeeded();
  const at = (await target.boundingBox())!;
  const day = (await target.evaluate((el) => el.closest("[data-track]")!.getBoundingClientRect().width)) / 365;
  await page.mouse.move(at.x + 30, at.y + 10);
  await page.mouse.down();
  await page.mouse.move(at.x + 30 + day * 7, at.y + 10, { steps: 5 });
  await page.mouse.up();
  const strip = page.getByRole("region", { name: "Moved planting" });
  await expect(strip).toContainText("7 days later");
  expect(calls[0]).toEqual({ method: "PATCH", id: "gem", body: { planted_date: "2027-04-27", harvest_start: "2027-06-17", harvest_end: "2027-10-27", end_date: "2027-11-01" } });
  await strip.getByRole("button", { name: "Undo" }).click();
  await expect(strip).toContainText("Back where it was");
  expect(calls[1]!.body.planted_date).toBe("2027-04-20");
});

test("tapping an empty box plans something in it", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const calls = await api(page);
  await page.goto(fixture);
  await page.getByRole("button", { name: "Add a planting in ST15", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel(/^Box/)).toHaveValue("ST15");
  await expect(sheet.getByLabel("Status")).toHaveValue("planned");
  await sheet.getByLabel("Plant name").fill("Onions");
  await sheet.getByLabel("Goes into the box").fill("2027-01-15");
  await sheet.getByLabel("Out of the box (required)").fill("2027-01-10");
  await sheet.getByRole("button", { name: "Add planting" }).click();
  await expect(sheet.getByText("It comes out before the day it goes into the box.")).toBeVisible();
  expect(calls).toEqual([]);
  await sheet.getByLabel("Out of the box (required)").fill("2027-06-30");
  await page.screenshot({ path: "/tmp/box-sheet.png" });
  await sheet.getByRole("button", { name: "Add planting" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(calls[0]!.body).toMatchObject({ box_id: "ST15", name: "Onions", status: "planned", planted_date: "2027-01-15", end_date: "2027-06-30" });
  await expect(bar(page, "Onions")).toBeVisible();
});
