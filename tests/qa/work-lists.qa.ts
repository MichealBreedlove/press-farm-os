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
  await expect(page.getByRole("alert")).toContainText("Finish not confirmed");
  await pick.click();
  await expect(pick).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByText("Show completed list").click();
  const undo = page.getByRole("button", {name: "Undo", exact: true});
  await undo.click();
  await expect(undo).toHaveCount(0);
  await expect(page.getByText("Task reopened", {exact: true})).toBeVisible();
  await page.getByText("Refresh list").click();
  await expect(page.getByRole("button", {name: /Mark as finished: Recheck carrots/})).toBeEnabled();
});

test("a device draft survives offline work and clears only after the server confirms its note", async ({page,context}) => {
  const key = "pressfarm:task-note:1:crew:row";
  const note = "Repair the line in row 4";
  const requests:unknown[] = [];
  await page.route("**/api/tasks/row/complete", async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({json:{task:{id:"row",status:"completed",completion_notes:requests.length===1?null:note}}});
  });
  await page.goto(fixture + "?crew");
  const press = (name:string)=>page.getByRole("button",{name,exact:true}).click();
  await press("Field note");
  await context.setOffline(true);
  await expect(page.getByText(/Offline\. Keep a draft/)).toBeVisible();
  await page.getByRole("textbox",{name:"Observation"}).fill(note);
  await expect(page.getByRole("button",{name:"Finished with note"})).toBeDisabled();
  await press("Keep draft on this device");
  await context.setOffline(false);
  await page.reload();
  await press("Resume draft");
  await expect(page.getByRole("textbox",{name:"Observation"})).toHaveValue(note);
  await press("Finished with note");
  expect(requests).toEqual([]);
  await press("Confirm finish");
  await expect(page.getByRole("alert")).toContainText("Finish not confirmed");
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(JSON.stringify({note}));
  await press("Finished with note");
  await press("Confirm finish");
  await expect(page.getByText("Task saved",{exact:true})).toBeVisible();
  expect(requests).toEqual([{completion_notes:note},{completion_notes:note}]);
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
});

test("a newer field note blocks a stale completion before any request", async ({page}) => {
  const key = "pressfarm:task-note:1:crew:row";
  const writes:string[] = [];
  page.on("request", req => { if(req.method() !== "GET") writes.push(req.url()); });
  await page.goto(fixture + "?crew");
  const finish = page.getByRole("button",{name:/Mark as finished: Pick carrots/});
  await expect(finish).toBeEnabled();
  const newer = JSON.stringify({note:"Second tab"});
  await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,newer]);
  await finish.click();
  await expect(page.getByRole("alert")).toContainText("Draft changed elsewhere");
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(newer);
  expect(writes).toEqual([]);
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

test("a new task can be for a day, a week or the end of a month", async ({page}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date("2026-12-28T20:00:00Z"));
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/tasks", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 400, json: { error: "Fixture" } });
  });
  await page.goto(fixture + "?new");
  await page.getByPlaceholder(/Weed the bed/).fill("Clean the greenhouse");
  const save = async () => {
    const count = sent.length;
    await page.getByRole("button", { name: /^(Create|Add|Save)/ }).last().click();
    await expect.poll(() => sent.length).toBe(count + 1);
    return sent.at(-1);
  };
  expect(await save()).toMatchObject({ due_date: "2026-12-28", due_kind: "day" });
  await page.getByRole("button", { name: "Week of", exact: true }).click();
  const week = page.getByLabel("Which week");
  await expect(week.locator("option").first()).toHaveText("This week · Dec 24 – Dec 30");
  await week.selectOption({ index: 1 });
  if (process.env.DUE_SHOT) await page.screenshot({ path: `${process.env.DUE_SHOT}/week.png`, fullPage: true });
  expect(await save()).toMatchObject({ due_date: "2027-01-06", due_kind: "week" });
  await page.getByRole("button", { name: "By end of month", exact: true }).click();
  await page.getByLabel("Which month").selectOption({ label: "February 2027" });
  expect(await save()).toMatchObject({ due_date: "2027-02-28", due_kind: "month" });
  await page.getByRole("button", { name: "Specific day", exact: true }).click();
  await page.getByLabel("Due date").fill("2027-01-20");
  expect(await save()).toMatchObject({ due_date: "2027-01-20", due_kind: "day" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the board shows week and month tasks, and only a finished week is late", async ({page}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(fixture + "?windows");
  await expect(page.getByRole("heading", { name: /Any day this week · 1/ })).toBeVisible();
  await expect(page.locator("#crew-task-wk")).toContainText("Week of Dec 31 – Jan 6");
  await expect(page.locator("#crew-task-wk")).not.toContainText("Overdue");
  await expect(page.locator("#crew-task-late")).toContainText("Overdue");
  await expect(page.getByRole("heading", { name: /By the end of February/ })).toBeVisible();
  if (process.env.DUE_SHOT) await page.screenshot({ path: `${process.env.DUE_SHOT}/board.png`, fullPage: true });
});
