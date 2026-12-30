import { expect, test, type Page } from "@playwright/test";

const path = "/tests/qa/phase-7.html";
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

function monitor(page: Page) {
  const unexpected: string[] = [];
  page.on("pageerror", e => unexpected.push(e.message));
  page.on("request", r => {
    if (r.method() !== "GET" || new URL(r.url()).pathname.startsWith("/api/")) unexpected.push(r.url());
  });
  return unexpected;
}

for (const width of [320, 1280]) {
  test("split starts, revisions and crew assignments stay separate from field feet at " + width, async ({ page }) => {
    page.setDefaultTimeout(9000);
    const unexpected = monitor(page);
    await page.setViewportSize({ width, height: 840 });
    await page.goto(path);
    const method = page.getByLabel("How will you start the crop?");
    const starts = page.getByLabel("Planned starts per sowing");
    const begin = page.getByRole("button",{name:"Review calendar and tasks"});
    const check = page.getByRole("button",{name:"Check dates and tasks"});
    const draft = page.getByRole("button",{name:"Approve draft for download"});
    const review = page.getByRole("region",{name:"Manager review"});
    const simulate = page.getByRole("button",{name:"Simulate approval"});
    await expect(starts).toHaveCount(0);
    await method.selectOption("transplant");
    await page.getByLabel("Weeks in trays before transplanting").fill("2");
    await starts.fill("2.5");
    await expect(page.getByText(/Enter a whole number from 1/)).toBeVisible();
    await expect(begin).toHaveCount(0);
    await expect(draft).toHaveCount(0);
    await starts.fill("24");
    await page.getByLabel("Field row").selectOption("Q1 · Row 15");
    await expect(page.getByText("Q1 · Row 15 · 6 ft · 24 starts",{exact:true})).toBeVisible();
    await page.getByLabel("Field row").selectOption("");
    await page.getByPlaceholder("Enter extra needed").fill("30");
    await starts.fill("1");
    await expect(page.getByText(/leaves a row without a start/)).toBeVisible();
    await expect(begin).toHaveCount(0);
    await starts.fill("60");
    await draft.click();
    const download=page.getByRole("link",{name:"Download sowing draft"});
    const split="Q1 · Row 14 · 25 ft · 50 starts, Q1 · Row 15 · 5 ft · 10 starts";
    expect(decodeURIComponent(await download.getAttribute("href") ?? "")).toContain(split);
    await begin.click();
    await check.click();
    await expect(review).toContainText(split);
    await review.getByText("View 6 tasks").click();
    await expect(review).toContainText("How much: 10 plants. Transplant to Q1 · Row 15.");
    await page.getByLabel("Who will do this work?").selectOption("hand");
    await page.getByLabel(/I checked the quantities/).check();
    await expect(simulate).toBeEnabled();
    await starts.fill("30");
    await expect(review).toHaveCount(0);
    await expect(download).toHaveCount(0);
    await begin.click();
    await check.click();
    await expect(simulate).toBeDisabled();
    await expect(review).toContainText("Q1 · Row 15 · 5 ft · 5 starts");
    await page.getByLabel("Who will do this work?").selectOption("hand");
    await page.getByLabel(/I checked the quantities/).check();
    await fits(page);
    await simulate.click();
    const work = page.getByRole("region",{name:"Approved work"});
    await expect(work).toContainText("2 plantings and 6 tasks for Sam");
    await expect(work).toContainText("How much: 25 plants. Transplant to Q1 · Row 14.");
    await fits(page);
    await method.selectOption("direct_seed");
    await expect(starts).toHaveCount(0);
    await method.selectOption("transplant");
    await expect(starts).toHaveValue("");
    expect(unexpected).toEqual([]);
  });

  test("tray dates free a specific row and revised timing resets approval at " + width, async ({ page }) => {
    page.setDefaultTimeout(9000);
    const unexpected = monitor(page);
    await page.setViewportSize({ width, height: 840 });
    await page.goto(path);
    const method = page.getByLabel("How will you start the crop?");
    const indoor = page.getByLabel("Weeks in trays before transplanting");
    const field = page.getByLabel("Field row");
    const begin = page.getByRole("button",{name:"Review calendar and tasks"});
    const check = page.getByRole("button",{name:"Check dates and tasks"});
    await field.selectOption("Q1 · Row 15");
    await expect(begin).toHaveCount(0);
    await method.selectOption("transplant");
    await indoor.fill("3");
    await expect(page.getByText(/Allow 1 to 730 days/)).toBeVisible();
    await expect(begin).toHaveCount(0);
    await indoor.fill("1");
    await expect(field).toHaveValue("Q1 · Row 15");
    await expect(page.getByText(/Need 4 more ft/)).toBeVisible();
    await indoor.fill("2");
    await expect(page.getByText(/Plant out Jan 6, 2027/)).toBeVisible();
    await page.getByRole("button",{name:"Approve draft for download"}).click();
    const download = page.getByRole("link",{name:"Download sowing draft"});
    expect(decodeURIComponent(await download.getAttribute("href") ?? "")).toContain("Plant out 2027-01-06");
    await begin.click();
    await check.click();
    const review = page.getByRole("region",{name:"Manager review"});
    await expect(review).toContainText("Plant out Jan 6, 2027");
    await page.getByLabel("Who will do this work?").selectOption("hand");
    await page.getByLabel(/I checked the quantities/).check();
    await page.getByLabel("Days you can pick each sowing").fill("14");
    await expect(review).toHaveCount(0);
    await expect(download).toHaveCount(0);
    await expect(field).toHaveValue("Q1 · Row 15");
    await begin.click();
    await check.click();
    await expect(review).toContainText("Q1 · Row 15 · 12 ft");
    await expect(review).toContainText("extends 7 days past your target");
    await review.getByText("View 3 tasks").click();
    await expect(review.getByText(/Plan for 12 row feet at transplanting/)).toBeVisible();
    await expect(page.getByRole("button",{ name:"Simulate approval" })).toBeDisabled();
    await page.getByLabel("Who will do this work?").selectOption("hand");
    await page.getByLabel(/I checked the quantities/).check();
    await fits(page);
    await page.getByRole("button",{name:"Simulate approval"}).click();
    const result = page.getByRole("region",{name:"Approved work"});
    await expect(result).toContainText("1 planting and 3 tasks for Sam");
    await expect(result).toContainText("Plant out Jan 6, 2027");
    await fits(page);
    expect(unexpected).toEqual([]);
  });

  test("sample shortage to planting, crew and reset at " + width, async ({ page }) => {
    page.setDefaultTimeout(9000);
    const unexpected = monitor(page);
    await page.setViewportSize({ width, height: 840 });
    await page.goto(path);
    await expect(page.getByLabel("Weekly balance").locator("dd")).toHaveText(["18 BU", "12 BU", "6 BU"]);
    await page.getByLabel("Field row").selectOption("Q1 · Row 15");
    await expect(page.getByText(/Need 4 more ft/)).toBeVisible();
    const review = page.getByRole("button", { name: "Review calendar and tasks" });
    await expect(review).toHaveCount(0);
    await page.getByLabel("Field row").selectOption("Q1 · Row 14");
    await review.click();
    await page.getByRole("button", { name: "Check dates and tasks" }).click();
    await expect(page.getByRole("region", { name: "Manager review" })).toContainText("Q1 · Row 14 · 6 ft");
    await page.getByLabel("Who will do this work?").selectOption("hand");
    await page.getByLabel(/I checked the quantities/).check();
    await page.getByRole("button", { name: "Simulate approval" }).click();
    await expect(page.getByText(/Simulation complete.*2 tasks for Sam/)).toBeVisible();
    const work = page.getByRole("region", { name: "Approved work" });
    await expect(work).toContainText("Sample calendar · Basil");
    await expect(work).toContainText("Q1 · Row 14 · 6 ft");
    await expect(work).toContainText("Sample tasks · Sam");
    await expect(work.locator("ol li")).toHaveCount(2);
    await fits(page);
    await page.reload();
    await expect(review).toBeVisible();
    await expect(page.getByText(/Simulation complete/)).toHaveCount(0);
    for (const [view, heading] of [
      ["packing", "Harvest & Packing"], ["harvest", "Farm planning"], ["briefing", "Daily briefing"], ["stock", "Produce inventory"],
      ["team", "First shift"], ["costs", "Value and costs"], ["practice", "Training simulation"],
    ]) {
      await page.goto(path + "?view=" + view);
      await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
      if (view === "packing") {
        await expect(page.getByText("Basil", { exact:true }).filter({visible:true})).toHaveCount(1);
        await expect(page.getByRole("region", { name:"Harvest progress" })).toHaveCount(1);
        const press = page.getByRole("checkbox",{name:/Basil, PRESS,/});
        await press.click();
        await expect(press).toBeChecked();
        await expect(page.getByRole("region",{name:"Kitchen handoff"})).toHaveCount(0);
        const card = page.getByRole("article").filter({hasText:"Basil"});
        await expect(card).toHaveCount(1);
        await card.getByRole("button",{name:/^More for/}).click();
        const handoff = card.getByRole("group",{name:"PRESS",exact:true});
        await handoff.getByRole("button",{name:"Packed, Basil, PRESS"}).click();
        await expect(handoff.getByRole("button",{name:"Delivered, Basil, PRESS"})).toBeEnabled();
        await expect(page.getByRole("checkbox",{name:/Basil, Understudy,/})).not.toBeChecked();
      }
      if (view === "harvest") {
        await expect(page.getByText(/Frost watch at/)).toBeVisible();
        await page.getByRole("button", {name:"Plan a sowing"}).click();
        await expect(page.getByText(/Too late to sow/)).toBeVisible();
      }
      if (view === "costs") {
        const report = page.locator("#value");
        await expect(report).toContainText("1 of 2 delivered crops");
        await expect(report).toContainText("$3.00 margin per sq ft");
        await page.getByLabel("Labor cost ($)").fill("45");
        await page.getByRole("button", { name: "Apply trial" }).click();
        await expect(report).toContainText("$2.60 margin per sq ft");
        await expect(report).toContainText("$160.00");
      }
      await expect(page.locator('a[href^="/admin/"]')).toHaveCount(0);
      await fits(page);
    }
    expect(unexpected).toEqual([]);
  });
}

test("first shift practice resets the selected kitchen and shows role-specific help", async ({ page }) => {
  const unexpected = monitor(page);
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto(path + "?view=team");
  const kitchen = page.getByLabel("Select your restaurant");
  await expect(kitchen).toHaveValue("");
  await kitchen.selectOption("press");
  await page.getByLabel("I will order for PRESS", {exact:true}).check();
  await expect(page.getByRole("status")).toHaveText(/Ready for PRESS/);
  await kitchen.selectOption("understudy");
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByLabel("I will order for Understudy")).not.toBeChecked();
  await page.getByText(/New to ordering/).click();
  await page.getByText("Add two bunches to the order").click();
  await expect(page.getByText("That’s right.")).toBeVisible();
  await page.getByLabel("Practice a role").selectOption("harvest");
  await page.getByText(/New to harvesting/).click();
  await page.getByText("Solo la parte de PRESS").click();
  await expect(page.getByText("Correcto.")).toBeVisible();
  await page.getByLabel("Practice a role").selectOption("chef");
  await expect(kitchen).toHaveValue("");
  await fits(page);
  expect(unexpected).toEqual([]);
});

test("actual signup requires confirmation again after switching restaurants", async ({ page }) => {
  const unexpected = monitor(page);
  await page.setViewportSize({ width: 320, height: 850 });
  await page.goto(path + "?signup");
  const kitchen = page.getByLabel("Select your restaurant");
  const submit = page.getByRole("button", {name:"Review setup"});
  await expect(kitchen).toHaveValue("");
  await page.getByLabel("Full name").fill("Sample Chef");
  await page.getByLabel("Email").fill("chef@example.test");
  await page.getByLabel("Password", {exact:true}).fill("practice-only");
  await page.getByLabel("Confirm password").fill("practice-only");
  await expect(submit).toBeDisabled();
  await kitchen.selectOption("press");
  await expect(submit).toBeDisabled();
  await page.getByRole("checkbox").check();
  await expect(submit).toBeEnabled();
  await kitchen.selectOption("understudy");
  await expect(submit).toBeDisabled();
  await page.getByRole("checkbox").check();
  await submit.click();
  await expect(page.getByRole("status")).toHaveText(/Ready for Understudy. No account created/);
  await fits(page);
  await page.goto(path + "?signup&empty");
  await expect(page.getByText(/No restaurants available/)).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(unexpected).toEqual([]);
});

for (const width of [320,1280]) {
  test("one crop card carries both kitchens through delivery and extras at "+width, async ({page})=>{
    page.setDefaultTimeout(6000);
    const unexpected=monitor(page);
    await page.setViewportSize({width,height:820});
    await page.goto(path+"?view=packing");
    const btn=(name:string)=>page.getByRole("button",{name,exact:true});
    const add=async (name:string, kitchen:string)=>{
      await page.getByRole("button",{name:/Add extra/i}).click();
      await expect(page.getByRole("searchbox",{name:"Search extra items"})).toHaveCount(0);
      await page.getByLabel("Kitchen",{exact:true}).selectOption({label:kitchen});
      await page.getByRole("searchbox",{name:"Search extra items"}).fill(name);
      await page.getByRole("button",{name:new RegExp("^"+name+" ")}).click();
      await page.getByLabel("Qty",{exact:true}).fill("2");
      await fits(page);
      await btn("Add to Delivery").click();
      await expect(page.getByText("Added 2 BU of "+name+" for "+kitchen)).toBeVisible();
    };
    const article=page.getByRole("article");
    const basil=article.filter({hasText:"Basil"});
    const picked=page.getByRole("checkbox",{name:/Basil, PRESS,/});
    await expect(article).toHaveCount(1);
    const more=(row:typeof basil)=>row.getByRole("button",{name:/^More for/}).click();
    await expect(btn("Packed, Basil, PRESS")).toHaveCount(0);
    await more(basil);
    await expect(btn("Packed, Basil, PRESS")).toBeDisabled();
    await picked.click();
    await page.getByRole("checkbox",{name:/Basil, Understudy,/}).click();
    await expect(basil).toBeVisible();
    await btn("Packed, Basil, PRESS").click();
    await btn("Delivered, Basil, PRESS").click();
    await expect(btn("Packed, Basil, Understudy")).toHaveAttribute("aria-pressed","false");
    await btn("Packed, Basil, Understudy").click();
    await btn("Delivered, Basil, Understudy").click();
    // Everything is picked, so nothing is left to do.
    await btn("To do").click();
    await expect(basil).toHaveCount(0);
    await add("Basil","Understudy");
    await expect(article).toHaveCount(1);
    await expect(basil.getByLabel("Total quantity")).toHaveText("18");
    await expect(basil.getByRole("group",{name:"Understudy extra"})).toBeVisible();
    await expect(basil.getByRole("group",{name:"PRESS extra"})).toHaveCount(0);
    await btn("Remove Basil").click();
    await expect(basil.getByRole("group",{name:"Understudy extra"})).toHaveCount(0);
    await add("Mint","PRESS");
    await expect(article).toHaveCount(2);
    const mint=article.filter({hasText:"Mint"});
    await more(mint);
    await expect(mint.getByRole("checkbox",{name:/^Mark packed: Mint/})).not.toBeChecked();
    await expect(btn("Delivered, Mint, PRESS, extra")).toBeDisabled();
    await btn("Packed, Mint, PRESS, extra").click();
    await expect(btn("Remove Mint")).toHaveCount(0);
    await btn("Delivered, Mint, PRESS, extra").click();
    await expect(btn("Packed, Mint, PRESS, extra")).toBeDisabled();
    await fits(page);
    await page.reload();
    await expect(mint).toHaveCount(0);
    await expect(picked).not.toBeChecked();
    expect(unexpected).toEqual([]);
  });
}

test("menu flags and suggested targets use practice data only", async ({page})=>{
  const unexpected = monitor(page);
  await page.setViewportSize({width:320,height:720});
  await page.goto(path+"?view=catalog");
  await page.getByRole("button",{name:"Event for Pea shoots"}).click();
  for (const [name,status] of [["Event","true"],["Regular","true"],["Press Bar","false"]]) {
    await expect(page.getByRole("button",{name:name+" for Pea shoots"})).toHaveAttribute("aria-pressed",status);
  }
  await page.getByRole("button",{name:/Review 2 LG/}).click();
  await expect(page.getByLabel("LG",{exact:true})).toHaveValue("2");
  await page.getByLabel("SM",{exact:true}).fill("1.5");
  await page.getByRole("button",{name:"Save",exact:true}).click();
  await expect(page.getByRole("button",{name:/PRESS Mon · 2 LG · 1.5 SM/})).toBeVisible();
  await expect(page.getByRole("button",{name:/Review 2 LG/})).toHaveCount(0);
  await fits(page);
  await page.reload();
  await expect(page.getByRole("button",{name:/Review 2 LG/})).toBeVisible();
  expect(unexpected).toEqual([]);
});
