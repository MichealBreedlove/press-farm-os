import { expect, test } from "@playwright/test";

const fixture = "/tests/qa/planting-drag.html?greenhouse";

for (const [name, viewport] of Object.entries({ phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 900 } })) {
  test(`the greenhouse says what to sow, when and how many on a ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(fixture);
    // The Rows view lists the same starts under Greenhouse.
    const group = page.getByRole("region", { name: "Greenhouse", exact: true });
    await expect(group.getByRole("button", { name: /Sun Gold.*, sow Jan 11, pots Feb 8, plant out Mar 15/ })).toBeAttached();
    await page.getByRole("tab", { name: "Greenhouse" }).click();
    await expect(page).toHaveURL(/view=greenhouse/);
    const section = page.getByRole("navigation", { name: "Growing sections" });
    await expect(section.getByRole("link", { name: "Greenhouse" })).toHaveAttribute("aria-current", "page");
    const day = page.locator('[data-sowing-day="2027-01-11"]');
    await expect(day).toContainText("5 trays of 50");
    await expect(day.getByText("Sow 71")).toHaveCount(3);
    await expect(day.getByText(/Out Mar 15 ’27 to Q4 R8-10, after 9 weeks/)).toBeVisible();
    const room = page.getByRole("region", { name: "Room in the greenhouse" });
    await expect(room).toContainText("3 racks for starts, 24 trays: 12 under lights and 12 on the bottom shelves for sprouting.");
    await expect(room.getByText(/Starts alone: too full in 5 weeks: Feb 8 ’27 \(3 over\)/)).toBeVisible();
    await expect(room.getByText(/With the 3 microgreen trays growing now: too full in 5 weeks: Feb 8 ’27 \(no room for microgreens\)/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/greenhouse-${name}.png`, fullPage: true });

    // The racks can be corrected in place.
    await page.route("**/api/settings", (route) => route.fulfill({ json: { success: true } }));
    await room.getByRole("button", { name: "Change the racks" }).click();
    await room.getByLabel("Rack 3").fill("6");
    await room.getByRole("button", { name: "Save" }).click();
    await expect(room.getByText("Starts alone: every week fits.")).toBeVisible();
    await expect(room.getByText(/With the 3 microgreen trays growing now: too full in 5 weeks: Feb 8 ’27 \(grow 2 fewer\)/)).toBeVisible();

    // A start opens its planting, and none of this prints.
    await day.getByRole("button", { name: /Sun Gold/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(day).toBeHidden();
  });
}

test("the Growing section's Greenhouse tab opens on the starts, and leaving it is remembered", async ({ page }) => {
  await page.goto(`${fixture}&view=greenhouse`);
  await expect(page.getByRole("heading", { name: "Greenhouse", level: 1 })).toBeVisible();
  await expect(page.locator('[data-sowing-day="2027-01-11"]')).toBeVisible();
  await page.getByRole("tab", { name: "Crops" }).click();
  await expect(page).not.toHaveURL(/view=/);
  await expect(page.getByRole("heading", { name: "Planting Calendar", level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Crops" })).toHaveAttribute("aria-selected", "true");
});
