import {expect,test,type Page} from "@playwright/test";

async function start(page:Page,width:number,view:string) {
  const unexpected:string[]=[];
  page.setDefaultTimeout(8000);
  page.on("pageerror",err=>unexpected.push(err.message));
  page.on("request",r=>{if(r.method()!=="GET" || new URL(r.url()).pathname.startsWith("/api/")) unexpected.push(r.url());});
  await page.route("**/api/**",route=>route.abort());
  await page.setViewportSize({width,height:840});
  await page.goto("/tests/qa/phase-10.html?view="+view);
  await expect(page.getByText(/Sample data only/).first()).toBeVisible();
  const check=async()=>{
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
    expect(unexpected).toEqual([]);
  };
  return {check,click:(name:string)=>page.getByRole("button",{name,exact:true}).click()};
}

for(const width of [320,1280]) {
  test("morning priorities combine work without changing it at "+width,async({page})=>{
    const {check}=await start(page,width,"morning");
    const list=page.getByRole("region",{name:"Morning priorities"});
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await expect(list.getByRole("listitem").first()).toContainText("Pick and pack for PRESS and Understudy");
    await expect(list).toContainText("1 possible shortage");
    await list.getByRole("button",{name:/Show all/}).click();
    await expect(list).toContainText("Rain expected");
    await expect(list).toContainText("4 measured rows with no bookings");
    await list.getByRole("button",{name:/Check irrigation/}).click();
    await expect(list).toContainText("No records changed");
    await check();
    await list.getByRole("button",{name:"Show top three"}).click();
    await expect(list.getByRole("listitem")).toHaveCount(3);
  });

  test("forecast evidence and kitchen independence at "+width,async({page})=>{
    const {click,check}=await start(page,width,"forecast");
    await expect(page.getByText("Using measured yield").first()).toBeVisible();
    await page.getByLabel("Trial row feet").first().fill("20");
    await expect(page.getByText(/40 BU estimated/).first()).toBeVisible();
    await check();
    await click("Kitchen demand");
    await expect(page.getByText(/PRESS · 12 BU/).first()).toBeVisible();
    await click("Understudy");
    await expect(page.getByText(/Understudy · 7 BU/).first()).toBeVisible();
    await click("Next week");
    await expect(page.getByText(/Understudy · 5 BU/).first()).toBeVisible();
    await check();
  });

  test("row availability and expansion budget at "+width,async({page})=>{
    const {check}=await start(page,width,"field");
    const region=page.getByRole("region",{name:"Row map",exact:true});
    await region.getByRole("button",{name:/Q1 row 1 · Golden Frills Mustard/}).click();
    await region.getByRole("button",{name:"Go to harvest"}).click();
    await expect(region.getByLabel("Map date")).toHaveValue("2027-01-18");
    await expect(region).toContainText("Harvest window open");
    await check();
    await region.getByRole("button",{name:"Today",exact:true}).click();
    await region.getByRole("button",{name:"+7 days",exact:true}).click();
    await expect(region.getByRole("button",{name:/Q1 row 3 · Basil/})).toBeVisible();
    const budget=page.getByRole("region",{name:"Season budget"});
    await budget.getByRole("button",{name:"Pin trial"}).click();
    await budget.getByLabel("Available workers").fill("4");
    await budget.getByLabel("Gallons/100 ft/week").fill("35");
    await budget.getByLabel("System flow (gal/min)").fill("8");
    await expect(budget).toContainText("Change in seasonal cost");
    const [file]=await Promise.all([page.waitForEvent("download"),budget.getByRole("link",{name:"Download season budget"}).click()]);
    expect(file.suggestedFilename()).toBe("season-budget.csv");
    await check();
  });

  test("crew note, explicit completion and reset at "+width,async({page})=>{
    const {check}=await start(page,width,"crew");
    const section=page.getByRole("region",{name:"Crew practice"});
    const press=(name:string)=>section.getByRole("button",{name,exact:true}).click();
    await press("Anyone 1");
    await section.getByRole("link",{name:/Open task/}).click();
    await press("Field note");
    const note=section.getByRole("textbox",{name:/Observation/});
    await note.fill("Row 6 is dry");
    await press("Keep practice draft");
    await press("Resume draft");
    await expect(note).toHaveValue("Row 6 is dry");
    await check();
    await press("Finished with note");
    await press("Confirm finish");
    await expect(section).toContainText("Practice complete. Nothing was sent.");
    await press("Reset practice");
    await press("Español");
    await expect(section).toContainText("Mi día");
    await check();
  });

  test("performance units, task deadlines and waste at "+width,async({page})=>{
    const {click,check}=await start(page,width,"performance");
    const region=page.getByRole("region",{name:"Farm performance"});
    await expect(region).toContainText("2 BU/ft");
    await expect(region).toContainText("1 estimated or incomplete");
    await region.getByLabel("Harvest unit").selectOption("LB");
    await expect(region).toContainText("0.5 LB/ft");
    await check();
    await click("Labor & tasks");
    await expect(region).toContainText("1 of 2 missed");
    await click("Waste");
    await expect(region).toContainText("Basil · 2 BU");
    await click("28 days");
    await expect(region).toContainText("Basil · 5 BU");
    const [file]=await Promise.all([page.waitForEvent("download"),click("Export comparison")]);
    expect(file.suggestedFilename()).toBe("sample-farm-performance-2027-01-14.csv");
    await check();
  });
}

test("a disconnected farm device gets a blank notebook without replaying a private page",async({page,context})=>{
  await page.setViewportSize({width:320,height:710});
  await page.goto("/tests/qa/phase-10.html?view=morning");
  await page.evaluate(async()=>{
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.goto("/admin/dashboard");
  await expect(page.getByRole("heading",{name:"Field notes"})).toBeVisible();
  await expect(page.getByText(/Understudy/)).toHaveCount(0);
  await page.getByRole("textbox").fill("Row 5 checked");
  await page.getByRole("button",{name:"Retry connection"}).click();
  await expect(page.getByRole("status")).toContainText("Download or clear");
  const [file]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Download notes"}).click()]);
  expect(file.suggestedFilename()).toMatch(/^press-field-notes-.+\.txt$/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await context.setOffline(false);
});
