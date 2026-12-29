import { expect, test } from "@playwright/test";

for (const width of [320,1280]) {
  test("review yield and reconcile cooler stock without changing live records at "+width, async ({page})=>{
    const unexpected:string[]=[];
    page.on("pageerror",e=>unexpected.push(e.message));
    page.on("request",r=>{
      if (r.method()!=="GET" || new URL(r.url()).pathname.startsWith("/api/")) unexpected.push(r.url());
    });
    await page.route("**/api/**",route=>route.abort());
    await page.setViewportSize({width,height:780});
    await page.goto("/tests/qa/phase-8.html?view=counts");
    const evidence=page.getByRole("region",{name:"Yield evidence"});
    const stock=page.getByRole("region",{name:"Storage reconciliation"});
    const open=stock.getByRole("button",{name:"Check stock · Golden Frills Mustard · LG",exact:true});
    const amount=stock.getByLabel("Quantity (LG)",{exact:true});
    const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await expect(evidence).toContainText("0.5 LG per ft");
    await expect(evidence).toContainText("4 measured · 1 unconfirmed");
    await expect(stock).toContainText("4 LG on hand");
    await fits();
    await open.click();
    await stock.getByRole("button",{name:"Use",exact:true}).click();
    await amount.fill("12");
    await expect(stock.getByRole("alert")).toContainText("More than on hand");
    await stock.getByRole("button",{name:"Recount",exact:true}).click();
    await amount.fill("3");
    const submit=stock.getByRole("button",{name:"Practice · Recount",exact:true});
    await expect(submit).toBeDisabled();
    await stock.getByLabel("Reason (required)",{exact:true}).fill("Physical count in cooler");
    await fits();
    await submit.click();
    await expect(stock).toContainText("Practice count saved");
    await expect(stock).toContainText("3 LG on hand");
    await expect(stock).toContainText("Recent movements agree");
    await expect(evidence).toContainText("4 measured · 1 unconfirmed");
    await open.click();
    await stock.getByRole("button",{name:"Use",exact:true}).click();
    await amount.fill("1");
    await stock.getByRole("button",{name:"Practice · Use",exact:true}).click();
    await expect(stock).toContainText("2 LG on hand");
    await fits();
    await page.reload();
    await expect(stock).toContainText("4 LG on hand");
    expect(unexpected).toEqual([]);
  });
}
