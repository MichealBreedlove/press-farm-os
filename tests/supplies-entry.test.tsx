import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Supplies from "@/app/admin/supplies/Supplies";

const initial = {
  today: "2027-01-01", rangeEnd: "2028-01-01", plan: [],
  inventory: {
    stock: [],
    seeds: Array.from({ length: 150 }, (_, i) => ({
      id: String(i), name: "Basil lot " + i, quantity: 3, unit: "seeds", low: false,
    })),
  },
};

describe("initial supplies view", () => {
  it("renders the editor and lots on Stock counts", () => {
    const html = renderToStaticMarkup(<Supplies initial={initial} practice />);
    expect(html).toContain("Add supply");
    expect(html).toContain("Basil lot 149");
  });

  it("leaves the editor out of Sowings and Order list until opened", () => {
    for (const props of [{ sowings: true }, { orders: true }]) {
      const html = renderToStaticMarkup(<Supplies initial={initial} {...props} practice />);
      expect(html).toContain(props.sowings ? "Sowings by date" : "Supplies to replenish");
      expect(html).not.toContain("Add supply");
      expect(html).not.toContain("Basil lot 149");
    }
  });

  it("keeps the warning when seed counts are unavailable", () => {
    const data = { ...initial, inventory: { ...initial.inventory, seedIssue: true }, plan: null };
    const html = renderToStaticMarkup(<Supplies initial={data} sowings practice />);
    expect(html).toContain("Could not confirm the seed plan");
    expect(html).not.toContain("Sowings by date");
  });
});
