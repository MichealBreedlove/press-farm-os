import {test,expect} from "@playwright/test";
for(const width of [375,768,1280]){
  test(`four-kitchen harvest layout at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:800});
    await page.goto("/tests/qa/");
    await expect(page.getByText("Practice only — fictional orders")).toBeVisible();
    await page.getByRole("button",{name:"Start harvesting"}).click();
    await expect(page.locator("article")).toHaveCount(30);
    await expect(page.getByRole("checkbox",{name:/Mark harvested: Sungold tomatoes, PRESS,/})).toBeVisible();
    const pageWidth=await page.evaluate(()=>({actual:document.documentElement.scrollWidth,viewport:innerWidth}));
    expect(pageWidth.actual).toBeLessThanOrEqual(pageWidth.viewport+1);
    await page.getByRole("button",{name:"ES",exact:true}).click();
    await expect(page.getByRole("searchbox",{name:"Buscar cultivo o variedad"})).toBeVisible();
    await page.getByRole("button",{name:"EN",exact:true}).click();
    await page.getByRole("searchbox").fill("Sungold");
    await expect(page.locator("article")).toHaveCount(1);
    const press=page.getByRole("checkbox",{name:/Mark harvested: Sungold tomatoes, PRESS,/});
    await press.click();
    await expect(page.getByRole("checkbox",{name:/Mark not harvested: Sungold tomatoes, PRESS,/})).toHaveAttribute("aria-checked","true");
    await expect(page.getByRole("checkbox",{name:/Mark harvested: Sungold tomatoes, Understudy,/})).toHaveAttribute("aria-checked","false");
    await page.getByRole("checkbox",{name:/Mark not harvested: Sungold tomatoes, PRESS,/}).click();
    await expect(press).toHaveAttribute("aria-checked","false");
  });
}
test("120 portions, shortage, extra and four independent sign-offs; no API calls",async({page})=>{
  const writes:string[]=[];
  page.on("request",req=>{if(req.method()!=="GET"||new URL(req.url()).pathname.startsWith("/api/"))writes.push(req.url())});
  await page.setViewportSize({width:375,height:812});
  await page.goto("/tests/qa/");
  await page.getByRole("button",{name:"Start harvesting"}).click();
  await page.getByRole("checkbox",{name:/PRESS: 2 lbs short/}).check();
  await page.getByRole("checkbox",{name:/PRESS Bar: add 3 extra/}).check();
  const send=page.getByRole("button",{name:"Practice sending to receiving"});
  await expect(send).toBeDisabled();
  const articles=page.locator("article");
  for(let i=0;i<30;i++)await articles.nth(i).getByRole("checkbox").first().click();
  await expect(page.getByText("120 / 120 portions accounted for")).toBeVisible();
  await send.click();
  await expect(page.getByText("2 LBS short",{exact:true})).toBeVisible();
  for(const name of ["PRESS","Understudy","PRESS Bar","Events"]){
    const checks = name === "PRESS Bar" ? 31 : 30;
    await page.getByRole("button",{name:new RegExp("^"+name+"\\s*"+checks+" to verify$","i")}).click();
    if(name==="PRESS Bar")await expect(page.getByText("3 BU extra",{exact:true})).toBeVisible();
    const verify=page.locator('label input[type="checkbox"]:visible');
    // The first label is the filter. The bar has one separately verified extra.
    await expect(verify).toHaveCount(checks + 1);
    for(let i=1;i<=checks;i++)await verify.nth(i).check();
    await page.getByRole("button",{name:"Practice close out"}).click();
    await expect(page.getByRole("button",{name:"Signed off",exact:true})).toBeDisabled();
  }
  await expect(page.getByText("Practice complete — all four kitchens signed off.")).toBeVisible();
  expect(writes).toEqual([]);
});
