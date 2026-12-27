import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlantingList } from "@/app/admin/crop-plan/PlantingList";
import type { PlantingRow } from "@/lib/planting-calendar";

const row = (id: string, crop_name: string): PlantingRow => ({
  id, crop_name, variety: null, category: null, item_id: null, status: "planned", planting_stock: null,
  sow_date: "2027-02-10", transplant_date: null, harvest_start: null, harvest_end: null, termination_date: null, days_to_maturity: null,
  quantity: null, quantity_unit: null, location: null, location_place: "farm", location_quadrant: 1, location_rows: "1", notes: null,
});

/** The rows of the list that reach paper. */
function onPaper(leaveOff: string[] | null) {
  const html = renderToStaticMarkup(
    <PlantingList plantings={[row("a", "Radish"), row("b", "Tomato"), row("c", "Cherry tomato")]} todayIso="2026-12-26" yields={new Map([["a", "≈ 600 radishes"]])} filtered={false} leaveOff={leaveOff} onOpen={() => {}} onMoved={() => {}} />,
  );
  const rows = html.split("<li ").slice(1);
  expect(rows).toHaveLength(3); // all of them stay on screen
  return { html, crops: rows.filter((r) => !/^class="[^"]*print-hide/.test(r)).map((r) => /Radish|Cherry tomato|Tomato/.exec(r)![0]).sort() };
}

describe("the planting list on paper", () => {
  it("prints every row when no crop is kept off", () => {
    expect(onPaper([]).crops).toEqual(["Cherry tomato", "Radish", "Tomato"]);
  });
  it("leaves out the crops on the keep-off list, and counts what prints", () => {
    const { html, crops } = onPaper(["tomato", "-cherry"]);
    expect(crops).toEqual(["Cherry tomato", "Radish"]);
    expect(html).toContain("Planting plan · 2 plantings");
    expect(html).toContain("1 planting stays off the printout");
  });
  it("prints nothing when the list could not be read", () => {
    const { html, crops } = onPaper(null);
    expect(crops).toEqual([]);
    expect(html).toContain("Printing is off");
  });
});
