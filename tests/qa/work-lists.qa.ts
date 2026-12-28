import { expect, test } from "@playwright/test";
import { demoDay } from "../crew-day-fixture";

const fixture = "/tests/qa/work-lists.html";
test.beforeEach(async ({page}) => {
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    return req.method() === "GET" && url.hostname === "127.0.0.1" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
});

test("allow chip edits without losing a row and save four independent menus", async ({page}) => {
  const saved: Record<string, { item_id: string; status: string; cycle_notes: string | null }[]> = {};
  await page.route("**/api/availability", async (route) => {
    const body = route.request().postDataJSON();
    expect(body.delivery_date).toBe(demoDay);
    saved[body.restaurant_id] = body.items;
    await route.fulfill({ json: { success: true } });
  });
  await page.goto(fixture);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Press").click();
  await expect(button("Mint")).toHaveCount(0);
  await button("Press: Available").click();
  await expect(button("Basil")).toBeVisible();
  await expect(button("Press: Limited")).toBeVisible();
  await expect(button("Press Bar: Available")).toBeVisible();
  await button("Understudy").click();
  await expect(button("Basil")).toHaveCount(0);
  await expect(button("Mint")).toBeVisible();
  await button("Press").click();
  await expect(button("Basil")).toHaveCount(0);
  await button("Clear").click();
  await expect(button("Basil")).toBeVisible();
  await expect(button("Mint")).toBeVisible();
  await button("Save All Restaurants").click();
  await expect.poll(() => Object.keys(saved).sort()).toEqual(["events", "press", "press-bar", "understudy"]);
  for (const [kitchen, rows] of Object.entries(saved)) {
    const item = ["press", "press-bar"].includes(kitchen) ? "basil" : "mint";
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r.item_id === item)).toMatchObject({
      status: kitchen === "press" ? "limited" : "available", cycle_notes: "Notes for " + kitchen,
    });
    expect(rows.find(r => r.item_id !== item)).toMatchObject({ status: "unavailable", cycle_notes: null });
  }
});

test("late completion cannot hide a refreshed task with the same id", async ({page}) => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/tasks/row/complete", async (route) => {
    await wait;
    await route.fulfill({json: {task: {status: "completed"}}});
  });
  await page.goto(fixture + "?crew");
  const sent = page.waitForRequest("**/api/tasks/row/complete");
  await page.getByRole("button", {name: /Mark as finished: Pick carrots/}).click();
  await sent;
  await page.getByText("Refresh list").click();
  const refreshed = page.getByRole("button", {name: /Mark as finished: Recheck carrots/});
  await expect(refreshed).toBeVisible();
  release();
  await expect(page.getByText("Task saved", {exact: true})).toBeVisible();
  await expect(refreshed).toBeEnabled();
});

test("a failed save is retryable, and completion and undo apply until refresh", async ({page}) => {
  let attempts = 0;
  await page.route("**/api/tasks/row/complete", route => ++attempts === 1
    ? route.fulfill({ status: 503 }) : route.fulfill({json: { task: {status: "completed"} }}));
  await page.route("**/api/tasks/row/reopen", route => route.fulfill({json: { task: {status: "open"} }}));
  await page.goto(fixture + "?crew");
  const pick = page.getByRole("button", {name: /Mark as finished: Pick carrots/});
  await pick.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await pick.click();
  await expect(pick).toHaveCount(0);
  await page.getByText("Show completed list").click();
  const undo = page.getByRole("button", {name: "Undo", exact: true});
  await undo.click();
  await expect(undo).toHaveCount(0);
  await expect(page.getByText("Task reopened", {exact: true})).toBeVisible();
  await page.getByText("Refresh list").click();
  await expect(page.getByRole("button", {name: /Mark as finished: Recheck carrots/})).toBeEnabled();
});

test("an unchanged task leaves Anyone when its assignee joins the active roster", async ({page}) => {
  await page.goto(fixture + "?roster");
  await page.getByRole("button", {name: "Anyone", exact: true}).click();
  const title = page.getByText("Pick carrots", {exact: true});
  await expect(title).toBeVisible();
  await page.getByText("Change roster").click();
  await expect(title).toHaveCount(0);
  await page.getByRole("button", {name: "Sam", exact: true}).click();
  await expect(title).toBeVisible();
});

test("a task manager can add, edit and delete from the board; delete asks first", async ({page}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const deleted: string[] = [];
  let ok = false;
  await page.route("**/api/tasks/*", async (route) => {
    expect(route.request().method()).toBe("DELETE");
    deleted.push(new URL(route.request().url()).pathname);
    await route.fulfill({ status: ok ? 200 : 500, json: {} });
  });
  await page.goto(fixture + "?manage");
  await expect(page.getByRole("link", { name: "New task" })).toHaveAttribute("href", "/receiver/tasks/new");
  await expect(page.getByRole("link", { name: /^Edit / }).first()).toHaveAttribute("href", "/receiver/tasks/row/edit");
  await expect(page.getByRole("button", { name: /^Delete / })).toHaveCount(1);
  await page.getByRole("button", { name: /^Delete / }).click();
  expect(deleted).toEqual([]);
  await page.getByRole("button", { name: "Keep it" }).click();
  await page.getByRole("button", { name: /^Delete / }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't delete");
  ok = true;
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(deleted).toEqual(["/api/tasks/row", "/api/tasks/row"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
});
