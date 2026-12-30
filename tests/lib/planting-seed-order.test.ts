import { describe, it, expect } from "vitest";
import {
  DEFAULT_FIELD_LAYOUT,
  cellsPerTrayFromText,
  onHandText,
  seedNeedFor,
  seedOrderCsv,
  seedOrderList,
  seedUnit,
} from "@/lib/planting-calendar";
import type { PlantingRow, SeedLot } from "@/lib/planting-calendar";

const LAYOUT = DEFAULT_FIELD_LAYOUT;
type Crop = { name: string; seeds_per_row_ft: number | null; seeds_per_cell: number | null };
const RADISH: Crop = { name: "Radish", seeds_per_row_ft: 24, seeds_per_cell: null };
const LETTUCE: Crop = { name: "Lettuce", seeds_per_row_ft: null, seeds_per_cell: 1 };
const CROPS = new Map<string, Crop>([
  ["radish", RADISH],
  ["lettuce", LETTUCE],
  ["turnip", { name: "Turnip", seeds_per_row_ft: null, seeds_per_cell: null }],
]);
const RANGE = { start: "2026-12-07", end: "2027-12-06" };

const row = (over: Partial<PlantingRow> & { id: string }): PlantingRow => ({
  crop_name: "Radish",
  variety: null,
  category: "roots",
  item_id: "radish",
  status: "planned",
  planting_stock: "seeds",
  sow_date: "2026-12-21",
  transplant_date: null,
  harvest_start: "2027-01-18",
  harvest_end: "2027-02-01",
  termination_date: null,
  days_to_maturity: 28,
  quantity: null,
  quantity_unit: null,
  bed_feet: 5,
  location: null,
  location_place: "farm",
  location_quadrant: 1,
  location_rows: "4-5",
  notes: null,
  ...over,
});

const lot = (over: Partial<SeedLot> & { id: string }): SeedLot => ({
  itemId: "radish",
  variety: "Cherry Belle",
  onHand: 500,
  unit: "seeds",
  status: "active",
  packedForYear: 2026,
  ...over,
});

const trayLettuce = (over: Partial<PlantingRow> & { id: string }) =>
  row({
    crop_name: "Lettuce",
    variety: "Salanova",
    item_id: "lettuce",
    planting_stock: "transplants",
    sow_date: "2027-01-05",
    transplant_date: "2027-02-02",
    location_quadrant: 3,
    location_rows: "5-6",
    bed_feet: null,
    ...over,
  });

describe("seed a planting takes", () => {
  it("a direct sowing: feet of row times the crop's seeds per foot", () => {
    expect(seedNeedFor(row({ id: "a" }), RADISH, LAYOUT)).toEqual({ seeds: 240, reason: null });
    // No feet entered: both rows whole, 25 ft each.
    expect(seedNeedFor(row({ id: "b", bed_feet: null }), RADISH, LAYOUT)).toEqual({ seeds: 1200, reason: null });
  });

  it("a tray start: cells times the crop's seeds per cell", () => {
    expect(seedNeedFor(trayLettuce({ id: "a", quantity: 250, quantity_unit: "plants" }), LETTUCE, LAYOUT)).toEqual({ seeds: 250, reason: null });
    expect(seedNeedFor(trayLettuce({ id: "b", quantity: 2, quantity_unit: "trays", notes: "128-cell trays, about 250 plants." }), LETTUCE, LAYOUT)).toEqual({
      seeds: 256,
      reason: null,
    });
    expect(seedNeedFor(trayLettuce({ id: "c", quantity: 2, quantity_unit: "trays" }), { ...LETTUCE, seeds_per_cell: 2.5 }, LAYOUT)).toEqual({
      seeds: null,
      reason: "no plant count on the planting",
    });
  });

  it("says why when it cannot be worked out", () => {
    expect(seedNeedFor(row({ id: "a" }), null, LAYOUT).reason).toBe("no catalog item");
    expect(seedNeedFor(row({ id: "a" }), { seeds_per_row_ft: null, seeds_per_cell: 3 }, LAYOUT).reason).toBe("no seeds per foot on the crop");
    expect(seedNeedFor(trayLettuce({ id: "a", quantity: 250, quantity_unit: "plants" }), RADISH, LAYOUT).reason).toBe("no seeds per cell on the crop");
    expect(seedNeedFor(row({ id: "a", bed_feet: null, location_quadrant: null, location_rows: null }), RADISH, LAYOUT).reason).toBe(
      "no feet of row on the planting",
    );
  });

  it("reads the tray size out of the notes", () => {
    expect(cellsPerTrayFromText("128-cell trays, about 250 plants.")).toBe(128);
    expect(cellsPerTrayFromText("50 cell trays")).toBe(50);
    expect(cellsPerTrayFromText("Sow in a 72cell tray")).toBe(72);
    expect(cellsPerTrayFromText("2 trays")).toBeNull();
    expect(cellsPerTrayFromText(null)).toBeNull();
  });

  it("treats packet and packets, lb and lbs as one unit", () => {
    expect(seedUnit("Packet")).toBe("packets");
    expect(seedUnit("lbs")).toBe("lb");
    expect(seedUnit("cups")).toBe("cups");
    expect(seedUnit("oz")).toBe("oz");
    expect(seedUnit("")).toBe("units");
  });
});

describe("the seed order", () => {
  it("uses one reservation for a variety with irregular spacing", () => {
    const lines = seedOrderList(
      [row({ id: "a", variety: "Cherry   Belle" }), row({ id: "b", variety: "CHERRY Belle" })],
      CROPS, [lot({ id: "l1", onHand: 480 })], LAYOUT, RANGE,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ onHandSeeds: 480, seedsNeeded: 480, toOrder: 0 });
  });

  it("adds up the planned sowings of a crop and variety and sets them against seed counted in seeds", () => {
    const plantings = [
      row({ id: "a", variety: "Cherry Belle" }),
      row({ id: "b", variety: "cherry belle ", sow_date: "2027-01-04" }),
      row({ id: "c", variety: "Easter Egg", sow_date: "2027-01-18" }),
    ];
    const lines = seedOrderList(plantings, CROPS, [lot({ id: "l1", onHand: 300 }), lot({ id: "l2", variety: "French Breakfast" })], LAYOUT, RANGE);
    expect(lines.map((l) => [l.crop, l.variety, l.plantingIds.length, l.earliestSow, l.seedsNeeded, l.toOrder])).toEqual([
      ["Radish", "Cherry Belle", 2, "2026-12-21", 480, 180],
      ["Radish", "Easter Egg", 1, "2027-01-18", 240, 240],
    ]);
    expect(lines[0]!.onHand).toEqual([{ unit: "seeds", amount: 300, lots: 1 }]);
    expect(lines[0]!.otherVarieties).toBe(1);
    expect(lines[1]!.onHand).toEqual([]);
  });

  it("orders nothing when there is enough", () => {
    const lines = seedOrderList([row({ id: "a", variety: "Cherry Belle" })], CROPS, [lot({ id: "l1", onHand: 1000 })], LAYOUT, RANGE);
    expect(lines[0]!.toOrder).toBe(0);
  });

  it("does not compare seed counted in ounces or packets — it shows both and leaves the call to the farm", () => {
    const lots = [lot({ id: "l1", unit: "oz", onHand: 7.7 }), lot({ id: "l2", unit: "packet", onHand: 2 }), lot({ id: "l3", unit: "packets", onHand: 1 })];
    const line = seedOrderList([row({ id: "a", variety: "Cherry Belle" })], CROPS, lots, LAYOUT, RANGE)[0]!;
    expect(line.seedsNeeded).toBe(240);
    expect(line.toOrder).toBeNull();
    expect(line.onHand).toEqual([
      { unit: "oz", amount: 7.7, lots: 1 },
      { unit: "packets", amount: 3, lots: 2 },
    ]);
    expect(onHandText(line.onHand)).toBe("7.7 oz + 3 packets");
  });

  it("a planting with no variety can be sown from any lot of the crop", () => {
    const lots = [lot({ id: "l1", onHand: 100 }), lot({ id: "l2", variety: "French Breakfast", onHand: 100 })];
    const line = seedOrderList([row({ id: "a" })], CROPS, lots, LAYOUT, RANGE)[0]!;
    expect(line.onHand).toEqual([{ unit: "seeds", amount: 200, lots: 2 }]);
    expect(line.toOrder).toBe(40);
    expect(line.otherVarieties).toBe(0);
  });

  it("leaves out what is already sown, bought in as plants, cancelled, or sown outside the dates", () => {
    const plantings = [
      row({ id: "sown", status: "planted" }),
      row({ id: "plugs", sow_date: null, transplant_date: "2027-01-10", planting_stock: "plugs" }),
      row({ id: "gone", status: "cancelled" }),
      row({ id: "later", sow_date: "2028-03-01" }),
      row({ id: "before", sow_date: "2026-11-01" }),
    ];
    expect(seedOrderList(plantings, CROPS, [], LAYOUT, RANGE)).toEqual([]);
  });

  it("ignores lots that are used up, discarded or empty", () => {
    const lots = [lot({ id: "l1", status: "exhausted" }), lot({ id: "l2", status: "discarded" }), lot({ id: "l3", onHand: 0 })];
    const line = seedOrderList([row({ id: "a", variety: "Cherry Belle" })], CROPS, lots, LAYOUT, RANGE)[0]!;
    expect(line.onHand).toEqual([]);
    expect(line.toOrder).toBe(240);
    // A lot marked low still has seed in it.
    const low = seedOrderList([row({ id: "a", variety: "Cherry Belle" })], CROPS, [lot({ id: "l4", status: "low", onHand: 100 })], LAYOUT, RANGE)[0]!;
    expect(low.toOrder).toBe(140);
  });

  it("names the plantings it could not work out, and why", () => {
    const plantings = [
      row({ id: "a", crop_name: "Turnip", item_id: "turnip" }),
      row({ id: "b", crop_name: "Fioretto", item_id: null, sow_date: "2027-01-10" }),
      trayLettuce({ id: "c", quantity: 2, quantity_unit: "trays" }),
    ];
    const lines = seedOrderList(plantings, CROPS, [], LAYOUT, RANGE);
    expect(lines.map((l) => [l.crop, l.seedsNeeded, l.toOrder, l.uncounted.map((u) => u.reason)])).toEqual([
      ["Turnip", 0, null, ["no seeds per foot on the crop"]],
      ["Lettuce", 0, null, ["no plant count on the planting"]],
      ["Fioretto", 0, null, ["no catalog item"]],
    ]);
  });

  it("writes the list as CSV", () => {
    const lines = seedOrderList(
      [row({ id: "a", variety: "Cherry Belle" }), row({ id: "b", crop_name: "Turnip", item_id: "turnip", sow_date: "2027-01-10" })],
      CROPS,
      [lot({ id: "l1", unit: "oz", onHand: 7.7 })],
      LAYOUT,
      RANGE,
    );
    expect(seedOrderCsv(lines).split("\r\n")).toEqual([
      "Crop,Variety,First sowing,Plantings,Seeds needed,Not worked out,On hand,Seeds to order",
      "Radish,Cherry Belle,2026-12-21,1,240,,7.7 oz,compare by hand",
      "Turnip,,2027-01-10,1,,1 (no seeds per foot on the crop),none,compare by hand",
    ]);
  });
});

describe("lots kept by weight", () => {
  it("counts a lot in seeds only when seeds-in-each-unit is known", async () => {
    const { lotSeeds } = await import("@/lib/planting-calendar");
    expect(lotSeeds({ onHand: 1500, unit: "seeds" })).toBe(1500);
    expect(lotSeeds({ onHand: 12, unit: "g", seedsPerUnit: 90 })).toBe(1080);
    expect(lotSeeds({ onHand: 12, unit: "g", seedsPerUnit: null })).toBeNull();
    expect(lotSeeds({ onHand: 2, unit: "packets" })).toBeNull();
  });
});
