import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) test("review and simulate a sowing without live requests at " + width, async ({ page }) => {
  await page.setViewportSize({width,height:850});
  const calls:string[] = [];
  await page.route("**/api/**", route => {
    calls.push(route.request().url());
    return route.abort();
  });
  await page.goto("/tests/qa/?planning&demo");
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await button("Sowing").click();
  await page.getByLabel("Crop and pack size").selectOption("basil/sm");
  await page.getByLabel("First harvest needed").fill("2027-01-11");
  await page.getByLabel(/^Additional .* per week/).fill("24");
  await expect(page.getByText(/Need 2 more ft/)).toBeVisible();
  const begin = button("Review calendar and tasks");
  await expect(begin).toHaveCount(0);
  await page.getByLabel(/^Additional .* per week/).fill("10");
  await begin.click();
  await button("Dismiss").click();
  await begin.click();
  await button("Check dates and tasks").click();
  await expect(page.getByText(/Preview only. Simulate approval/)).toBeVisible();
  await button("Modify plan").click();
  await page.getByLabel("Variety (optional)").fill("Purple");
  await button("Check dates and tasks").click();
  const simulate = button("Simulate approval");
  await expect(simulate).toBeDisabled();
  await page.getByLabel("Who will do this work?").selectOption("hand");
  await expect(simulate).toBeDisabled();
  await page.getByLabel(/I checked the quantities/).check();
  await simulate.click();
  await expect(page.getByText("Simulation complete. 1 planting and 2 tasks for Sam. No records changed.")).toBeVisible();
  expect(calls).toEqual([]);
});
