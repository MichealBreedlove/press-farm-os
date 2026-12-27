import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { CalendarHead } from "@/app/admin/crop-plan/CalendarHead";
import { PlantingCalendar } from "@/app/admin/crop-plan/PlantingCalendar";
import { DEFAULT_FIELD_LAYOUT, DEFAULT_FROST, type GreenhouseRule, type PlantingRow } from "@/lib/planting-calendar";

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

createRoot(document.getElementById("root")!).render(
  <>
  <CalendarHead liveCount={1} />
  <PlantingCalendar
    initialPlantings={plantings} items={[]} fieldTasks={[]} plantingTasks={[]} people={[]} rowNotes={[]} orders={[]}
    ordersSpan={{ start: "2026-11-01", end: "2026-12-26" }} seedLots={[]} seedLogs={[]} harvests={[]}
    scheduledSowings={[]} todayIso="2026-12-26" frost={DEFAULT_FROST} layout={DEFAULT_FIELD_LAYOUT} yieldRules={[]}
    greenhouseRules={greenhouseRules} greenhouseRacks={[4, 5, 3].map((trays) => ({ shelves: 2, dark: 1, trays }))} microgreenTrays={{ lit: 2, dark: 1 }} locationReady leaveOff={[]}
  />
  </>,
);
