import { test, expect } from "@playwright/test";

for (const width of [320,390,1200]) {
  test("crew, stock, growing areas and crop costs in practice at " + width, async ({page}) => {
    page.setDefaultTimeout(8000);
    await page.setViewportSize({width,height:850});
    const writes: string[] = [];
    page.on("request", r => { if (r.method() !== "GET") writes.push(r.method()); });
    const tab = (name: string) => page.getByRole("button",{name,exact:true}).click();
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto("/tests/qa/?operations");
    await expect(page.getByText(/Frost watch/)).toBeVisible();
    await expect(page.getByText(/Rain expected/)).toBeVisible();
    await fits();
    const site = page.getByRole("combobox",{name:"Location",exact:true});
    await site.selectOption("greenhouse");
    await expect(page.getByText(/Check the greenhouse thermometer/)).toBeVisible();
    await page.getByRole("button",{name:/Low stock/}).click();
    await tab("Adjust Potting mix");
    await page.getByLabel("Amount in bags").fill("3");
    await tab("Apply change");
    await expect(page.getByText(/Preview only · Potting mix · 7 bags/)).toBeVisible();
    await fits();
    await tab("Places");
    await expect(page.getByText("Shelf A · blackout")).toBeVisible();
    await expect(page.getByText("Carrots")).toHaveCount(0);
    await site.selectOption("understudy");
    await expect(page.getByText("Greek basil")).toBeVisible();
    await site.selectOption("press");
    await expect(page.getByText("Greek basil")).toHaveCount(0);
    await site.selectOption("farm");
    await expect(page.getByText("Carrots")).toBeVisible();
    await page.getByRole("searchbox").fill("basil");
    await expect(page.getByText(/No growing records match/)).toBeVisible();
    await fits();
    await tab("Crew");
    await page.getByRole("button",{name:/Review assignment/}).first().click();
    await page.getByRole("combobox",{name:"Assign to"}).selectOption({label:"Alex"});
    await tab("Try assignment");
    await expect(page.getByText(/Practice only\. Alex/)).toBeVisible();
    await fits();
    await tab("Costs");
    await expect(site).toHaveCount(0);
    await page.getByLabel("Labor cost ($)").fill("20");
    await page.getByLabel("Other direct costs ($)").fill("10");
    await page.getByLabel("Growing area (sq ft)").fill("30");
    await tab("Apply trial");
    await expect(page.getByText("$90.00 (75%)",{exact:true})).toBeVisible();
    await expect(page.getByText("$4.00",{exact:true})).toBeVisible();
    await fits();
    await tab("Overview");
    await site.selectOption("greenhouse");
    await expect(page.getByRole("button",{name:/Low stock/})).toContainText("0");
    expect(writes).toEqual([]);
  });
}
test("missing records never look like zero problems",async ({page}) => {
  page.setDefaultTimeout(8000);
  await page.goto("/tests/qa/?operations&offline");
  await expect(page.getByText("Crew data unavailable")).toHaveCount(2);
  await expect(page.getByText(/Weather unavailable/)).toBeVisible();
  for (const name of ["Crew","Stock","Places","Costs"]) {
    await page.getByRole("button",{name,exact:true}).click();
    await expect(page.getByRole("alert")).toContainText("could not load");
  }
});
