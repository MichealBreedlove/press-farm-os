import {expect,test,type Page} from "@playwright/test";

async function start(page:Page,width:number,view:string) {
  const unexpected:string[]=[];
  page.setDefaultTimeout(8000);
  page.on("pageerror",err=>unexpected.push(err.message));
  page.on("request",r=>{if(r.method()!=="GET" || new URL(r.url()).pathname.startsWith("/api/")) unexpected.push(r.url());});
  await page.route("**/api/**",route=>route.abort());
  await page.setViewportSize({width,height:840});
  await page.goto("/tests/qa/phase-9.html?view="+view);
  await expect(page.getByText(/Sample data only/).first()).toBeVisible();
  const check=async()=>{
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
    expect(unexpected).toEqual([]);
  };
  return {check,click:(name:string)=>page.getByRole("button",{name,exact:true}).click()};
}

for(const width of [320,1280]) {
  test("review a viable succession and rebalance a free task at "+width,async({page})=>{
    const {click,check}=await start(page,width,"planning");
    await expect(page.getByText("4 BU per week",{exact:true})).toBeVisible();
    await check();
    await click("Review suggested run");
    await expect(page.getByText(/Estimated schedule · 3 sowings/)).toBeVisible();
    await click("Review calendar and tasks");
    await click("Check dates and tasks");
    await page.getByLabel("Who will do this work?").selectOption("hand");
    await page.getByLabel(/I checked the quantities/).check();
    await click("Simulate approval");
    await expect(page.getByText(/Simulation complete.*Sam/)).toBeVisible();
    await check();
    await click("Back to outlook");
    await click("Crew");
    const region=page.getByRole("region",{name:"Daily crew schedule"});
    await expect(region).toContainText("Prepare propagation mix");
    await expect(region).toContainText("Sam · 2026-12-21");
    await check();
    await click("Review assignment");
    await click("Simulate assignment");
    await expect(page.getByText(/Simulated assignment · Prepare propagation mix → Sam/)).toBeVisible();
    await check();
  });

  test("reconcile shelf stages and seed packet deadlines at "+width,async({page})=>{
    const {click,check}=await start(page,width,"greenhouse");
    const shelf=page.getByRole("region",{name:"Shelf plan"});
    await shelf.getByRole("button",{name:/First shortage · 2027-01-05/}).click();
    await expect(shelf).toContainText("Lit · 1 more space");
    await shelf.getByText(/View shelves · 3 usable/).click();
    await check();
    const order=page.getByRole("region",{name:"Seed purchases"});
    await expect(order).toContainText("Order by 2027-01-06 · 3 packets");
    await click("Edit packet details");
    await page.getByLabel("Seeds per packet").fill("60");
    await page.getByLabel("Delivery lead time (days)").fill("12");
    await click("Try packet details");
    await expect(order).toContainText("Order by 2027-01-01 · 2 packets");
    await check();
    await page.reload();
    await expect(order).toContainText("Order by 2027-01-06 · 3 packets");
    await check();
  });

  test("irrigation checks require local observations and reset between zones at "+width,async({page})=>{
    const {check}=await start(page,width,"water");
    const decision=page.getByRole("region",{name:"Watering decision"});
    const site=page.getByLabel("Select a zone");
    await expect(decision).toContainText("Check moisture at root depth");
    await page.getByLabel("Root-zone moisture").selectOption("dry");
    await page.getByLabel("Water reaching roots today").fill("0");
    await expect(decision).toContainText("24 min · 0.16 in remaining");
    await page.getByLabel("Water reaching roots today").fill("0.08");
    await expect(decision).toContainText("12 min · 0.08 in remaining");
    await check();
    await site.selectOption("1");
    await expect(page.getByLabel("Water reaching roots today")).toHaveValue("");
    await page.getByLabel("Root-zone moisture").selectOption("dry");
    await expect(decision).toContainText("Rain is forecast");
    await site.selectOption("2");
    await expect(decision).toContainText("Check tray moisture");
    await expect(decision).not.toContainText("min ·");
    await check();
  });

  test("weekly management report compares closed weeks at "+width,async({page})=>{
    const {click,check}=await start(page,width,"weekly");
    await expect(page.getByRole("heading",{name:"Weekly management report"})).toBeVisible();
    await expect(page.getByText(/Dec 21 – Dec 27, 2026/).first()).toBeVisible();
    const [download]=await Promise.all([page.waitForEvent("download"),click("Weekly CSV")]);
    expect(download.suggestedFilename()).toBe("sample-weekly-2026-12-21.csv");
    await check();
    await click("Previous week");
    await expect(page.getByText(/Dec 14 – Dec 20, 2026/).first()).toBeVisible();
    await click("Newer week");
    await check();
  });

  test("soil history, crop rotation and trial acreage stay separate at "+width,async({page})=>{
    const {click,check}=await start(page,width,"field");
    await page.getByLabel("Next crop family").selectOption("nightshade");
    await expect(page.getByText(/Family repeat · Sweet peppers/)).toBeVisible();
    await click("Add observation");
    await page.getByLabel("Measured pH").fill("15");
    await expect(page.getByRole("button",{name:"Save observation"})).toBeDisabled();
    await page.getByLabel("Measured pH").fill("6.7");
    await page.getByLabel("Field notes").fill("Test depth");
    await click("Save observation");
    await expect(page.getByText(/Practice observation added to Q1 · Row 1/)).toBeVisible();
    await expect(page.getByText(/Previous 6.4/)).toBeVisible();
    await check();
    await page.getByLabel("Ground row").selectOption("3-corn-1");
    await expect(page.getByText("Test depth")).toHaveCount(0);
    const map=page.getByRole("region",{name:"Trial block map"});
    await map.getByRole("combobox",{name:"Trial block",exact:true}).selectOption("1");
    await map.getByLabel("Trial crop or note").fill("Basil");
    expect(decodeURIComponent(await map.getByRole("link",{name:"Download block plan"}).getAttribute("href")??"")).toContain("Basil");
    await check();
    await page.getByLabel("Parcel width (ft)").fill("1");
    await expect(page.getByText(/No complete row fits/)).toBeVisible();
    await check();
  });
}
