import { expect, test } from "@playwright/test";

for (const width of [320,1280]) {
  test("reorder suggestions, counts and seed needs stay independent at " + width,async ({page})=>{
    page.setDefaultTimeout(10000);
    await page.setViewportSize({width,height:840});
    const unexpected: string[] = [];
    page.on("request",r=>{
      if (r.method()!=="GET" || new URL(r.url()).pathname.startsWith("/api/")) unexpected.push(r.url());
    });
    page.on("pageerror",err=>unexpected.push(err.message));
    const click = (name:string)=>page.getByRole("button",{name,exact:true}).click();
    const fits = async ()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await page.goto("/tests/qa/phase-8.html?view=supplies");
    await expect(page.getByRole("button",{name:"Adjust Potting mix"})).toBeVisible();
    await fits();
    await click("Order list");
    await expect(page.getByText("Order 6 bags",{exact:true})).toBeVisible();
    await expect(page.getByText("Order 120 seeds",{exact:true})).toBeVisible();
    await fits();
    await click("Stock counts");
    await click("Adjust Potting mix");
    await page.getByLabel("Amount in bags").fill("6");
    await click("Apply change");
    await expect(page.getByText(/Preview only · Potting mix · 8 bags/)).toBeVisible();
    await click("Order list");
    await expect(page.getByText("Order 6 bags",{exact:true})).toHaveCount(0);
    await expect(page.getByText("Order 120 seeds",{exact:true})).toBeVisible();
    await click("Stock counts");
    await click("Add supply");
    await page.getByLabel("Supply name").fill("Tray liners");
    await page.getByLabel("Unit",{exact:true}).fill("packs");
    await page.getByLabel("Opening count").fill("1");
    await page.getByLabel("Reorder at or below").fill("2");
    await page.getByLabel(/Restock to/).fill("2");
    await click("Add to inventory");
    await expect(page.getByText(/above the reorder point/)).toBeVisible();
    await fits();
    await page.getByLabel(/Restock to/).fill("4");
    await click("Add to inventory");
    await click("Order list");
    await expect(page.getByText("Order 3 packs",{exact:true})).toBeVisible();
    await page.reload();
    await click("Order list");
    await expect(page.getByText("Order 3 packs",{exact:true})).toHaveCount(0);
    await expect(page.getByText("Order 6 bags",{exact:true})).toBeVisible();
    expect(unexpected).toEqual([]);
  });
}
