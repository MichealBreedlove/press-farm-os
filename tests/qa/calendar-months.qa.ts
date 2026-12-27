import { expect, test } from "@playwright/test";

const fixture = "/tests/qa/planting-drag.html";

for (const [name, viewport] of Object.entries({ phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 900 } })) {
  test(`6, 12 and 18 months can be shown on a ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(fixture);
    const months = page.getByRole("group", { name: "Months shown" });
    const button = (n: number) => months.getByRole("button", { name: `${n} mo`, exact: true });
    await expect(button(12)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Nov 2026 – Oct 2027")).toBeVisible();

    for (const [n, label] of [[6, "Nov 2026 – Apr 2027"], [18, "Nov 2026 – Apr 2028"]] as const) {
      await button(n).click();
      await expect(button(n)).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText(label)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/months-${n}-${name}.png` });
    }

    await page.getByRole("button", { name: "Later" }).click();
    await expect(page.getByText("May 2027 – Oct 2028")).toBeVisible();

    // The choice is still there next time.
    await page.reload();
    await expect(button(18)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Nov 2026 – Apr 2028")).toBeVisible();
  });
}
