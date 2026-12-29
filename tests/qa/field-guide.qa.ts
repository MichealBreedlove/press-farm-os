import { expect, test } from "@playwright/test";

for (const width of [320,1280]) {
  test("measure a quadrant, browse independent Corn Field rows and reset at "+width,async({page})=>{
    const unexpected:string[]=[];
    page.on("pageerror",e=>unexpected.push(e.message));
    page.on("request",r=>{
      if (r.method()!=="GET" || new URL(r.url()).pathname.startsWith("/api/")) unexpected.push(r.url());
    });
    await page.setViewportSize({width,height:840});
    await page.goto("/tests/qa/phase-8.html?view=field");
    const feet=page.getByLabel("Feet per row in Q3");
    const rows=page.getByLabel("Row count in Q3");
    const review=page.getByRole("button",{name:"Review measurements"});
    await expect(feet).toHaveValue("");
    await feet.fill("25");
    await rows.fill("2");
    await expect(review).toBeDisabled();
    await rows.fill("4");
    await review.click();
    await expect(page.getByText("Review 160 ft of regular rows")).toBeVisible();
    await page.getByRole("button",{name:"Save measurements"}).click();
    await expect(page.getByText(/Practice measurements saved/)).toBeVisible();
    const regular=page.getByRole("button",{name:/^Q3 row 1 · Golden Frills Mustard/});
    const corn=page.getByRole("button",{name:/^Q3 Corn Field row 1 · Corn/});
    await expect(regular).toContainText("10 ft booked");
    await regular.click();
    await expect(page.getByRole("region",{name:"Q3 row 1 bookings"})).toContainText("10 ft");
    await corn.click();
    await expect(page.getByRole("region",{name:"Q3 Corn Field row 1 bookings"})).toContainText("Whole row");
    await expect(regular).toHaveAttribute("aria-expanded","false");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await page.getByLabel("Find a crop or row").fill("basil");
    await expect(corn).toHaveCount(0);
    await expect(page.getByRole("button",{name:/^Q3 row 3 · Next/})).toBeVisible();
    await page.getByLabel("Map date").fill("2027-01-22");
    await expect(page.getByRole("button",{name:"Q3 row 3 · Basil"})).toBeVisible();
    await page.reload();
    await expect(feet).toHaveValue("");
    expect(unexpected).toEqual([]);
  });
}
