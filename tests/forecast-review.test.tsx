import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ForecastPage from "@/app/admin/forecast-review/page";
import ForecastSample from "@/app/about/phase-10/ForecastSample";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fieldReview } from "@/lib/forecast-review/field";
import { kitchenReview } from "@/lib/forecast-review/demand";
import { exampleReview, exampleRecords, item, request, restaurants, today } from "@/lib/forecast-review/example";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path:string) => { throw Error(path); } }));

describe("field forecast review", () => {
  it("reconstructs each forecast from earlier finished plantings only", () => {
    const { fields, picks } = exampleRecords();
    const crop = fieldReview(today,[item],fields,picks).crops[0];
    expect(crop).toMatchObject({ tested:5, count:8, learned:2, catalog:3, useMeasured:true, chosen:2 });
    expect(crop.next[0]).toMatchObject({ remaining:16, reference:26, picked:4 });
    const latest = crop.replay[0];
    expect(crop.replay.slice(-3).every(p => p.predicted === null)).toBe(true);
    picks[7].quantity = 500;
    const changed = fieldReview(today,[item],fields,picks).crops[0];
    expect(changed.replay[0].predicted).toBe(latest.predicted);
    expect(changed.replay[0].actual).toBe(500);
    expect(changed.useMeasured).toBe(false);
  });

  it("retains a better catalog estimate and counts repeat picks once per finished planting", () => {
    const { fields, picks } = exampleRecords();
    const split = { ...picks[0], id:"second", quantity:7 };
    picks[0].quantity = 10;
    const crop = fieldReview(today,[{ ...item, yield_per_row_ft:2 }],fields,[...picks,split,split]).crops[0];
    expect(crop.count).toBe(8);
    expect(crop.replay.at(-1)?.actual).toBe(17);
    expect(crop.useMeasured).toBe(false);
  });

  it("rejects checkmarks, mixed packs, cuts before harvest and missing measured lengths", () => {
    const { fields, picks } = exampleRecords();
    picks[0].source = "pick";
    picks[1].field_estimate = true;
    picks[2].harvested_on = "2020-01-01";
    picks.push({ ...picks[3], id:"other-unit", unit:"lb" });
    fields[4].bed_feet = null;
    fields[5].location_place = "Other";
    fields[6].harvest_size = "baby";
    fields[7].variety = "Purple";
    fields[8].status = "planned";
    const review = fieldReview(today,[item],fields,picks);
    expect(review.excluded).toEqual({ records:3, units:1, details:1, planned:1 });
    expect(review.crops).toHaveLength(3);
    expect(review.crops.every(c => c.learned === null && !c.next.length)).toBe(true);
  });

  it("never scores an overlapping planting as prior evidence or borrows a different unit", () => {
    const { fields, picks } = exampleRecords();
    fields[0].termination_date = fields[3].harvest_start;
    picks[5].unit = "lb";
    const review = fieldReview(today,[item],fields,picks);
    const pounds = review.crops.find(c => c.unit === "lb");
    expect(pounds).toMatchObject({ count:1, catalog:null, chosen:null });
    const bunches = review.crops.find(c => c.unit === "bu")!;
    expect(bunches.replay.find(r => r.start === fields[3].harvest_start)?.predicted).toBeNull();
  });
});

describe("independent kitchen forecasts", () => {
  it("preserves multiple chef submissions, ignores duplicate IDs and adds events exactly once", () => {
    const { orders, events } = exampleRecords();
    const [a,b] = kitchenReview(today,[item],restaurants,[...orders,orders.at(-1)!,orders.at(-2)!],events);
    expect(a.rows[0].weeks[0]).toMatchObject({ ordered:8, events:2, extra:4, total:12, confidence:"Higher confidence" });
    expect(b.rows[0].weeks[0]).toMatchObject({ ordered:7, extra:0, total:7 });
    expect(b.rows[0].weeks[1].total).toBe(5);
    expect(a.rows[0].weeks[0].days).toEqual([[today,6],["2026-08-04",2]]);
  });

  it("does not turn single-week repeats, cancelled orders, or past events into ongoing demand", () => {
    const lines = [request("one","a","2026-08-01",2), request("two","a","2026-08-01",4),
      request("party","a","2026-07-31",100),request("later","a",today,3)];
    lines[3].orders.status = "cancelled";
    const [press] = kitchenReview(today,[item],restaurants,lines,[{ order_item_id:"party" }]);
    expect(press.rows[0]).toMatchObject({ active:1, past:[0,0,0,0,0,0,0,6] });
    expect(press.rows[0].weeks[0]).toMatchObject({ ordered:0, total:0, confidence:"Orders only" });
  });

  it("preserves variants and units, and pauses estimates for an incomplete kitchen only", () => {
    const { orders, events } = exampleRecords();
    const base = request("lb","a",today,4);
    orders.push({ ...base, unit_type:"lb" }, { ...base,id:"baby",size_label:"Baby" },
      { ...base,id:"ambiguous",unit_type:null });
    const [a,b] = kitchenReview(today,[{ ...item,unit_type:"bu,lb" }],restaurants,orders,events);
    expect(a.skipped).toBe(1);
    expect(a.rows).toHaveLength(3);
    expect(a.rows.every(r => r.weeks[0].extra===0)).toBe(true);
    expect(b.rows[0].weeks[1].total).toBe(5);
  });

  it("reports a missing kitchen without substituting a different account", () => {
    const [a,b] = kitchenReview(today,[item],[restaurants[0],{id:"b",slug:"press-bar"}],[],[]);
    expect(a.available).toBe(true);
    expect(b.available).toBe(false);
  });
});

describe("manager access and preview", () => {
  it("denies non-managers and inactive managers before loading farm records", async () => {
    for (const data of [{ role:"harvester", is_active:true },{ role:"admin", is_active:false }]) {
      const q: any = { select:() => q, eq:() => q, single:() => ({ data }) };
      vi.mocked(createClient).mockResolvedValue({ auth:{getUser:() => ({data:{user:{id:"a"}}})},from:() => q } as any);
      await expect(ForecastPage()).rejects.toThrow("/order");
    }
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("renders the fictional example without live links or raw pick notes", () => {
    const html = renderToStaticMarkup(<ForecastSample />);
    expect(html).toContain("Using measured yield");
    expect(html).toContain("20 BU estimated");
    expect(html).not.toContain("/admin/");
    expect(JSON.stringify(exampleReview())).not.toContain("quantity_requested");
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
