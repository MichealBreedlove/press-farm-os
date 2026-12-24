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
        const handoff = page.getByRole("region",{name:"Kitchen handoff"});
        await handoff.locator("summary").filter({hasText:"PRESS"}).click();
        await expect(handoff.getByRole("checkbox")).toHaveCount(0);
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
