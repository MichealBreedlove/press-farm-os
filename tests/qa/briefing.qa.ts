import { expect, test } from "@playwright/test";

for (const width of [320, 1200]) {
  test("daily briefing search, priority and work links at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const writes: string[] = [];
    page.on("request", request => { if (request.method() !== "GET") writes.push(request.method()); });
    await page.goto("/tests/qa/briefing.html");
    await expect(page.getByText("2 order days · 3 kitchen orders")).toBeVisible();
    await expect(page.getByText("6 actions")).toBeVisible();
    const items = page.getByRole("listitem");
    await expect(items).toHaveCount(8);
    await expect(items.first()).toContainText("Awaiting sign-off");
    await expect(items.first()).toContainText("Overdue");
    await page.getByRole("button", { name: "Needs attention" }).click();
    await expect(items).toHaveCount(6);
    await page.getByRole("button", { name: "Harvest", exact: true }).click();
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText("Rainbow chard");
    await page.getByRole("searchbox").fill(" BASIL ");
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText("gap of 6 BU");
    await page.getByRole("button", { name: /Review demand/ }).click();
    await expect(items.first()).toContainText("Sample records stay here");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Crew", exact: true }).click();
    await expect(page.getByText(/No matching actions/)).toBeVisible();
    await page.getByRole("searchbox").fill("alex");
    await expect(items.first()).toContainText("Check drip lines");
    await page.getByRole("searchbox").clear();
    await page.getByRole("button", { name: "Planting", exact: true }).click();
    await page.getByRole("button", { name: /Open tasks/ }).click();
    await expect(items.first()).toContainText("the task list");
    expect(writes).toEqual([]);
  });
}

test("incomplete checks never report a clear shift and remaining actions stay available", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/tests/qa/briefing.html?partial");
  await expect(page.getByRole("alert")).toContainText("Some checks are incomplete");
  await expect(page.getByText("Counts unavailable")).toBeVisible();
  await expect(page.getByRole("link", { name: /Crop margins/ })).toHaveAttribute("href", "/admin/reports?section=operations#value");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Deliveries", exact: true }).click();
  await expect(page.getByText("No matches in the available records.")).toBeVisible();
  await page.getByRole("button", { name: "Retry checks" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
