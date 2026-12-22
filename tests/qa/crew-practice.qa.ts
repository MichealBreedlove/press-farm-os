import { expect, test, type Page } from "@playwright/test";

const fixture = "/tests/qa/crew-practice.html";
async function narrow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
async function mark(page: Page, count: number) {
  const boxes = page.getByRole("checkbox");
  await expect(boxes).toHaveCount(count);
  for (let i = 0; i < count; i++) await boxes.nth(i).check();
  await narrow(page);
}

for (const lang of ["en", "es"]) {
  const es = lang === "es";
  test("personal task jumps and full practice without backend, sync or saved names · " + lang, async ({page}) => {
    page.setDefaultTimeout(8000);
    await page.setViewportSize({width:320,height:760});
    const rejected: string[] = [];
    await page.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.hostname !== "127.0.0.1" || url.pathname.startsWith("/api/")) {
        rejected.push(request.method() + " " + url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(fixture + "?tasks&lang=" + lang);
    const card = page.getByRole("region", {name:es ? "Mi día":"My day"});
    await expect(card).toContainText(es ? "manojo (BU)" : "bunch (BU)");
    await expect(page.getByText(es ? "Otra tarea" : "Another assignment")).toHaveCount(0);
    await card.getByRole("link",{name:es ? /Ver tarea/ : /Open task/}).click();
    await expect(page).toHaveURL(/#crew-task-urgent$/);
    await card.getByRole("link",{name:es ? /Invernadero/ : /Greenhouse/}).click();
    await expect(page).toHaveURL(/#crew-task-shared$/);
    await expect(card.locator('a[href^="/practice"]')).toHaveAttribute("href", "/practice?lang=" + lang);
    await narrow(page);
    await page.goto(fixture + "?lang=" + lang);
    const go = () => page.getByRole("button",{name:es ? /^Continuar/ : /^Continue/});
    await expect(go()).toBeDisabled();
    await page.getByRole("button",{name:es ? /Agregar 2/ : /Add 2/}).click();
    await narrow(page);
    await go().click();
    await mark(page,5);
    await page.getByRole("button",{name:es ? /Aplicar cambio/ : /Apply chef/}).click();
    const topUp = page.locator('input[type="checkbox"]:not(:checked)');
    await expect(topUp).toHaveCount(1);
    await expect(topUp).toHaveAccessibleName(/PRESS.*8 lb.*5 lb.*3 lb/);
    await topUp.click();
    await go().click();
    await page.getByRole("button",{name:es ? /^Disminuir Understudy/ : /^Decrease Understudy/}).click();
    await page.getByRole("button",{name:es ? /^Aumentar PRESS Bar/ : /^Increase PRESS Bar/}).click();
    await expect(page.getByText(es ? /Faltante · 1 lb/ : /Shortage · 1 lb/)).toBeVisible();
    await expect(page.getByText(/Extra · 1 /)).toBeVisible();
    await mark(page,5);
    await go().click();
    await mark(page,4);
    await go().click();
    await mark(page,5);
    const fields = page.getByRole("textbox");
    await expect(fields).toHaveCount(4);
    const firstSign = () => page.getByRole("button",{name:es ? /^Firmar por/ : /^Sign for/}).first();
    await fields.first().fill("  ");
    await expect(firstSign()).toBeDisabled();
    for (let i = 0; i < 4; i++) {
      await fields.first().fill("Sample Person");
      await firstSign().click();
    }
    await expect(page.getByRole("heading", {name:es ? "Práctica terminada" : "Practice complete"})).toBeVisible();
    await narrow(page);
    await page.getByRole("button", {name:es ? "English" : "Español"}).click();
    await expect(page.getByText(/Sample Person/)).toHaveCount(4);
    await page.getByRole("button", {name:es ? "Start over" : "Reiniciar"}).click();
    await expect(page.getByText(/Sample Person/)).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toContain("Sample Person");
    await page.reload();
    await expect(go()).toBeDisabled();
    expect(rejected).toEqual([]);
  });
}
