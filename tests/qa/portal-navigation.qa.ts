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
  await expect(menu.getByRole("link")).toHaveCount(5);
  for (const label of ["Calendar", "Expenses", "Reports", "Items", "Settings"]) {
    await expect(menu.getByRole("link", {name: label, exact: true})).toBeVisible();
  }
  await menu.getByRole("link", { name: "Calendar", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(overflow).toBe(initial);
  await expect(page).toHaveURL(/\/admin\/calendar$/);
});

test("nested tools select their visible destination in the short menu", async ({ page }) => {
  for (const [path, label] of [
    ["items/audit", "Items"], ["reports/labor-efficiency", "Reports"], ["notes", "Settings"],
  ]) {
    await page.goto(fixture + "?view=nav&area=" + path);
    const more = page.getByRole("button", { name: "More", exact: true });
    await expect(more).toHaveAttribute("aria-current", "true");
    await more.click();
    const menu = page.getByRole("navigation", { name: "More tools" });
    await expect(menu.getByRole("link")).toHaveCount(5);
    await expect(menu.locator('[aria-current="page"]')).toHaveAccessibleName(label);
  }
  await page.goto(fixture + "?view=nav&area=inbox/archived");
  await expect(page.getByRole("link", { name: "Tasks" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "More", exact: true })).not.toHaveAttribute("aria-current", "true");
});

for (const width of [320, 1280]) {
  test("admin sections fit at " + width + "px and only show related choices", async ({page}) => {
    await page.setViewportSize({width, height: 780});
    for (const [area, active, selected, target, count] of [
      ["growing","overview","Crops","growing",4],
      ["growing","planning","Harvest & sowing","growing?section=planning",7],
      ["growing","supplies","Seeds & supplies","growing?section=supplies",7],
      ["reports","income","Income","reports?section=income",8],
      ["reports","weekly","Weekly","reports?section=weekly",7],
      ["reports","meeting","Meetings","reports?section=meeting",4],
      ["settings","emails","Email","settings?section=emails",4],
      ["availability","weekly","Weekly update","availability?section=weekly",2],
      ["orders","deliveries","Deliveries","orders?view=deliveries",3],
      ["dashboard","briefing","Full briefing","dashboard?section=briefing",2],
    ] as const) {
      await page.goto(fixture + "?view=sections&area=" + area + "&active=" + active);
      const links = page.getByRole("link");
      await expect(links).toHaveCount(count);
      const current = page.getByRole("link", {name:selected, exact:true});
      await expect(current).toHaveAttribute("aria-current","page");
      await expect(current).toHaveAttribute("href","/admin/"+target);
      await expect(page.locator('[aria-current="page"]')).toHaveCount(1);
      expect(await links.evaluateAll(items => items.every(item => {
        const box = item.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && box.height >= 44 && item.scrollWidth <= item.clientWidth + 1;
      }))).toBe(true);
      if (area === "orders") {
        await expect(page.getByRole("link", {name:"By date"})).toHaveAttribute("href","/admin/orders?date=2026-12-30");
      }
    }
    await page.emulateMedia({media:"print"});
    await expect(page.getByRole("navigation")).toHaveCount(0);
  });
}

test("Back between sections closes More and restores page scrolling", async ({page}) => {
  await page.goto(fixture + "?view=nav");
  const more = page.getByRole("button", {name:"More", exact:true});
  await expect(more).toBeVisible();
  await page.evaluate(() => {
    history.replaceState(null, "", "/admin/growing?section=map");
    history.pushState(null, "", "/admin/growing?section=irrigation");
  });
  const overflow = () => page.evaluate(() => document.body.style.overflow);
  const initial = await overflow();
  await more.click();
  await expect.poll(overflow).toBe("hidden");
  await page.goBack();
  await expect(page).toHaveURL(/growing\?section=map$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(overflow).toBe(initial);
});
