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

async function isolate(page: Page, admin = false, extras?: Sample["extras"]) {
  page.setDefaultTimeout(9000);
  await page.setViewportSize({width:320,height:800});
  await page.addInitScript(() => localStorage.setItem("pf-harvest-lang", "en"));
  const state: Sample = { qty:5, credit:0, version:null, picked:false, extras };
  const requests: Change[] = [];
  const rejected: string[] = [];
  await page.exposeFunction("fieldSnapshot", () => ({...state}));
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "http://127.0.0.1:4173") {
      if (req.method() === "GET" && !url.pathname.startsWith("/api/")) return route.continue();
      if ((!admin || extras) && req.method() === "GET" && url.pathname === "/api/harvest/revision") {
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
  await page.goto(fixture + (admin ? (extras ? "?admin&extras" : "?admin") : extras ? "?extras" : ""));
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

test("manager preview tracks each stage on one crop card and resets on reload", async ({page}) => {
  const { requests, rejected } = await isolate(page,true);
  await expect(page.getByText(/^Preview only/)).toBeVisible();
  await expect(page.getByRole("heading",{name:"Pack and deliver"})).toHaveCount(0);
  await expect(page.getByRole("article")).toContainText("PRESS note");
  await expect(page.getByRole("button",{name:/^Packed/})).toHaveCount(0);
  await page.getByRole("button",{name:/^More for/}).click();
  const handoff = page.getByRole("article").getByRole("group",{name:"PRESS",exact:true});
  await expect(page.getByRole("region", {name:"Harvest progress"})).toHaveCount(1);
  await expect(page.getByRole("checkbox",{name:/Mark harvested.*Sungold/})).toHaveCount(3);
  const adjustment = handoff.getByRole("button",{name:/Shortage or substitute/});
  await expect(adjustment).toHaveCount(1);
  await adjustment.click();
  await expect(handoff.getByLabel("Picked quantity")).toHaveValue("5");
  await handoff.getByRole("button",{name:"Cancel"}).click();
  await expect(press(page)).not.toBeChecked();
  const pack = handoff.getByRole("button",{name:"Packed, Sungold, PRESS"});
  const deliver = handoff.getByRole("button",{name:"Delivered, Sungold, PRESS"});
  await expect(pack).toBeDisabled();
  await expect(deliver).toBeDisabled();
  await press(page).click();
  await expect(pack).toBeEnabled();
  await expect(deliver).toBeDisabled();
  await pack.click();
  await expect(pack).toHaveAttribute("aria-pressed","true");
  await expect(adjustment).toHaveCount(0);
  await expect(deliver).toBeEnabled();
  await deliver.click();
  await expect(pack).toBeDisabled();
  await expect(deliver).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("region",{name:"Harvest progress"})).toContainText(/1 packed.*1 delivered/);
  await expect(other(page)).toHaveAttribute("aria-checked","false");
  expect(await queueLength(page)).toBe(0);
  await page.reload();
  await expect(press(page)).toHaveAttribute("aria-checked","false");
  expect(requests).toEqual([]);
  expect(rejected).toEqual([]);
});

const extraUrl = "http://127.0.0.1:4173/api/orders/00000000-0000-4000-8000-000000000020/extras";
const mint = { id:"00000000-0000-4000-8000-000000000060", itemName:"Mint", quantity:1, unit:"BU" };

for (const lang of ["en","es"] as const) {
  const es = lang === "es";
  test("extras wait for signal and retry the same addition only in PRESS · " + lang, async ({page}) => {
    const { state, rejected, requests } = await isolate(page, false, [mint]);
    if (es) await page.getByRole("button",{name:"ES",exact:true}).click();
    const kitchen = page.getByRole("group",{name:"PRESS",exact:true});
    const remove = kitchen.getByRole("button",{name:es ? "Quitar":"Remove",exact:true});
    const submit = kitchen.getByRole("button",{name:es ? "Agregar a la entrega":"Add to Delivery",exact:true});
    const posts: {request_id:string; item_id:string; quantity:number; unit:string}[] = [];
    let finish!: () => void;
    const response = new Promise<void>(resolve => { finish = resolve; });
    await page.route(extraUrl,async route => {
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      posts.push(body);
      const line = {id:body.request_id,itemName:"Basil",quantity:body.quantity,unit:"BU"};
      // The server saved the first tap but the response never reached the phone.
      if (!state.extras!.some(l => l.id === line.id)) state.extras!.push(line);
      if (posts.length === 1) {
        await response;
        return route.abort("connectionfailed");
      }
      return route.fulfill({json:{line}});
    });
    await kitchen.getByRole("button",{name:es ? /Agregar artículo extra/ : /Add Extra Item/}).click();
    await kitchen.getByRole("button",{name:/Basil/}).click();
    const qty = kitchen.getByRole("spinbutton");
    await qty.fill("3");
    await page.context().setOffline(true);
    await expect(page.getByText(es ? /^Sin conexión solo/ : /^Only harvest checks/)).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(remove).toBeDisabled();
    await page.context().setOffline(false);
    await expect(submit).toBeEnabled();
    expect(posts).toHaveLength(0);
    try {
      await submit.click();
      await expect(qty).toBeDisabled();
      await expect(remove).toBeDisabled();
      await expect(kitchen.getByRole("button",{name:es ? "Cancelar":"Cancel"})).toBeDisabled();
    } finally { finish(); }
    await expect(kitchen.getByRole("alert")).toContainText(es ? /misma cantidad/ : /same quantity/);
    await expect(qty).toHaveValue("3");
    await submit.click();
    await expect(kitchen.getByRole("status")).toContainText(es ? /PRESS.*Basil.*3 BU.*Agregado/ : /PRESS.*Basil.*3 BU.*Added/);
    await expect(kitchen.getByRole("listitem").filter({hasText:"Basil"})).toHaveCount(1);
    expect(posts).toHaveLength(2);
    expect(posts[0]).toMatchObject({request_id:expect.stringMatching(/^[0-9a-f-]{36}$/),quantity:3,unit:"bu"});
    expect(posts[1]).toEqual(posts[0]);
    // A deliberate second addition of the same quantity must get a new ID.
    await kitchen.getByRole("button",{name:/Basil/}).click();
    await qty.fill("3");
    await submit.click();
    await expect(kitchen.getByRole("listitem").filter({hasText:"Basil"})).toHaveCount(2);
    expect(posts[2].request_id).not.toBe(posts[0].request_id);
    await expect(page.getByRole("group",{name:"Understudy",exact:true}).getByRole("listitem")).toHaveCount(0);
    expect(await queueLength(page)).toBe(0);
    expect(requests).toEqual([]);
    expect(rejected).toEqual([]);
  });

  test("extras protect packed items and show failed, stale and confirmed removals · " + lang, async ({page}) => {
    const packed = {...mint, id:"00000000-0000-4000-8000-000000000061",itemName:"Thyme",locked:true};
    const line = {...mint, version:es ? chefVersion : null};
    const {state, rejected} = await isolate(page, false, [line,packed]);
    if (es) await page.getByRole("button",{name:"ES",exact:true}).click();
    const kitchen = page.getByRole("group",{name:"PRESS",exact:true});
    const remove = kitchen.getByRole("button",{name:es ? "Quitar":"Remove",exact:true});
    const locked = kitchen.getByRole("listitem").filter({hasText:"Thyme"});
    await expect(locked.getByRole("button")).toHaveCount(0);
    await expect(locked).toContainText(es ? /Empacado/ : /Packed/);
    const deletes: string[] = [];
    await page.route(url => url.origin + url.pathname === extraUrl,async route => {
      const req = route.request();
      if (req.method() !== "DELETE") return route.fallback();
      deletes.push(req.url());
      if (deletes.length === 1) return route.abort();
      if (deletes.length === 2) return route.fulfill({status:409,json:{error:"stale"}});
      state.extras = [packed];
      return route.fulfill({json:{deleted:true}});
    });
    await remove.click();
    await expect(kitchen.getByRole("alert")).toContainText(es ? /No se pudo confirmar/ : /Could not confirm removal/);
    await remove.click();
    await expect(kitchen.getByRole("alert")).toContainText(es ? /Actualiza la lista/ : /Refresh the list/);
    await expect(kitchen.getByRole("listitem")).toHaveCount(2);
    await kitchen.getByRole("button",{name:es ? "Actualizar lista":"Refresh list"}).click();
    await remove.click();
    await expect(kitchen.getByRole("status")).toContainText(es ? /Mint.*Eliminado/ : /Mint.*Removed/);
    await expect(kitchen.getByRole("listitem")).toHaveCount(1);
    await expect(locked).toBeVisible();
    expect(deletes).toEqual(Array(3).fill(extraUrl + "?lineId=" + mint.id + "&version=" + (line.version ?? "initial")));
    expect(rejected).toEqual([]);
  });
}

test("manager sends an extra to the chosen kitchen only and removes it at the saved version", async ({page}) => {
  const { state, rejected, requests } = await isolate(page,true,[]);
  const url = "http://127.0.0.1:4173/api/orders/00000000-0000-4000-8000-000000000021/extras";
  const posts: {request_id:string; item_id:string; quantity:number; unit:string}[] = [];
  const deletes:string[] = [];
  await page.route(u => u.origin + u.pathname === url, async route => {
    const req = route.request();
    if (req.method() === "DELETE") {
      deletes.push(req.url());
      state.extras = [];
      return route.fulfill({json:{deleted:true}});
    }
    if (req.method() !== "POST") return route.fallback();
    const body = req.postDataJSON();
    posts.push(body);
    const line = {id:"50464558-abcd-8123-a456-789abcdef012", itemName:"Basil", quantity:body.quantity, unit:body.unit, version:chefVersion};
    if (!state.extras!.some(x=>x.id===line.id)) state.extras!.push(line);
    if (posts.length === 1) return route.abort("connectionfailed");
    return route.fulfill({json:{line}});
  });
  await page.getByRole("button",{name:/Add extra/i}).click();
  const kitchen = page.getByRole("combobox",{name:"Kitchen",exact:true});
  await kitchen.selectOption({label:"PRESS"});
  await kitchen.selectOption({label:"Understudy"});
  await page.getByRole("button",{name:/^Basil/}).click();
  await page.getByRole("button",{name:"LBS",exact:true}).click();
  await page.getByLabel("Qty").fill("2.5");
  const submit = page.getByRole("button",{name:"Add to Delivery"});
  await submit.click();
  await expect(page.getByText(/Could not confirm this extra/)).toBeVisible();
  await submit.click();
  await expect(page.getByText("Added 2.5 LBS of Basil for Understudy")).toBeVisible();
  await page.getByRole("article").filter({hasText:"Basil"}).getByRole("button",{name:/^More for/}).click();
  const extra = page.getByRole("group",{name:"Understudy extra"});
  await expect(extra).toHaveCount(1);
  await expect(page.getByRole("group",{name:"PRESS extra"})).toHaveCount(0);
  expect(posts).toHaveLength(2);
  expect(posts[0]).toMatchObject({item_id:"00000000-0000-4000-8000-000000000050",quantity:2.5,unit:"lbs"});
  expect(posts[1]).toEqual(posts[0]);
  await extra.getByRole("button",{name:"Remove Basil"}).click();
  await expect(extra).toHaveCount(0);
  expect(deletes).toEqual([url+"?lineId=50464558-abcd-8123-a456-789abcdef012&version="+chefVersion]);
  expect(requests).toEqual([]);
  expect(rejected).toEqual([]);
});

test("one signed kitchen stays locked and named while the other kitchen finishes picking",async ({page})=>{
  await page.setViewportSize({width:320,height:800});
  await page.goto(fixture+"?admin&signed");
  await expect(page.getByText(/Signed by Casey/)).toHaveCount(1);
  await expect(press(page)).toHaveCount(0);
  await page.getByRole("button",{name:"To do",exact:true}).click();
  await other(page).click();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByText(/Signed by Casey/)).toBeVisible();
});
