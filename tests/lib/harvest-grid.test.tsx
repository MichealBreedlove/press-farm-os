import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HarvestGrid } from "@/app/admin/orders/[date]/HarvestGrid";
import type { HarvestGridRow } from "@/lib/harvest";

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
    expect(render({ onToggleRow: () => {} })).toContain('aria-label="Mark picked: Mint - Chocolate, Large to-go"');
    expect(render({ onToggleRow: () => {}, busyRowKey: "different" })).toContain('disabled=""');
  });
  it("reports shortages as accounted for and preserves the complete print list when filtering", () => {
    const html = render({ categories: [{ key: "herbs_leaves", rows: [{ ...row, resolvedLineCount: 2 }] }], openOnly: true, onToggleRow: () => {} });
    expect(html).toContain("No open harvest items.");
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain("recorded shortages");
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
  });
});
