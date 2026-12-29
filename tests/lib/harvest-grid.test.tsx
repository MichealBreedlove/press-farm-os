import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HarvestGrid } from "@/app/admin/orders/[date]/HarvestGrid";
import { harvestMatchesSearch, applyHarvestPick, harvestEditableIds, harvestRestaurantPortion, overlayHarvestPicks, isRowHarvested, isRowResolved, type HarvestGridRow } from "@/lib/harvest";

const restaurants = [{ id: "press", name: "PRESS" }, { id: "us", name: "Understudy" }];
const row: HarvestGridRow = {
  itemId: "mint", name: "Mint", unit: "lg", varietyKey: "Chocolate",
  total: 8, qtyByRestaurant: { press: 5, us: 3 },
  lineIds: ["one", "two"], resolvedLineCount: 0,
};

function render(overrides: Partial<React.ComponentProps<typeof HarvestGrid>> = {}) {
  return renderToStaticMarkup(<HarvestGrid restaurants={restaurants}
    categories={[{ key: "herbs_leaves", rows: [row] }]}
    containers={[{ unit: "lg", label: "Large To-Go", count: 8, icon: "" }]}
    sources={{ mint: { where: ["Field A"], noneInHarvest: false } }} {...overrides} />);
}

describe("harvest checklist presentation", () => {
  it("shows the crop total, full kitchen names, allocations, and pick location", () => {
    const html = render();
    expect(html).toContain("Total quantity");
    expect(html).toContain("Pack for each kitchen");
    expect(html).toContain("PRESS");
    expect(html).toContain("Understudy");
    expect(html).toContain(">5<");
    expect(html).toContain(">3<");
    expect(html).toContain(">8<");
    expect(html).toContain("Field A");
    expect(html).toContain("Chocolate");
    expect(html).not.toContain("<button");
  });
  it("keeps one explicit action per row; disables while another save is pending", () => {
    expect(render({ onToggleRow: () => {} })).toContain('aria-label="Mark harvested: Mint - Chocolate, Large to-go"');
    expect(render({ onToggleRow: () => {}, busyRowKey: "different" })).toContain('disabled=""');
  });
  it("reports shortages as accounted for and preserves the complete print list when filtering", () => {
    const html = render({ categories: [{ key: "herbs_leaves", rows: [{ ...row, resolvedLineCount: 2 }] }], openOnly: true, onToggleRow: () => {} });
    expect(html).toContain("No open harvest items.");
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain("Mint");
    expect(html).not.toContain("<button");
    expect(html).toContain("Picked");
  });
  it("localizes the screen and paper controls for Spanish-speaking crew", () => {
    const html = render({ lang: "es", onToggleRow: () => {} });
    expect(html).toContain("Cantidad total");
    expect(html).toContain("Separar por cocina");
    expect(html).toContain("Envase grande");
    expect(html).toContain("Marcar cosechado");
    expect(html).toContain('role="checkbox"');
  });
});

describe("harvest checkbox state", () => {
  it("checks and unchecks open lines without changing recorded shortages or fulfilled orders", () => {
    const mixed = { ...row, lineIds: ["one", "two", "three"], resolvedLineCount: 2,
      lineStates: [{ id: "one", picked: false, shorted: false, editable: true },
        { id: "two", picked: false, shorted: true, editable: true },
        { id: "three", picked: true, shorted: false, editable: false }] };
    expect(harvestEditableIds(mixed)).toEqual(["one"]);
    expect(isRowHarvested(mixed)).toBe(false);
    const checked = applyHarvestPick(mixed, true);
    expect(isRowHarvested(checked)).toBe(true);
    expect(isRowResolved(checked)).toBe(true);
    expect(render({ categories: [{ key: "herbs_leaves", rows: [checked] }], onToggleRow: () => {} })).toContain('aria-checked="true"');
    const unchecked = applyHarvestPick(checked, false);
    expect(unchecked.resolvedLineCount).toBe(2);
    expect(unchecked.lineStates?.[1]).toEqual(mixed.lineStates[1]);
    expect(unchecked.lineStates?.[2]).toEqual(mixed.lineStates[2]);
  });
  it("does not offer a harvest checkbox for an already recorded shortage alone", () => {
    const shortage = { ...row, lineIds: ["one"], resolvedLineCount: 1, lineStates: [{ id: "one", picked: false, shorted: true, editable: true }] };
    expect(isRowResolved(shortage)).toBe(true);
    expect(isRowHarvested(shortage)).toBe(false);
    expect(render({ categories: [{ key: "herbs_leaves", rows: [shortage] }], onToggleRow: () => {} })).not.toContain('role="checkbox"');
  });
});

describe("compact harvest checklist", () => {
  it("lets the crop and each kitchen portion be checked independently", () => {
    const allocated = { ...row, lineStates: [
      { id: "one", restaurantId: "press", picked: false, shorted: false, editable: true },
      { id: "two", restaurantId: "us", picked: false, shorted: false, editable: true },
    ] };
    const press = harvestRestaurantPortion(allocated, "press")!;
    expect(harvestEditableIds(press)).toEqual(["one"]);
    const first = overlayHarvestPicks(allocated, { one: true });
    expect(isRowHarvested(harvestRestaurantPortion(first, "press")!)).toBe(true);
    expect(isRowHarvested(harvestRestaurantPortion(first, "us")!)).toBe(false);
    expect(isRowResolved(first)).toBe(false);
    const html = render({ categories: [{ key: "herbs_leaves", rows: [first] }], onToggleRow: () => {} });
    expect(html).toContain('aria-checked="mixed"');
    expect(html).toContain("Mark not harvested: Mint, PRESS, 5 Large to-go");
    expect(html).toContain("Mark harvested: Mint, Understudy, 3 Large to-go");
    const all = overlayHarvestPicks(first, { two: true });
    expect(isRowResolved(all)).toBe(true);
    expect(isRowHarvested(all)).toBe(true);
    expect(isRowHarvested(overlayHarvestPicks(all, { one: false }))).toBe(false);
  });
});

describe("easy harvest navigation", () => {
  it("finds crop variants, units and locations case-insensitively", () => {
    expect(harvestMatchesSearch(row, "CHOCOLATE mint")).toBe(true);
    expect(harvestMatchesSearch(row, "mint FIELD A", ["Field A"])).toBe(true);
    expect(harvestMatchesSearch(row, "mint field z", ["Field A"])).toBe(false);
    expect(harvestMatchesSearch({ ...row, name: "Cilantro" }, "mint")).toBe(false);
    expect(harvestMatchesSearch({ ...row, name: "Limón" }, "limon")).toBe(true);
  });
  const crop = (name: string) => ({ ...row, itemId: name, name, lineIds: [name], qtyByRestaurant: { press: 8 } });
  it("keeps one A to Z list with no category boxes, and a search box only when the list is long", () => {
    const html = render({ onToggleRow: () => {}, onOpenOnlyChange: () => {}, categories: [
      { key: "herbs_leaves", rows: [crop("Sorrel")] }, { key: "fruit_veg", rows: [crop("Beet")] }] });
    expect(html.indexOf("Beet")).toBeLessThan(html.indexOf("Sorrel"));
    expect(html).toContain("To do");
    expect(html).not.toContain("<h3");
    expect(html).not.toContain('type="search"');
    const long = Array.from({ length: 12 }, (_, i) => crop("Crop " + i));
    expect(render({ categories: [{ key: "herbs_leaves", rows: long }] })).toContain("Search crop or variety");
  });
  it("shows a one-kitchen crop as a single row and prints the tick box first", () => {
    const html = render({ onToggleRow: () => {}, categories: [{ key: "herbs_leaves", rows: [
      { ...crop("Beet"), lineStates: [{ id: "Beet", restaurantId: "press", picked: false, shorted: false, editable: true }] }] }] });
    expect(html.match(/role="checkbox"/g)).toHaveLength(1);
    expect(html).toContain("PRESS");
    const paper = html.slice(html.indexOf("<table"));
    expect(paper.indexOf("Picked")).toBeLessThan(paper.indexOf("Item"));
  });
});
