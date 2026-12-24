import { expect, test } from "@playwright/test";

for (const width of [320,390,1200]) {
  test("produce inventory practice at " + width, async ({page}) => {
    page.setDefaultTimeout(8000);
    await page.setViewportSize({width,height:850});
    const writes:string[]=[];
    page.on("request",r => {if (r.method()!=="GET") writes.push(r.method());});
    const tap=(name:string) => page.getByRole("button",{name,exact:true}).click();
    const fits=async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto("/tests/qa/produce.html");
    await page.getByRole("button",{name:/Long red radish/}).click();
    await expect(page.getByRole("alert")).toContainText("No stock unit");
    await tap("Back to crops");
    await page.getByRole("searchbox").fill("basil");
    await page.getByRole("button",{name:/Lemon basil/}).click();
    await expect(page.getByText("14 LBS",{exact:true})).toBeVisible();
    await expect(page.getByText("8 LBS",{exact:true})).toBeVisible();
    const units=page.getByRole("combobox",{name:/Stock unit/});
    await units.selectOption("lbs");
    const qty=page.getByLabel(/Quantity/);
    await expect(page.getByText("Not counted",{exact:true})).toBeVisible();
    await expect(page.getByRole("button",{name:"Practice · Count"})).toBeDisabled();
    await qty.fill("3");
    await tap("Practice · Count");
    await qty.fill("1.25");
    await tap("Practice · Add harvest");
    await tap("Use");
    await qty.fill("5");
    await expect(page.getByRole("alert")).toContainText("More than on hand");
    await expect(page.getByRole("button",{name:"Practice · Use"})).toBeDisabled();
    await qty.fill("2");
    await tap("Practice · Use");
    await tap("Waste");
    await qty.fill("0.25");
    await expect(page.getByRole("button",{name:"Practice · Waste"})).toBeDisabled();
    await page.getByLabel("Reason (required)").fill("Damaged");
    await tap("Practice · Waste");
    await expect(page.getByText("Damaged",{exact:true})).toBeVisible();
    await expect(page.locator("form p[aria-live]")).toHaveText("2 LBS");
    await fits();
    await units.selectOption("bu");
    await expect(page.getByText("Not counted",{exact:true})).toBeVisible();
    await qty.fill("0");
    await tap("Practice · Count");
    await expect(page.locator("form p[aria-live]")).toHaveText("0 BU");
    await units.selectOption("lbs");
    await expect(page.locator("form p[aria-live]")).toHaveText("2 LBS");
    await tap("Back to crops");
    await tap("Counted (1)");
    await fits();
    await page.reload();
    await expect(page.getByRole("button",{name:"Counted (0)"})).toBeVisible();
    expect(writes).toEqual([]);
  });
}

test("retry after lost response sends the identical produce movement once more",async ({page}) => {
  const bodies:string[]=[];
  await page.route("**/api/produce",async route => {
    bodies.push(route.request().postData()!);
    if (bodies.length===1) await route.abort();
    else await route.fulfill({status:409,json:{error:"Changed"}});
  });
  await page.goto("/tests/qa/produce.html?retry");
  await page.getByRole("button",{name:/Lemon basil/}).click();
  await page.getByRole("combobox").selectOption("lbs");
  await page.getByLabel(/Quantity/).fill("3");
  await page.getByRole("button",{name:"Confirm · Count"}).click();
  await expect(page.getByRole("alert")).toContainText("Save not confirmed");
  await expect(page.getByLabel(/Quantity/)).toBeDisabled();
  await expect(page.getByRole("combobox")).toBeDisabled();
  await page.getByRole("button",{name:"Retry same entry"}).click();
  await expect(page.getByRole("alert")).toContainText("Stock or catalog changed");
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toBe(bodies[1]);
});
