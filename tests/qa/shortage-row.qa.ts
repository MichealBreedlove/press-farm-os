import { expect, test } from "@playwright/test";

test("a new chef quantity invalidates the open shortage and clears a queued check", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const writes: unknown[] = [];
  await page.route("**/api/**", async route => {
    writes.push(route.request().postDataJSON());
    await route.fulfill({ status: 409, json: { error: "This item changed." } });
  });
  await page.goto("/tests/qa/shortage-row.html");
  const row = page.getByText("Sungold", { exact: true });
  const picked = page.getByRole("spinbutton", { name: "Picked quantity" });
  const check = page.getByRole("checkbox");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Show queued check").click();
  await expect(check).toBeChecked();
  await row.click();
  await picked.fill("3");
  await button("Weather").click();
  await page.getByRole("searchbox").fill("Cherry");
  await page.getByRole("button", { name: /Cherry/ }).click();
  await button("Cancel").click();
  await row.click();
  await expect(picked).toHaveValue("5");
  await expect(page.getByPlaceholder("Or type a reason...")).toHaveValue("");
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await picked.fill("3");
  await button("Chef adds 3 lb").click();
  await expect(check).not.toBeChecked();
  await expect(page.getByRole("alert")).toContainText("This item changed");
  await expect(button("Save")).toHaveCount(0);
  expect(writes).toEqual([]);
  await button("Review latest").click();
  await expect(picked).toHaveValue("8");
  await picked.fill("6");
  await button("Save").click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ items: [{
    order_item_id: "line", expected_quantity: 8, expected_version: "00000000-0000-4000-8000-000000000004",
    quantity_fulfilled: 6, replacement: null,
  }] });
});

test("packing a portion locks an in-progress shortage edit", async ({ page }) => {
  await page.goto("/tests/qa/shortage-row.html");
  await page.getByText("Sungold", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
  await page.getByRole("button", { name: "Pack item" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(page.getByText(/Unpack this item/)).toBeVisible();
});
