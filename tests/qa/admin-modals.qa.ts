import { expect, test } from "@playwright/test";

const fixture = "/tests/qa/admin-modals.html";

test("the picker loads on demand, retries, filters and remembers the library", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/photos", async (route) => {
    reads++;
    if (reads === 1) return route.fulfill({ status: 503, json: {} });
    const photos = ["green-peas", "mint"].map((name) => ({
      name: name + ".jpg", path: name, url: "/" + name + ".jpg",
    }));
    await route.fulfill({ json: { photos } });
  });
  await page.goto(fixture);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(page.getByText("PRESS BAR")).toHaveCSS("font-size", "17px");
  expect(reads).toBe(0);
  await button("Choose").click();
  await button("Try again").click();
  await expect(page.getByTitle("green peas")).toBeVisible();
  const search = page.getByPlaceholder("Search photos...");
  await search.fill("MINT");
  await expect(page.getByTitle("green peas")).toHaveCount(0);
  await page.getByTitle("mint").click();
  await expect(page.locator("output")).toHaveText("/mint.jpg");
  await page.getByRole("button", { name: /Change/ }).click();
  await expect(search).toHaveValue("");
  await expect(page.getByTitle("green peas")).toBeVisible();
  expect(reads).toBe(2);
  await button("Close photo picker").click();
  await button("Remove photo").click();
  await expect(page.locator("output")).toBeEmpty();
});

test("only checked matches are applied, with fresh suggestions after saving", async ({ page }) => {
  const writes: unknown[] = [];
  await page.route("**/api/items/match-photos*", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      writes.push(request.postDataJSON());
      return route.fulfill({ json: { applied: 1, errors: [] } });
    }
    const scope = new URL(request.url()).searchParams.get("scope");
    const proposals = ["Mint", "Basil"].map((name, i) => ({
      itemId: name, itemName: name, photoName: name + ".jpg", photoUrl: "/" + name + ".jpg",
      currentUrl: scope === "all" ? "/old.jpg" : null,
      tier: i === 0 ? "high" : "medium", confidence: i === 0 ? 1 : 0.6,
    }));
    await route.fulfill({ json: { proposals: writes.length ? [] : proposals } });
  });
  await page.goto(fixture);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Review photos").click();
  await expect(button("Apply 1 match")).toBeEnabled();
  await page.getByText("Basil", { exact: true }).click();
  await expect(button("Apply 2 matches")).toBeEnabled();
  await button("All items (overwrite)").click();
  await expect(page.getByText(/will overwrite/)).toHaveCount(2);
  await expect(button("Apply 1 match")).toBeEnabled();
  await button("Items missing photos").click();
  await expect(page.getByText(/will overwrite/)).toHaveCount(0);
  await button("Apply 1 match").click();
  await expect(page.getByText("No matches found.")).toBeVisible();
  expect(writes).toEqual([{ apply: [{ itemId: "Mint", photoUrl: "/Mint.jpg" }] }]);
});

test("tray dialogs reset reasons, errors, month and value between uses", async ({ page }) => {
  const writes: unknown[] = [];
  await page.route("**/api/microgreens/trays/fixture/terminate*", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      writes.push(request.postDataJSON());
      return route.fulfill({ json: {} });
    }
    const month = new URL(request.url()).searchParams.get("month");
    await route.fulfill({ json: { deliveries_count: month === "2026-11" ? 3 : 0 } });
  });
  await page.goto(fixture);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Report loss").click();
  await button("Mark as lost").click();
  const error = page.getByText("Pick a reason or type one.");
  await expect(error).toBeVisible();
  await button("Mold").click();
  await page.keyboard.press("Escape");
  await button("Report loss").click();
  await expect(error).toHaveCount(0);
  await expect(page.getByLabel("Reason", { exact: true })).toHaveValue("");
  await button("Pest damage").click();
  await button("Mark as lost").click();
  await expect(page.getByText("Reported Pest damage")).toBeVisible();
  await button("End tray").click();
  const month = page.getByLabel("Income month");
  const value = page.getByLabel("Tray value ($)");
  const distribute = button("Terminate & distribute");
  await expect(page.getByText("$4.00", { exact: true })).toBeVisible();
  await value.fill("18");
  await month.fill("2026-12");
  await expect(page.getByText(/No deliveries in December/)).toBeVisible();
  await expect(distribute).toBeDisabled();
  await button("Cancel").click();
  await button("End tray").click();
  await expect(month).toHaveValue("2026-11");
  await expect(value).toHaveValue("12");
  await distribute.click();
  await expect(page.getByText("Tray ended")).toBeVisible();
  expect(writes).toEqual([{ distribute: true, target_month: "2026-11", value: 12 }]);
});
