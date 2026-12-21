import { expect, test } from "@playwright/test";

for (const width of [320, 390, 1200]) {
  test("planned harvest stays shared and read-only at " + width, async ({ page }) => {
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width, height: 850 });
    const writes: string[] = [];
    page.on("request", r => { if (r.method() !== "GET") writes.push(r.method()); });
    await page.goto("/tests/qa/?planning");
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByText("1 order day · all kitchens")).toBeVisible();
    const row = page.getByRole("article").filter({ hasText: "2 short" });
    await expect(row).toContainText("PRESS Bar");
    await expect(row).toContainText("Understudy");
    await expect(row).toContainText("Events");
    await expect(row).toContainText("Color purple");
    await page.getByRole("combobox", { name: "Kitchen", exact: true }).selectOption("understudy");
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(row).toContainText("2 short");
    await row.getByText("Try a harvest amount").click();
    await page.getByLabel(/Available Small To Go/).fill("3");
    await expect(page.getByRole("article")).toContainText("8 short");
    await page.getByRole("button", { name: "Reset amount" }).click();
    await expect(row).toContainText("2 short");
    await fits();
    await row.getByRole("button", { name: "Plan a sowing" }).click();
    await expect(page.getByText(/Too late to sow/)).toBeVisible();
    await page.getByLabel("Repeat this target for").selectOption("4");
    await expect(page.getByText(/2 sowings/)).toBeVisible();
    await fits();
    await page.getByRole("button", { name: "Harvest", exact: true }).click();
    await expect(page.getByText(/Estimated remaining/)).toBeVisible();
    await fits();
    await page.getByRole("button", { name: "Value", exact: true }).click();
    await page.getByText("Estimate after costs", { exact: false }).click();
    await page.getByLabel(/Total direct costs/).fill("12.50");
    await expect(page.getByRole("status")).toContainText("$67.50");
    await fits();
    await page.getByRole("button", { name: "Demand", exact: true }).click();
    await page.getByLabel("Plan using").selectOption("estimate");
    await expect(page.getByText(/historical error/)).toBeVisible();
    await expect(page.getByRole("article")).toContainText("5 short");
    await page.getByLabel("Find a crop").fill("lettuce");
    await expect(page.getByText(/No matches/)).toBeVisible();
    expect(writes).toEqual([]);
  });
}
