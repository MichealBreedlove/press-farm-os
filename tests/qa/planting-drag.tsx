import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { PlantingCalendar } from "@/app/admin/crop-plan/PlantingCalendar";
import { DEFAULT_FIELD_LAYOUT, DEFAULT_FROST, type PlantingRow } from "@/lib/planting-calendar";

function planting(over: Partial<PlantingRow>): PlantingRow {
  return {
    id: "p", crop_name: "Crop", variety: null, category: "fruit", item_id: null, status: "planned",
    planting_stock: "seeds", sow_date: null, transplant_date: null, harvest_start: null, harvest_end: null,
    termination_date: null, days_to_maturity: null, quantity: null, quantity_unit: null, location: null,
    location_place: "farm", location_quadrant: 1, location_rows: "1", notes: null, ...over,
  };
}

const plantings = [
  planting({ id: "radish", crop_name: "Radish", location_rows: "1-2", sow_date: "2027-02-10", harvest_start: "2027-03-10", harvest_end: "2027-04-10", termination_date: "2027-04-12" }),
  planting({ id: "turnip", crop_name: "Turnip", location_rows: "4", status: "planted", sow_date: "2026-12-21", harvest_start: "2027-02-10", harvest_end: "2027-03-20" }),
  planting({ id: "pulled", crop_name: "Lettuce", location_rows: "5", status: "terminated", sow_date: "2026-12-01", harvest_start: "2027-01-05", harvest_end: "2027-02-20", termination_date: "2027-02-20" }),
];

createRoot(document.getElementById("root")!).render(
  <PlantingCalendar
    initialPlantings={plantings} items={[]} fieldTasks={[]} plantingTasks={[]} people={[]} rowNotes={[]} orders={[]}
    ordersSpan={{ start: "2026-11-01", end: "2026-12-26" }} seedLots={[]} seedLogs={[]} harvests={[]}
    scheduledSowings={[]} todayIso="2026-12-26" frost={DEFAULT_FROST} layout={DEFAULT_FIELD_LAYOUT} yieldRules={[]} locationReady leaveOff={[]}
  />,
);
