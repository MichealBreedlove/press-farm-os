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

test("manager can retry an extra without doubling it and cannot remove a packed line", async ({page}) => {
  page.setDefaultTimeout(5000);
  const tokens: string[] = [];
  let removedVersion: string | null = null;
  await page.route("**/api/orders/kitchen/extras*", route => {
    const req = route.request();
    if (req.method() === "DELETE") {
      removedVersion = new URL(req.url()).searchParams.get("version");
      return route.fulfill({status:409,json:{error:"Item already packed."}});
    }
    tokens.push(req.postDataJSON().request_id);
    return tokens.length === 1 ? route.abort() : route.fulfill({json:{line:{id:"extra"}}});
  });
  await page.goto("/tests/qa/shortage-row.html?extras");
  await expect(page.getByRole("button",{name:"Remove Lime"})).toHaveCount(0);
  await page.getByRole("button",{name:"Remove Basil"}).click();
  await expect(page.getByText("Item already packed.")).toBeVisible();
  expect(removedVersion).toBe("00000000-0000-4000-8000-000000000004");
  await page.getByRole("button",{name:/Add Extra Item/}).click();
  await page.getByRole("button",{name:/Mint/}).click();
  const input = page.getByLabel("Qty");
  await input.fill("3");
  const add = page.getByRole("button",{name:"Add to Delivery"});
  await add.click();
  await expect(page.getByText(/Could not confirm this extra/)).toBeVisible();
  await expect(input).toHaveValue("3");
  await add.click();
  await expect(page.getByRole("status")).toContainText("Added 3 BU of Mint");
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).toBeTruthy();
  expect(tokens[0]).toEqual(tokens[1]);
});
