import { describe, expect, it } from "vitest";
import { attention, crewDesk, deliveryDesk, prioritized, type Drop, type Order, type Shortage } from "@/lib/briefing/alerts";
import { harvestDesk } from "@/lib/briefing/harvest";
import { sampleBriefing } from "@/lib/briefing/sample";
import { buildCrew, type CrewTask } from "@/lib/operations/crew";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import { remainingPicks, toRequests, type Ordered } from "@/lib/planning/requests";
import { example, today, basil } from "../qa/planning-fixture";

const press: Order = { id: "a", delivery_date: today, restaurant_id: "press", restaurants: { name: "PRESS" }, status: "submitted" };
const kitchen: Order = { ...press, id: "b", restaurant_id: "under", restaurants: { name: "Understudy" } };
const logged: Drop = { ...press, id: "log", closed_at: null, status: "logged" };
const shortage: Shortage = { id: "line", order_id: press.id, unit_type: null, quantity_requested: 4, quantity_fulfilled: 1.5,
  availability_items: { items: { name: "Basil", unit_type: "bu,sm" } }, replacement_label: "Mint" };

describe("daily briefing • kitchen handoffs", () => {
  it("counts tickets separately, groups handoffs by date and kitchen and skips inactive orders", () => {
    const desk = deliveryDesk(today, [
      press, press, kitchen, { ...press, id: "event" },
      { ...press, id: "done", delivery_date: "2026-12-27", status: "fulfilled" },
      { ...press, id: "cancelled", status: "cancelled" }, { ...press, id: "draft", status: "draft" },
      { ...press, id: "later", delivery_date: "2026-12-28" },
    ], [logged], [shortage, shortage]);
    expect(desk).toMatchObject({ days: 2, orders: 4 });
    expect(desk.alerts.map(a => a.label)).toEqual(["Awaiting sign-off", "Pack order", "Recorded shortage"]);
    expect(desk.alerts[2].detail).toContain("2.5 bu short of 4 ordered. Replacement recorded · Mint");
  });

  it("never reopens signed deliveries or fulfilled orders, including their recorded shortages", () => {
    for (const closed of [{ ...logged, closed_at: today }, { ...logged, status: "finalized" }]) {
      const desk = deliveryDesk(today, [press, kitchen], [closed], [shortage]);
      expect(desk.alerts.map(a => a.title)).toEqual(["Understudy"]);
    }
    expect(deliveryDesk(today, [{ ...press, status: "fulfilled" }], [], [shortage]).alerts).toEqual([]);
  });

  it("flags a missing delivery record without claiming the delivery was missed", () => {
    const desk = deliveryDesk(today, [
      { ...press, delivery_date: "2026-12-07" }, { ...kitchen, delivery_date: "2026-12-06" },
    ], [], []);
    expect(desk).toMatchObject({ days: 0, orders: 0, alerts: [{ label: "Verify delivery", check: true }] });
    expect(desk.alerts[0].detail).toContain("Check with the kitchen");
  });

  it("puts late flagged handoffs first without changing input or hiding upcoming work", () => {
    const { alerts } = sampleBriefing();
    const backwards = [...alerts].reverse();
    expect(prioritized(backwards, today)).toEqual(alerts);
    expect(backwards).toEqual([...alerts].reverse());
    expect(alerts[0].label).toBe("Awaiting sign-off");
    expect(alerts.filter(a => attention(a, today))).toHaveLength(6);
  });
});

describe("daily briefing • harvest risk", () => {
  it("counts only the outstanding portion of each kitchen line while preserving historical demand", () => {
    const line: Ordered = {
      id: "original", orders: { ...press, event_date: null }, availability_items: { item_id: basil.id },
      quantity_requested: 5, quantity_fulfilled: null, unit_type: "sm", is_shorted: false,
      size_label: null, color_key: null, variety_key: null, menu_section: null,
    };
    const rows = [line, { ...line, id: "added", quantity_requested: 7, pick_credit: 4 },
      { ...line, id: "picked", picked_at: today }, { ...line, id: "packed", packed_at: today },
      { ...line, id: "received", received_at: today }, { ...line, id: "covered", pick_credit: 5 },
      { ...line, id: "short", is_shorted: true, quantity_fulfilled: 3 },
      { ...line, id: "closed", orders: { ...line.orders, restaurant_id: kitchen.restaurant_id } }];
    const remaining = remainingPicks(rows, [{ ...logged, restaurant_id: kitchen.restaurant_id, closed_at: today }]);
    expect(remaining.map(r => [r.id, r.quantity_requested])).toEqual([["original", 5], ["added", 3]]);
    const history = toRequests(rows, [press, kitchen].map(o => ({ id: o.restaurant_id, slug: o.restaurant_id })), [basil], []);
    expect(history.lines).toHaveLength(8);
    expect(history.lines[1].qty).toBe(7);
    expect(history.lines[6]).toMatchObject({ qty: 5, short: 2 });
  });

  it("merges outdoor warnings across packs and keeps weather separate from the projected gap", () => {
    const data = example();
    data.windows.push({ ...data.windows[0], yields: { lg: 42 } });
    const desk = harvestDesk(data);
    expect(desk.incompleteWeather).toBe(true);
    expect(desk.alerts.map(a => a.label)).toEqual(["Possible shortage", "Frost watch"]);
    expect(desk.alerts[0].detail).toContain("Estimated gap of 8 SM");
    expect(desk.alerts[1].detail).toContain("for Basil.");
    data.weather = [];
    expect(harvestDesk(data).alerts).toEqual([desk.alerts[0]]);
    data.windows.forEach(w => { w.site = "greenhouse"; });
    expect(harvestDesk(data).incompleteWeather).toBe(false);
  });

  it("distinguishes an unknown pack supply from a measured gap", () => {
    const unknown = harvestDesk(example()).alerts.find(a => a.label === "Count in field");
    expect(unknown?.detail).toContain("5 LG left to pick");
    expect(unknown?.detail).not.toContain("Estimated gap");
  });
});

describe("daily briefing • field work", () => {
  const plant: PlantingRow = {
    id: "p", crop_name: "Basil", item_id: null, variety: null, status: "planned", category: null,
    planting_stock: null, sow_date: today, transplant_date: "2026-12-27", harvest_start: null, harvest_end: null,
    termination_date: null, days_to_maturity: null, quantity: null, quantity_unit: null,
    location: null, location_place: "farm", location_quadrant: 1, location_rows: "14", notes: null,
  };
  const job: CrewTask = {
    id: "t", title: "Sow basil", type: "sow", due_date: today, status: "open", source: "planting",
    assigned_to: "crew", assignee_ids: null, stage_group_id: null, stage_index: null, item_id: null,
    planting_id: plant.id, planting_step: "sow", generator_key: null, microgreen_crop_id: null,
    microgreen_batch_id: null, completed_at: null, completed_by: null, location_place: "farm",
    location_quadrant: 1, location_rows: "14",
  };
  function overview(tasks: CrewTask[], plants = [plant]) {
    const crew = buildCrew(today, [{ id: "crew", role: "harvester", name: "Alex" }], tasks, plants, []);
    return crewDesk({ crew, plants, tasks });
  }

  it("only shows the next calendar deadline, unless it already has a task or is snoozed", () => {
    expect(overview([])).toMatchObject([{ label: "Calendar deadline", day: today }]);
    expect(overview([], [{ ...plant, status: "planted" }])).toMatchObject([{ title: "Transplant Basil", day: "2026-12-27" }]);
    expect(overview([job])).toMatchObject([{ label: "Planting task", detail: "Alex · Farm · Quadrant 1 · Row 14" }]);
    expect(overview([{ ...job, status: "snoozed" }])).toEqual([]);
    expect(overview([{ ...job, status: "completed" }])).toEqual([]);
  });

  it("includes overdue tasks and excludes tasks after the seven-day horizon", () => {
    const task = { ...job, title: "Check irrigation", type: "maintenance", planting_step: null, planting_id: null };
    const alerts = overview([{ ...task, due_date: "2026-12-15" }, { ...task, id: "later", due_date: "2026-12-28" }], []);
    expect(alerts).toMatchObject([{ area: "Crew", day: "2026-12-15" }]);
    expect(attention(alerts[0], today)).toBe(true);
  });
});
