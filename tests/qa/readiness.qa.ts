import { expect, test } from "@playwright/test";

test("harvest check separates daily timing, weekly trials and forecasts on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 850 });
  const writes: string[] = [];
  page.on("request", r => { if (r.method() !== "GET") writes.push(r.method()); });
  await page.goto("/tests/qa/?planning");
  const row = page.getByRole("article").filter({ hasText: "Small To Go" });
  await expect(row).toContainText("Possible gap by Dec 23 · 8 SM");
  await expect(row).toContainText("11 SM ordered through that date");
  await expect(row).toContainText("Frost watch at Farm");
  await row.getByText(/Why this plan/).click();
  await expect(row.getByText(/Regular orders across kitchens/)).toContainText("32 SM over 4 of the past 8 weeks");
  await expect(row.getByText(/Open-Meteo/)).toBeVisible();
  await expect(row).not.toContainText("additional 3 SM");
  await page.getByLabel("Plan using").selectOption("estimate");
  await expect(row).toContainText("additional 3 SM");
  await expect(row).toContainText("11 SM ordered through that date");
  await expect(page.getByRole("article").filter({ hasText: "Large To Go" })).toContainText("Check the field or trays first");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await row.getByText("Try a harvest amount").click();
  await row.getByLabel(/Available Small To Go/).fill("12");
  await expect(row).not.toContainText("Possible gap");
  await row.getByRole("button", { name: "Reset amount" }).click();
  await expect(row).toContainText("Possible gap by Dec 23 · 8 SM");
  expect(writes).toEqual([]);
});
