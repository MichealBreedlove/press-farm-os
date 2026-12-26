import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 375, height: 1000 } });

test("an expense is ticked, edited and unticked as given in person", async ({ page }) => {
  await page.goto("/tests/qa/receipt-in-person.html");
  await expect(page.getByText("No receipt", { exact: true })).toHaveCount(1);
  await page.getByRole("checkbox", { name: "Given in person" }).first().click();
  await expect(page.getByText("No receipt", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Send to purchasing" })).toHaveCount(1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/expenses.png` });

  // The edit form opens with the tick on, and saving keeps it.
  await page.locator(".card button:has(svg.lucide-pencil)").first().click();
  const tick = page.getByRole("checkbox", { name: "Receipt given to purchasing in person" });
  await expect(tick).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /at month end/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Update Expense" }).click();
  await expect(page.getByRole("checkbox", { name: "Given in person" }).first()).toBeChecked();

  await page.getByRole("checkbox", { name: "Given in person" }).first().click();
  await expect(page.getByText("No receipt", { exact: true })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the review page moves a missing receipt to given in person and back", async ({ page }) => {
  await page.goto("/tests/qa/receipt-in-person.html?review");
  await expect(page.getByText("No receipt attached · 1")).toBeVisible();
  await page.getByRole("checkbox", { name: /Soil Yard.*given in person/ }).click();
  await expect(page.getByText("Given in person · 1")).toBeVisible();
  await expect(page.getByText(/No receipt attached/)).toHaveCount(0);
  await expect(page.getByText("Going in the email · 1 · $50.00")).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/review.png` });
  await page.getByRole("checkbox", { name: /Soil Yard.*given in person/ }).click();
  await expect(page.getByText("No receipt attached · 1")).toBeVisible();
});
