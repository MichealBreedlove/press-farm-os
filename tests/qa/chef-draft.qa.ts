import { test, expect, type Page } from "@playwright/test";

const fixture = "/tests/qa/chef-draft.html";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const qty = (page: Page) => page.getByRole("spinbutton", { name: /Quantity for Basil/ });
const notes = (page: Page) => page.locator("#freeform-notes");

test.beforeEach(async ({page}) => {
  page.setDefaultTimeout(5500);
  await page.setViewportSize({width: 375, height: 800});
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
  });
  await page.goto(fixture);
  await expect(qty(page)).toHaveValue("5");
});

test("same-day add/edit switches do not carry an edit into the add form", async ({page}) => {
  await qty(page).fill("4");
  await notes(page).fill("");
  await button(page, "Review Changes").click();
  await expect(page.getByRole("heading", {name: "Review Changes"})).toBeVisible();
  await button(page, "Back").click();
  await expect(qty(page)).toHaveValue("4");
  await expect(notes(page)).toHaveValue("");
  await button(page, "Switch to add").click();
  await expect(qty(page)).toHaveValue("");
  await qty(page).fill("1");
  await button(page, "Switch to edit").click();
  await expect(qty(page)).toHaveValue("4");
  await expect(page.getByText(/Draft restored for PRESS/)).toBeVisible();
  await button(page, "Discard draft and show saved order").click();
  await expect(qty(page)).toHaveValue("5");
  await expect(notes(page)).toHaveValue("Original");
  await expect(page.getByText(/Draft restored for PRESS/)).toHaveCount(0);
});

test("a hidden saved item prevents the chef replacing a partial order", async ({page}) => {
  await button(page, "Hide a saved line").click();
  await expect(page.getByRole("alert")).toContainText("Mint");
  await expect(button(page, "Review Changes")).toHaveCount(0);
  await expect(page.getByRole("link", {name:"View saved order"})).toHaveAttribute("href", "/history/order-1");
  await expect(page.getByRole("link", {name:"Add items to this delivery"})).toHaveAttribute("href", "/order?date=2026-12-28");
});

test("a second chef's addition blocks replacement by an older edit", async ({page}) => {
  await qty(page).fill("4");
  await button(page, "Another chef adds 3").click();
  await expect(page.getByRole("alert")).toContainText("kitchen order changed");
  await expect(qty(page)).toHaveValue("4");
  await expect(button(page,"Review Changes")).toBeDisabled();
});

test("Review then Back loads the latest kitchen order with a warning after a change", async ({page}) => {
  await qty(page).fill("4");
  await button(page, "Review Changes").click();
  await button(page, "Another chef adds 3").click();
  await button(page, "Back").click();
  await expect(qty(page)).toHaveValue("8");
  await expect(page.getByRole("alert")).toContainText("latest kitchen order");
});

test("review retries reuse a single token and keep both Back buttons disabled until confirmed", async ({page}) => {
  const posts: Array<Record<string, unknown>> = [];
  let finish!: () => void;
  const release = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/api/orders", async route => {
    posts.push(route.request().postDataJSON());
    if (posts.length === 1) return route.abort();
    await release;
    return route.fulfill({ json: { data: { orderId:"order-1" } } });
  });
  await button(page,"Review Changes").click();
  await button(page,"Update Order").click();
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  await button(page,"Back").click();
  await button(page,"Review Changes").click();
  await button(page,"Update Order").click();
  try {
    await expect(button(page,"Back")).toBeDisabled();
    await expect(button(page,"Go back")).toBeDisabled();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[0]).toMatchObject({ draft_actor_id: "chef-1", editing_order_id:"order-1", editing_order_revision:"v1" });
    expect(posts[1].idempotency_key).toBeTruthy();
    expect(posts[1].idempotency_key).toEqual(posts[0].idempotency_key);
  } finally { finish(); }
  await expect(page.getByRole("heading",{name:"Confirmed by server"})).toBeVisible();
});

test("browser storage unavailable leaves the chef's entries intact on the form", async ({page}) => {
  await qty(page).fill("7");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Storage full", "QuotaExceededError"); };
  });
  await button(page,"Review Changes").click();
  await expect(page.getByRole("alert")).toContainText("Nothing was sent");
  await expect(qty(page)).toHaveValue("7");
});

test("a response without an order ID keeps the same draft for a safe retry", async ({page}) => {
  const keys: string[] = [];
  await page.route("**/api/orders", route => {
    keys.push(route.request().postDataJSON().idempotency_key);
    return route.fulfill({json: keys.length === 1 ? {} : {data: {orderId: "order-1"}}});
  });
  await button(page,"Review Changes").click();
  await button(page,"Update Order").click();
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  await button(page,"Update Order").click();
  await expect(page.getByRole("heading",{name:"Confirmed by server"})).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toEqual(keys[1]);
});
