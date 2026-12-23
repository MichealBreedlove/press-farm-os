import { expect, test, type Page } from "@playwright/test";
import type { Sample } from "./field-sync";
import type { Change } from "@/lib/field/change";

const fixture = "/tests/qa/field-sync.html";
const actor = "00000000-0000-4000-8000-000000000001";
const pressId = "00000000-0000-4000-8000-000000000010";
const chefVersion = "00000000-0000-4000-8000-000000000099";
const press = (page: Page) => page.getByRole("checkbox", {name:/Sungold, PRESS,/});
const other = (page: Page) => page.getByRole("checkbox", {name:/Sungold, Understudy, 2 Pounds/});
const queueLength = (page: Page) => page.evaluate(() =>
  Object.keys(localStorage).filter(key => key.startsWith("pf-check-v1/")).length);

async function isolate(page: Page, admin = false) {
  page.setDefaultTimeout(9000);
  await page.setViewportSize({width:320,height:800});
  await page.addInitScript(() => localStorage.setItem("pf-harvest-lang", "en"));
  const state: Sample = { qty:5, credit:0, version:null, picked:false };
  const requests: Change[] = [];
  const rejected: string[] = [];
  await page.exposeFunction("fieldSnapshot", () => ({...state}));
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "http://127.0.0.1:4173") {
      if (req.method() === "GET" && !url.pathname.startsWith("/api/")) return route.continue();
      if (!admin && req.method() === "GET" && url.pathname === "/api/harvest/revision") {
        return route.fulfill({json:{revision:state.version ?? "original"}});
      }
      if (!admin && req.method() === "POST" && url.pathname === "/api/harvest/picked") {
        const c = req.postDataJSON() as Change;
        requests.push(c);
        const line = c.lines[0];
        if (c.actor !== actor || c.stage !== "pick" || c.date !== "2026-12-22" || c.lines.length !== 1 ||
          line.id !== pressId || line.bonus || line.version !== state.version || line.qty !== state.qty) {
          return route.fulfill({status:409, json:{error:"Order changed"}});
        }
        state.picked = c.checked;
        state.version = c.token;
        state.credit = c.checked ? state.qty : 0;
        return route.fulfill({json:{token:c.token,updated:1,picked:c.checked,replayed:false}});
      }
    }
    rejected.push(req.method() + " " + url.origin + url.pathname);
    return route.abort();
  });
  await page.goto(fixture + (admin ? "?admin" : ""));
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  return { state, requests, rejected };
}

test("offline check, undo and recheck sync in sequence without changing another kitchen", async ({page}) => {
  const { requests, rejected } = await isolate(page);
  await page.context().setOffline(true);
  await expect(page.getByText(/^Offline\./)).toBeVisible();
  for (const [i, expected] of ["true","false","true"].entries()) {
    await press(page).click();
    await expect(press(page)).toHaveAttribute("aria-checked",expected);
    await expect(other(page)).toHaveAttribute("aria-checked","false");
    expect(await queueLength(page)).toBe(i+1);
  }
  await expect(page.getByText(/^3 changes saved/)).toBeVisible();
  expect(requests).toEqual([]);
  await Promise.all([page.waitForEvent("domcontentloaded"), page.context().setOffline(false)]);
  await expect(press(page)).toHaveAttribute("aria-checked","true");
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  expect(await queueLength(page)).toBe(0);
  expect(requests.map(c => c.checked)).toEqual([true,false,true]);
  expect(new Set(requests.map(c => c.token)).size).toBe(3);
  expect(requests.map(c => c.lines[0].version)).toEqual([null,requests[0].token,requests[1].token]);
  expect(requests.every(c => c.lines[0].id === pressId && c.lines[0].qty === 5)).toBe(true);
  await page.reload();
  await expect(press(page)).toHaveAttribute("aria-checked","true");
  expect(requests).toHaveLength(3);
  expect(rejected).toEqual([]);
});

test("a stale 5 lb tap cannot complete 8 lb and only the 3 lb balance needs a fresh check", async ({page}) => {
  const { state, requests, rejected } = await isolate(page);
  await page.context().setOffline(true);
  await expect(page.getByText(/^Offline\./)).toBeVisible();
  await press(page).click();
  await expect(press(page)).toHaveAttribute("aria-checked","true");
  // Another worker checked the original five and a chef subsequently added three.
  Object.assign(state,{qty:8,credit:5,version:chefVersion});
  await Promise.all([page.waitForEvent("domcontentloaded"), page.context().setOffline(false)]);
  await expect(page.getByRole("alert").filter({hasText:/Order changed/})).toBeVisible();
  await expect(press(page)).toHaveAttribute("aria-checked","mixed");
  await expect(press(page)).toContainText("Need 3 lbs");
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  expect(state.picked).toBe(false);
  expect(requests).toHaveLength(1);
  expect(await queueLength(page)).toBe(1);
  await Promise.all([page.waitForEvent("domcontentloaded"), page.getByRole("button",{name:/Discard old check/}).click()]);
  await expect(press(page)).toContainText("Need 3 lbs");
  expect(await queueLength(page)).toBe(0);
  await Promise.all([page.waitForEvent("domcontentloaded"), press(page).click()]);
  await expect(press(page)).toHaveAttribute("aria-checked","true");
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  expect(requests).toHaveLength(2);
  expect(requests[1].lines).toEqual([{id:pressId,qty:8,version:chefVersion,bonus:false}]);
  expect(await queueLength(page)).toBe(0);
  expect(rejected).toEqual([]);
});

test("coming back to the live list refreshes a chef addition without repeating a pick", async ({page}) => {
  const { state, requests, rejected } = await isolate(page);
  await Promise.all([page.waitForEvent("domcontentloaded"), press(page).click()]);
  await expect(press(page)).toHaveAttribute("aria-checked","true");
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  expect(state.credit).toBe(5);
  Object.assign(state,{qty:8,picked:false,version:chefVersion});
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))),
  ]);
  await expect(press(page)).toHaveAccessibleName(/PRESS, 8 Pounds/);
  await expect(press(page)).toHaveAttribute("aria-checked","mixed");
  await expect(press(page)).toContainText("Need 3 lbs");
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  expect(requests).toHaveLength(1);
  expect(rejected).toEqual([]);
});

test("manager preview separates harvest, packing, delivery and receipt and resets on reload", async ({page}) => {
  const { requests, rejected } = await isolate(page,true);
  await expect(page.getByText(/^Preview only/)).toBeVisible();
  const handoff = page.getByRole("region",{name:"Kitchen handoff"});
  await handoff.locator("summary").filter({hasText:"PRESS"}).click();
  const pack = handoff.getByRole("button",{name:"Packed, Sungold, PRESS"});
  const deliver = handoff.getByRole("button",{name:"Delivered, Sungold, PRESS"});
  await expect(pack).toBeDisabled();
  await expect(deliver).toBeDisabled();
  await press(page).click();
  await expect(pack).toBeEnabled();
  await expect(deliver).toBeDisabled();
  await pack.click();
  await expect(pack).toHaveAttribute("aria-pressed","true");
  await expect(deliver).toBeEnabled();
  await deliver.click();
  await expect(pack).toBeDisabled();
  await expect(deliver).toHaveAttribute("aria-pressed","true");
  await expect(handoff.locator("summary").filter({hasText:"PRESS"})).toContainText(/1 packed.*1 delivered.*0 received/);
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  expect(await queueLength(page)).toBe(0);
  await page.reload();
  await expect(press(page)).toHaveAttribute("aria-checked","false");
  expect(requests).toEqual([]);
  expect(rejected).toEqual([]);
});
