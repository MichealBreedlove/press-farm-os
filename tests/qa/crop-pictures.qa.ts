import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 375, height: 900 } });
const saves = (page: import("@playwright/test").Page) => page.evaluate(() => (window as any).saves);

test("ticked pictures print, unticked ones do not, and every tick is saved", async ({ page }) => {
  await page.goto("/tests/qa/crop-pictures.html");
  await expect(page.getByRole("button", { name: "Print 14" })).toBeVisible();
  const paper = page.locator(".crop-paper");
  await expect(paper.getByText("Crop 3", { exact: true })).toHaveCount(1);

  const three = page.getByRole("checkbox", { name: /Crop 3 / });
  await expect(three).toBeChecked();
  await page.locator("li").getByText("Crop 3", { exact: true }).click();
  await expect(three).not.toBeChecked();
  await expect(paper.getByText("Crop 3", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Yes, I harvest Crop 8" }).click();
  await expect(paper.getByText("Crop 8", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const last = (await saves(page)).at(-1).picks;
  expect(last.on).toContain("c8");
  expect(last.on).not.toContain("c3");

  await page.getByRole("button", { name: "Print 14" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).prints)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("No takes a crop off the page and Put back returns it", async ({ page }) => {
  await page.goto("/tests/qa/crop-pictures.html");
  await page.getByRole("button", { name: "No, I don't harvest Crop 8" }).click();
  await expect(page.getByRole("checkbox", { name: /Crop 8 / })).toHaveCount(0);
  await page.getByText("Not harvested (1)").click();
  await page.getByRole("button", { name: "Put back" }).click();
  await expect(page.getByRole("checkbox", { name: /Crop 8 / })).toBeChecked();
});

test("each sheet prints on one page", async ({ page }) => {
  // CROPS=/path/to/list.json draws the real list instead of the made-up one.
  if (process.env.CROPS) await page.addInitScript(`window.crops = ${readFileSync(process.env.CROPS, "utf8")}`);
  await page.goto("/tests/qa/crop-pictures.html", { waitUntil: "networkidle" });
  for (const size of ["small", "large"]) {
    await page.getByLabel("Picture size on paper").selectOption(size);
    const sheets = await page.locator(".crop-page").count();
    const pdf = await page.pdf({ preferCSSPageSize: true, path: process.env.SHOT ? `${process.env.SHOT}/${size}.pdf` : undefined });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)).toHaveLength(sheets);
  }
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/phone.png`, fullPage: false });
});
