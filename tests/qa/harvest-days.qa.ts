import { expect, test, type Page } from "@playwright/test";

const today = "2026-12-21";
const next = "2026-12-31";
const path = (date:string) => "/harvest?tab=harvest&date=" + date;

async function isolate(page: Page, lang: "en" | "es") {
  page.setDefaultTimeout(8000);
  await page.setViewportSize({width:320,height:800});
  await page.addInitScript(value => localStorage.setItem("pf-harvest-lang",value),lang);
  const writes: string[] = [];
  await page.route("**/*",async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET" || url.pathname.startsWith("/api/")) {
      writes.push(req.method() + " " + url.pathname);
      return route.abort();
    }
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (req.isNavigationRequest() && url.pathname === "/harvest") {
      // Keep the real URL for tab state, date anchors and reloads, but serve only the local fixture.
      const html = await route.fetch({url:new URL("/tests/qa/harvest-days.html",url).href});
      return route.fulfill({response:html});
    }
    return route.continue();
  });
  return writes;
}

async function selected(page:Page,date:string) {
  await expect(page.locator('a[aria-current="date"]')).toHaveAttribute("href",path(date));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("checking Harvest preserves an unsent task note and keeps microgreens read-only", async ({page}) => {
  const writes = await isolate(page,"en");
  await page.goto("/harvest?sample=crew");
  const micro = page.locator("#crew-task-micro");
  await expect(micro).toBeVisible();
  await expect(micro.getByRole("button",{name:"Undo"})).toHaveCount(0);
  await page.getByRole("button",{name:"Field note"}).click();
  const note = page.getByRole("textbox",{name:"Observation"});
  await note.fill("Check row 8");
  await page.getByRole("tab",{name:"Harvest"}).click();
  await expect(note).toHaveCount(0);
  await page.getByRole("tab",{name:"Tasks"}).click();
  await expect(note).toHaveValue("Check row 8");
  expect(await page.evaluate(()=>localStorage.getItem("pressfarm:task-note:1:crew:row"))).toBeNull();
  expect(writes).toEqual([]);
});

for (const lang of ["en","es"] as const) {
  const es = lang === "es";
  const empty = es ? /^No hay pedidos para el .*21.*dic/i : /^No orders for .*Dec 21/i;
  test("harvest dates follow the next open order and survive Tasks and reload · " + lang, async ({page}) => {
    const writes = await isolate(page,lang);
    await page.goto("/harvest");
    const tasks = page.getByRole("tab",{name:es ? "Tareas":"Tasks"});
    const harvest = page.getByRole("tab",{name:es ? "Cosecha":"Harvest"});
    await expect(tasks).toHaveAttribute("aria-selected","true");
    await harvest.click();
    await selected(page,today);
    await expect(page.getByText(empty,{exact:true})).toBeVisible();
    const jump = page.getByRole("link",{name:es ? /Próximo pedido/i : /Next order/i});
    await expect(jump).toBeVisible();
    await expect(page.getByText(es ? /Elige una fecha marcada/ : /Choose a date marked/)).toBeVisible();
    await expect(jump).toHaveAttribute("href",path(next));
    await jump.click();
    await selected(page,next);
    await expect(page.getByText("Gem lettuce",{exact:true}).first()).toBeVisible();
    await tasks.click();
    await expect(tasks).toHaveAttribute("aria-selected","true");
    expect(new URL(page.url()).searchParams.get("tab")).toBe("tasks");
    expect(new URL(page.url()).searchParams.get("date")).toBe(next);
    await page.reload();
    await expect(tasks).toHaveAttribute("aria-selected","true");
    await harvest.click();
    await selected(page,next);
    expect(new URL(page.url()).searchParams.get("tab")).toBe("harvest");
    expect(new URL(page.url()).searchParams.get("date")).toBe(next);
    await expect(page.getByText("Gem lettuce",{exact:true}).first()).toBeVisible();
    await page.locator('a[href="' + path(today) + '"]').first().click();
    await selected(page,today);
    await expect(page.getByText(empty,{exact:true})).toBeVisible();
    expect(writes).toEqual([]);
  });

  for (const width of [320, 1280]) {
    test("crew substitutions are notes only, scoped to the day and kitchen · " + lang + " · " + width, async ({page}) => {
      const unexpected = await isolate(page,lang);
      await page.setViewportSize({width,height:800});
      const notes = page.getByRole("region",{name:es ? "Sustituciones registradas" : "Recorded substitutions"});
      await page.goto(path(next) + "&sample=replaced");
      await expect(notes).toContainText(es ? "0 de 4 LBS" : "0 of 4 LBS");
      await expect(notes).toContainText("Arugula");
      await expect(notes).not.toContainText("BU");
      await expect(page.getByRole("checkbox")).toHaveCount(0);
      await expect(page.getByRole("article")).toHaveCount(0);
      await selected(page,next);

      await page.goto(path(next) + "&sample=partial");
      await expect(notes.getByRole("listitem")).toHaveCount(1);
      await expect(notes).toContainText("PRESS");
      await expect(notes).not.toContainText("Understudy");
      await expect(notes).toContainText(es ? "2 de 4 LBS" : "2 of 4 LBS");
      await expect(notes).toContainText("Butter lettuce · 3 BU");
      await expect(notes.getByRole("button")).toHaveCount(0);
      await expect(notes.getByRole("checkbox")).toHaveCount(0);
      await expect(page.getByRole("article")).toHaveCount(1);
      await expect(page.getByLabel(es ? "Cantidad total" : "Total quantity")).toHaveText("7");
      await expect(page.getByRole("checkbox")).toHaveCount(2);
      const other = page.getByRole("checkbox",{name:/Gem lettuce, Understudy, 5/});
      await expect(other).not.toBeChecked();
      await other.click();
      await expect(other).toBeChecked();
      await expect(notes).toContainText("Butter lettuce · 3 BU");
      await selected(page,next);
      await page.getByRole("tab",{name:es ? "Tareas" : "Tasks"}).click();
      await expect(notes).toHaveCount(0);
      await page.getByRole("tab",{name:es ? "Cosecha" : "Harvest"}).click();
      await expect(notes).toBeVisible();
      await page.goto(path(today) + "&sample=partial");
      await expect(page.getByText(empty,{exact:true})).toBeVisible();
      await expect(notes).toHaveCount(0);
      expect(unexpected).toEqual([]);
    });
  }

  test("unavailable and fully shorted orders are distinct from an empty day · " + lang,async ({page}) => {
    const writes = await isolate(page,lang);
    await page.goto(path(today) + "&sample=error");
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page.getByText(empty,{exact:true})).toHaveCount(0);
    await page.goto(path(today) + "&sample=short");
    await expect(page.getByRole("tab",{name:es ? "Cosecha":"Harvest"})).toHaveAttribute("aria-selected","true");
    await expect(page.getByText(empty,{exact:true})).toHaveCount(0);
    await expect(page.getByText(es ? "Artículos Extra":"Extra Items",{exact:true})).toBeVisible();
    await page.goto(path(next) + "&sample=extras");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText("Gem lettuce",{exact:true}).first()).toBeVisible();
    await expect(page.getByText(es ? "Artículos Extra":"Extra Items",{exact:true})).toHaveCount(0);
    await page.goto(path(next) + "&sample=invalid");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByText("Gem lettuce",{exact:true})).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}
