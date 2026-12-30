import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { CalendarHead } from "@/app/admin/crop-plan/CalendarHead";
import { PlantingCalendar } from "@/app/admin/crop-plan/PlantingCalendar";
import type { BoxPlanting } from "@/lib/planter-beds/calendar";
import { DEFAULT_FIELD_LAYOUT, DEFAULT_FROST, growingFromItem, type GreenhouseRule, type PlantingRow } from "@/lib/planting-calendar";

function planting(over: Partial<PlantingRow>): PlantingRow {
  return {
    id: "p", crop_name: "Crop", variety: null, category: "fruit", item_id: null, status: "planned",
    planting_stock: "seeds", sow_date: null, transplant_date: null, harvest_start: null, harvest_end: null,
    termination_date: null, days_to_maturity: null, quantity: null, quantity_unit: null, location: null,
    location_place: "farm", location_quadrant: 1, location_rows: "1", notes: null, ...over,
  };
}

const greenhouseRules: GreenhouseRule[] = [
  { crop: ["tomato"], cells: 50, extra: 0.25, extraCells: 50, days: [42, 63], pots: { inch: 4, day: 28, over: 45 }, warmth: "Heat mat until they come up", note: "Test note." },
];
const tomato = { crop_name: "Tomatoes", location_quadrant: 4, quantity: 54, quantity_unit: "plants", sow_date: "2027-01-11", transplant_date: "2027-03-15", harvest_start: "2027-05-26", harvest_end: "2027-10-31" };

const tomatoes = [
  planting({ ...tomato, id: "sungold", variety: "Sun Gold", location_rows: "8-10" }),
  planting({ ...tomato, id: "newgirl", variety: "New Girl", location_rows: "11-13" }),
  planting({ ...tomato, id: "currant", variety: "Currant", location_rows: "14-16" }),
];

const plantings = [
  ...(new URLSearchParams(window.location.search).has("greenhouse") ? tomatoes : []),
  planting({ id: "radish", crop_name: "Radish", location_rows: "1-2", sow_date: "2027-02-10", harvest_start: "2027-03-10", harvest_end: "2027-04-10", termination_date: "2027-04-12" }),
  planting({ id: "turnip", crop_name: "Turnip", location_rows: "4", status: "planted", sow_date: "2026-12-21", harvest_start: "2027-02-10", harvest_end: "2027-03-20" }),
  planting({ id: "pulled", crop_name: "Lettuce", location_rows: "5", status: "terminated", sow_date: "2026-12-01", harvest_start: "2027-01-05", harvest_end: "2027-02-20", termination_date: "2027-02-20" }),
];

const boxPlanting = (over: Partial<BoxPlanting>): BoxPlanting => ({
  id: "b", box_id: "ST14", item_id: null, name: "Crop", lifecycle: "annual", sow_date: null, planted_date: "2027-04-12", harvest_start: null,
  harvest_end: null, end_date: null, value_amount: 0, seasonal_months: [], status: "planned", notes: null, ...over,
});
const boxCalendar = {
  boxes: ["U1", "U2", "U22", "ST1", "ST14", "ST15", "G1"].map((name, i) => ({ id: name, name, size: name === "U2" ? "Long · 2'6\" × 12'" : "4-ft · 23.5\" × 44\"", sort_order: i })),
  plantings: [
    boxPlanting({ id: "cuke", name: "Cucumber", sow_date: "2027-03-22", harvest_start: "2027-05-24", harvest_end: "2027-07-20", end_date: "2027-07-25" }),
    boxPlanting({ id: "gem", name: "Gem Marigold", planted_date: "2027-04-20", harvest_start: "2027-06-10", harvest_end: "2027-10-20", end_date: "2027-10-25" }),
    boxPlanting({ id: "winter", name: "Marigold", status: "active", planted_date: "2026-11-20", end_date: "2027-03-31" }),
    boxPlanting({ id: "mint", box_id: "ST1", name: "Peruvian Black Mint", lifecycle: "perennial_dormant", status: "active", planted_date: "2026-05-01", end_date: "2026-11-22", seasonal_months: [3, 4, 5, 6, 7, 8, 9, 10, 11] }),
    boxPlanting({ id: "borage", box_id: "U1", name: "Borage", status: "active", planted_date: "2026-01-01", end_date: "2026-11-22" }),
  ],
};

createRoot(document.getElementById("root")!).render(
  <>
  <CalendarHead liveCount={1} />
  <PlantingCalendar
    initialPlantings={plantings} items={new URLSearchParams(location.search).has("sizing") ? [{
      id:"basil", name:"Basil", category:"herbs_leaves", unit_type:"bu", recurring_sow_active:false,
      ...growingFromItem({days_to_maturity:21, sow_method:"direct_seed", harvest_window_days:14, yield_per_row_ft:2, yield_unit:"bu"}),
    }] : []} fieldTasks={[]} plantingTasks={[]} people={[]} rowNotes={[]} orders={[]}
    ordersSpan={{ start: "2026-11-01", end: "2026-12-26" }} seedLots={[]} seedLogs={[]} harvests={[]}
    scheduledSowings={[]} todayIso="2026-12-26" frost={DEFAULT_FROST} layout={DEFAULT_FIELD_LAYOUT} yieldRules={[]}
    greenhouseRules={greenhouseRules} greenhouseRacks={[4, 5, 3].map((trays) => ({ shelves: 2, dark: 1, trays }))} microgreenTrays={{ lit: 2, dark: 1 }} boxCalendar={boxCalendar} locationReady leaveOff={[]}
  />
  </>,
);
