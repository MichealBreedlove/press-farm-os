import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 375, height: 900 } });
const saves = (page: import("@playwright/test").Page) => page.evaluate(() => (window as any).saves);

test("answers are kept, can be taken back, and print ticked", async ({ page }) => {
  await page.goto("/tests/qa/crop-decisions.html");
  const winter = page.getByRole("region", { name: "Winter" });
  await expect(winter.getByRole("button", { name: "No, we don't want Crop 1" })).toHaveAttribute("aria-pressed", "true");
  const ticks = page.locator(".meeting-sheets path");
  await expect(ticks).toHaveCount(1);
  await winter.getByRole("button", { name: "Yes, we want Crop 0" }).click();
  await winter.getByRole("button", { name: "No, we don't want Crop 1" }).click();
  await expect(ticks).toHaveCount(1);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect((await saves(page)).at(-1)).toEqual({ year: 2027, answers: { "winter:crop 0": "yes" } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a failed save says so and can be tried again", async ({ page }) => {
  await page.goto("/tests/qa/crop-decisions.html");
  await page.evaluate(() => { (window as any).fail = true; });
  await page.getByRole("button", { name: "Yes, we want Crop 0" }).first().click();
  await expect(page.getByRole("button", { name: "Not saved. Try again" })).toBeVisible();
  await page.evaluate(() => { (window as any).fail = false; });
  await page.getByRole("button", { name: "Not saved. Try again" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
});

test("each sheet prints on one page", async ({ page }) => {
  // DECISIONS=/path/to.json ({ groups, notes }) draws the real crops instead of the made-up ones.
  if (process.env.DECISIONS) await page.addInitScript(`Object.assign(window, ${readFileSync(process.env.DECISIONS, "utf8")})`);
  await page.goto("/tests/qa/crop-decisions.html", { waitUntil: "networkidle" });
  const sheets = await page.locator(".meeting-sheet").count();
  const pdf = await page.pdf({ preferCSSPageSize: true, path: process.env.SHOT ? `${process.env.SHOT}/decisions.pdf` : undefined });
  expect(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)).toHaveLength(sheets);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/phone.png` });
});
