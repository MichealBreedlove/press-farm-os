import { expect, test } from "@playwright/test";

const fixture = "/tests/qa/planting-drag.html?greenhouse";

for (const [name, viewport] of Object.entries({ phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 900 } })) {
  test(`the greenhouse says what to sow, when and how many on a ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(fixture);
    await page.getByRole("tab", { name: "Greenhouse" }).click();
    const day = page.locator('[data-sowing-day="2027-01-11"]');
    await expect(day).toContainText("5 trays of 50");
    await expect(day.getByText("Sow 71")).toHaveCount(3);
    await expect(day.getByText(/Out Mar 15 ’27 to Q4 R8-10, after 9 weeks/)).toBeVisible();
    await expect(page.getByText(/Over 6 tray spaces/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/greenhouse-${name}.png`, fullPage: true });

    // Room can be corrected in place.
    await page.route("**/api/settings", (route) => route.fulfill({ json: { success: true } }));
    await page.getByRole("button", { name: "Change the room" }).click();
    await page.getByLabel(/Trays that fit/).fill("40");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Every week fits in 40 tray spaces.")).toBeVisible();

    // A start opens its planting, and none of this prints.
    await day.getByRole("button", { name: /Sun Gold/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(day).toBeHidden();
  });
}
