import { describe, it, expect } from "vitest";
import { catalogReview, unusedIds, type ReviewItem, type ReviewSignals } from "@/lib/catalog-review";

const item = (id: string, over: Partial<ReviewItem> = {}): ReviewItem => ({
  id, name: id, category: "herbs_leaves", parent_item_id: null, recurring_sow_active: false, ...over,
});
const signals = (over: Partial<ReviewSignals> = {}): ReviewSignals => ({
  delivered: new Set(), lastOrdered: new Map(), offered: new Set(), planted: new Set(), microgreen: new Set(), ...over,
});

describe("catalogReview", () => {
  it("leaves out anything that was ever delivered", () => {
    const rows = catalogReview([item("a"), item("b")], signals({ delivered: new Set(["a"]) }));
    expect(rows.map((r) => r.id)).toEqual(["b"]);
  });

  it("gives every reason an item may still be in use", () => {
    const rows = catalogReview(
      [
        item("offered"), item("ordered"), item("planted"), item("sow", { recurring_sow_active: true }),
        item("micro", { category: "micros_leaves" }), item("crop"), item("parent"), item("child", { parent_item_id: "parent" }), item("none"),
      ],
      signals({
        offered: new Set(["offered"]), lastOrdered: new Map([["ordered", "2026-11-12"]]),
        planted: new Set(["planted"]), microgreen: new Set(["crop"]),
      }),
    );
    const reasons = Object.fromEntries(rows.map((r) => [r.id, r.reasons.map((x) => x.key)]));
    expect(reasons).toMatchObject({
      offered: ["offered"], ordered: ["ordered"], planted: ["planted"], sow: ["sowing"],
      micro: ["microgreen"], crop: ["microgreen"], parent: ["parent"], child: [], none: [],
    });
    expect(rows.find((r) => r.id === "ordered")!.reasons[0].text).toBe("Ordered, last for Nov 12, 2026");
    expect(unusedIds(rows).sort()).toEqual(["child", "none"]);
  });

  it("sorts by category, then name", () => {
    const rows = catalogReview([item("b", { category: "flowers" }), item("z", { category: "flowers", name: "A" }), item("c", { category: "a" })], signals());
    expect(rows.map((r) => r.id)).toEqual(["c", "z", "b"]);
  });
});
