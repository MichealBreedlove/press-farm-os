import { expect, test } from "@playwright/test";

const fixture = "/tests/qa/portal-navigation.html";

// All requests stay inside the local Vite fixture. Only these two simulated
// submissions can succeed, and neither one reaches a server.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (url.pathname === "/api/account/password" && request.method() === "POST") {
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname === "/api/orders/fixture/edit" && request.method() === "PUT") {
      return route.fulfill({ json: { data: { delivery_date: "2026-12-24" } } });
    }
    if (request.method() !== "GET" || url.pathname.startsWith("/api/")) return route.abort();
    if (url.pathname === "/" || url.pathname === "/admin/orders/2026-12-24") {
      return route.fulfill({ contentType: "text/html", body: "<h1>Fresh document</h1>" });
    }
    return route.continue();
  });
});

test("Edit loads a fresh document and Back skips the saved editor", async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole("link", { name: "Edit" }).press("Enter");
  await expect(page).toHaveURL(/\?view=editor&v=\d+#items$/);
  await page.getByRole("combobox").selectOption("2026-12-24");
  const save = page.waitForRequest("**/api/orders/fixture/edit");
  await page.getByRole("button", { name: "Save changes" }).click();
  expect((await save).postDataJSON()).toMatchObject({
    delivery_date: "2026-12-24",
    expected: { status: "submitted", lines: { line: [2, null] } },
    kept_lines: [{ id: "line", quantity_requested: 2 }],
  });
  await expect(page).toHaveURL("/admin/orders/2026-12-24");
  await expect(page.getByRole("heading")).toHaveText("Fresh document");
  await page.goBack();
  await expect(page).toHaveURL(fixture);
});

test("First sign-in honors the farm language and returns to the portal after saving", async ({ page }) => {
  await page.goto(fixture);
  await page.evaluate(() => localStorage.setItem("pf-harvest-lang", "es"));
  await page.goto(fixture + "?view=password");
  await expect(page.getByRole("main")).toHaveAttribute("lang", "es");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expect(page.getByRole("main")).toHaveAttribute("lang", "en");
  expect(await page.evaluate(() => localStorage.getItem("pf-harvest-lang"))).toBe("en");
  await page.locator("#new-password").fill("fixture-only");
  await page.locator("#new-password-again").fill("fixture-only");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading")).toHaveText("Fresh document");
  await page.goBack();
  await expect(page).toHaveURL(fixture);
});

test("tapping the current page in More releases the scroll lock", async ({page}) => {
  await page.goto(fixture + "?view=nav");
  const overflow = () => page.evaluate(() => document.body.style.overflow);
  const initial = await overflow();
  await page.getByRole("button", { name: "More", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "All admin pages" });
  await expect.poll(overflow).toBe("hidden");
  await menu.getByRole("link", { name: "Calendar", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(overflow).toBe(initial);
  await expect(page).toHaveURL(/\/admin\/calendar$/);
});
