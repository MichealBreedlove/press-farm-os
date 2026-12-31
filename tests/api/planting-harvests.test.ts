import { describe, expect, it } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";
import { loadPickSources, recordPicks } from "@/lib/planting-calendar/server";
import { addDaysISO, todayPacific } from "@/lib/utils";

const today = todayPacific();

function planting(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    farm_id: "farm-1",
    item_id: "radish",
    crop_name: "Radish",
    variety: null,
    status: "harvesting",
    sow_date: addDaysISO(today, -40),
    transplant_date: null,
    harvest_start: addDaysISO(today, -5),
    harvest_end: addDaysISO(today, 20),
    end_date: null,
    location_place: "farm",
    location_quadrant: 1,
    location_rows: "4-5",
    location: null,
    ...over,
  };
}

function line(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    quantity_requested: 30,
    quantity_fulfilled: null,
    is_shorted: false,
    unit_type: "ea",
    availability_items: { item_id: "radish", items: { unit_type: "ea, lg" } },
    orders: { delivery_date: today },
    ...over,
  };
}

describe("recordPicks", () => {
  it("credits offline and delayed picks to the original day and succession", async () => {
    const prior = addDaysISO(today, -1);
    const sb = makeSupabaseMock({
      plantings: [
        planting("previous", { status: "growing", harvest_end: prior }),
        planting("current", { harvest_start: today }),
      ],
      order_items: [line("offline"), line("delayed", { orders: { delivery_date: prior } })],
      planting_harvests: [],
    });
    await recordPicks(sb as never, ["offline"], true, "worker", prior);
    await recordPicks(sb as never, ["offline"], true, "worker", prior);
    await recordPicks(sb as never, ["delayed"], true, null, "delivery");
    expect(sb._data.planting_harvests).toMatchObject([
      { order_item_id: "offline", planting_id: "previous", harvested_on: prior },
      { order_item_id: "delayed", planting_id: "previous", harvested_on: prior },
    ]);
  });
  it("records a ticked line against the planting in harvest, once", async () => {
    const sb = makeSupabaseMock({ plantings: [planting("p1")], order_items: [line("l1")], planting_harvests: [] });
    await recordPicks(sb as never, ["l1"], true, "user-1");
    await recordPicks(sb as never, ["l1"], true, "user-1");
    expect(sb._data.planting_harvests).toHaveLength(1);
    expect(sb._data.planting_harvests[0]).toMatchObject({
      planting_id: "p1",
      farm_id: "farm-1",
      quantity: 30,
      unit: "ea",
      source: "pick",
      order_item_id: "l1",
      harvested_on: today,
      created_by: "user-1",
    });
  });

  it("records what was filled when the line is short", async () => {
    const sb = makeSupabaseMock({
      plantings: [planting("p1")],
      order_items: [line("l1", { is_shorted: true, quantity_fulfilled: 12 })],
      planting_harvests: [],
    });
    await recordPicks(sb as never, ["l1"], true, null);
    expect(sb._data.planting_harvests[0].quantity).toBe(12);
  });

  it("leaves the result of the atomic uncheck intact, even for a delayed callback", async () => {
    // Migration 126 is covered by order-db-concurrency.py. At this point a
    // credited estimate or a new pick may have replaced the original one.
    const sb = makeSupabaseMock({ planting_harvests: [
      { order_item_id: "l1", source: "pick", field_estimate: true, quantity: 3 },
      { order_item_id: "l2", source: "pick", field_estimate: false, notes: null, quantity: 4 },
      { order_item_id: "l3", source: "pick", field_estimate: null, notes: "Measured at harvest.", quantity: 2 },
    ] });
    await recordPicks(sb as never, ["l1", "l2", "l3", "already-removed"], false, null);
    expect(sb._data.planting_harvests.map(h => h.quantity)).toEqual([3, 4, 2]);
    expect(sb._calls).toHaveLength(0);
  });

  it("records nothing for a crop with no planting in harvest", async () => {
    const sb = makeSupabaseMock({
      plantings: [planting("p1", { status: "growing", harvest_start: addDaysISO(today, 30), harvest_end: addDaysISO(today, 60) })],
      order_items: [line("l1"), line("l2", { availability_items: { item_id: "mint", items: { unit_type: "sm" } } })],
      planting_harvests: [],
    });
    await recordPicks(sb as never, ["l1", "l2"], true, null);
    expect(sb._data.planting_harvests).toHaveLength(0);
  });
});

describe("loadPickSources", () => {
  it("says where a crop is picked, in both languages, and notes a crop with nothing in harvest", async () => {
    const sb = makeSupabaseMock({
      plantings: [
        planting("p1"),
        planting("p2", { item_id: "turnip", crop_name: "Turnip", status: "growing", harvest_start: addDaysISO(today, 30), harvest_end: addDaysISO(today, 60) }),
      ],
    });
    const out = await loadPickSources(sb as never, ["radish", "turnip", "mint"], today);
    expect(out.radish.where).toEqual(["Farm · Quadrant 1 · Rows 4-5"]);
    expect(out.radish.whereEs).toEqual(["Granja · Cuadrante 1 · Hileras 4-5"]);
    expect(out.radish.noneInHarvest).toBe(false);
    expect(out.turnip).toMatchObject({ where: [], noneInHarvest: true });
    expect(out.mint).toBeUndefined();
  });
});
