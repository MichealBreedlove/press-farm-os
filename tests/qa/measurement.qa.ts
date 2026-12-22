import { expect, test } from "@playwright/test";

for (const es of [false,true]) {
  test("optional harvest measurement " + (es ? "in Spanish" : "in English") + " stays local in preview", async ({ page }) => {
    page.setDefaultTimeout(8000);
    await page.setViewportSize({width:320,height:800});
    const requests: string[] = [];
    await page.route("**/api/**", async route => {
      const req = route.request();
      const url = new URL(req.url());
      requests.push(req.method() + " " + url.pathname);
      if (req.method() !== "GET" || url.pathname !== "/api/harvest/measurement") return route.abort();
      const first = url.searchParams.get("line")?.startsWith("279");
      await route.fulfill({json: {
        id:"pick",version:"1",quantity:first ? 5 : 3,requested:first ? 5 : 3,unit:"lbs",measured:false,preview:true,
        pickedOn:"2027-01-06",event:false,plantingId:"one",sources:[
          {id:"one",label:"Row 1",labelEs:"Hilera 1"},{id:"two",label:"Row 2",labelEs:"Hilera 2"},
        ],
      }});
    });
    await page.goto("/tests/qa/measurement.html" + (es ? "?es":""));
    const article = page.getByRole("article");
    await expect(article.getByRole("checkbox")).toHaveCount(3);
    const initial = await article.getByRole("checkbox").allTextContents();
    await article.getByRole("button",{name:es ? /Cantidad cosechada/ : /Actual harvest/}).click();
    const amount = page.getByLabel(es ? /Cantidad real/ : /Actual amount/);
    const tryIt = page.getByRole("button",{name:es ? "Probar medida":"Try measurement"});
    await expect(amount).toBeVisible();
    await expect(tryIt).toBeDisabled();
    await amount.fill(es ? "4,5":"4.5");
    await expect(tryIt).toBeDisabled();
    await page.getByRole("combobox",{name:es ? /De dónde/ : /Where you picked/}).selectOption("two");
    await tryIt.click();
    await expect(page.getByRole("status")).toContainText("4.5");
    await page.getByRole("combobox",{name:es ? /Porción cosechada/ : /Harvested portion/})
      .selectOption({ label:"2 · Understudy" });
    await expect(page.getByText(es ? /Pedido 3/ : /Ordered 3/)).toBeVisible();
    await expect(amount).toHaveValue("");
    expect(await article.getByRole("checkbox").allTextContents()).toEqual(initial);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(requests).toEqual(["GET /api/harvest/measurement","GET /api/harvest/measurement"]);
  });
}
