import { expect, test } from "@playwright/test";

const fixture = "/tests/qa/planting-drag.html";

for (const [name, viewport] of Object.entries({ phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 900 } })) {
  test(`the color key sits above the bars on a ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(fixture);
    const key = page.getByRole("region", { name: "Color key" });
    for (const label of ["In trays", "Growing", "Harvest", "Still in the row", "Pale, dashed outline"]) await expect(key.getByText(label, { exact: true })).toBeVisible();
    const firstBar = page.getByRole("button", { name: /^Radish · / }).first();
    expect((await key.boundingBox())!.y).toBeLessThan((await firstBar.boundingBox())!.y);

    // Radish is planned and sits in rows 1 and 2; the sown turnip and pulled lettuce stay solid.
    await expect(page.locator("[data-planned]")).toHaveCount(2);

    await expect(key.getByText("Amber outline")).toBeHidden();
    await key.getByText("Lines and outlines").click();
    await expect(key.getByText("Amber outline")).toBeVisible();
    await expect(key.getByText("Dashed red block")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (process.env.SHOTS) await key.locator("..").screenshot({ path: `${process.env.SHOTS}/${name}.png` });

    await page.getByRole("tab", { name: "Crops" }).click();
    await expect(key.getByText("Dashed red block")).toBeVisible();
    await expect(key.getByText("Amber outline")).toHaveCount(0);
  });
}
