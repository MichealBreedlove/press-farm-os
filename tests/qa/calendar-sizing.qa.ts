import { expect, test } from "@playwright/test";

for (const width of [320,1280]) {
  test("manual calendar matches inclusive picking dates and clears obsolete repeats at "+width, async ({page})=>{
    page.setDefaultTimeout(9000);
    await page.setViewportSize({width,height:840});
    const writes:string[]=[];
    await page.route("**/api/**",route=>{
      if (route.request().method()!=="GET") writes.push(route.request().url());
      return route.abort();
    });
    await page.goto("/tests/qa/planting-drag.html?sizing");
    await page.getByRole("button",{name:"Add a planting",exact:true}).click();
    await page.locator("#pc-crop").fill("Bas");
    await page.getByRole("button",{name:/Basil.*21 days/}).click();
    const days=page.getByLabel("Harvest lasts (days)");
    const first=page.locator("#pc-hs"), last=page.locator("#pc-he");
    await expect(days).toHaveValue("14");
    await first.fill("2027-01-13");
    await expect(last).toHaveValue("2027-01-26");
    await days.fill("1");
    await expect(last).toHaveValue("2027-01-13");
    await last.fill("2027-01-19");
    await expect(days).toHaveValue("7");
    const apply=page.getByRole("button",{name:"Use these numbers",exact:true});
    const weeks=page.locator("#pc-size-weeks");
    await page.locator("#pc-size-week").fill("10");
    await weeks.fill("3");
    await apply.click();
    await expect(days).toHaveValue("14");
    await expect(last).toHaveValue("2027-01-26");
    await expect(page.locator("#pc-count")).toHaveValue("2");
    await expect(page.locator("#pc-every")).toHaveValue("14");
    await expect(page.locator("#pc-qty")).toHaveValue("10");
    await weeks.fill("53");
    await expect(apply).toBeDisabled();
    await expect(page.getByText(/up to 26 sowings/)).toBeVisible();
    await weeks.fill("1");
    await page.locator("#pc-size-week").fill("6");
    await apply.click();
    await expect(page.locator("#pc-qty")).toHaveValue("6");
    await expect(page.getByRole("checkbox",{name:/Repeat this sowing/})).not.toBeChecked();
    await expect(page.getByText(/about 6 a week for 2 weeks/)).toBeVisible();
    await expect(page.locator("#pc-count")).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}
