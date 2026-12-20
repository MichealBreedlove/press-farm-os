import { describe, it, expect } from "vitest";
import {
  fetchAvailabilityWithRollover,
  materializeRollover,
  remapInheritedRows,
  planCarryForward,
  diffAvailabilityPayload,
  kitchenAvailabilityPayload,
  kitchenAvailabilityStatus,
  visibleChefAvailability,
} from "@/lib/availability";
import { makeSupabaseMock } from "../helpers/supabase-mock";

/**
 * Regression suite for the 2026-06-10 ordering incident:
 *  - Press's 06-11 list was published with EVERY item unavailable.
 *  - The chef order page hid the unavailable rows, saw "no rows", and rolled
 *    over to 06-08's list — whose availability IDs then failed submit
 *    validation against 06-11.
 *  - materializeRollover could only insert the two rolled-over items that
 *    were ARCHIVED (the rest collided with the unavailable rows), after
 *    which the date looked "published" but the form rendered nothing.
 */

const PRESS = "press-id";

describe("kitchen-specific availability publishing", () => {
  const shared = { limited_qty: "12", cycle_notes: "Press note", available_sizes: "LG", available_colors: "Red", available_varieties: "Sungold", available_units: "lb" };
  const under = { item_id: "tomato", status: "limited", limited_qty: 5, cycle_notes: "Understudy note", available_sizes: "SM", available_colors: "", available_varieties: null, available_units: "ea" };
  it("does not copy a missing kitchen's status or shared fields from Press", () => {
    expect(kitchenAvailabilityStatus(undefined)).toBe("unavailable");
    expect(kitchenAvailabilityPayload("tomato", "unavailable", undefined, shared, new Set())).toEqual({ item_id: "tomato", status: "unavailable", limited_qty: null, cycle_notes: null, available_sizes: null, available_colors: null, available_varieties: null, available_units: null });
  });
  it("preserves a kitchen's saved limit and exact selections on unchanged save, then repeat save", () => {
    const saved = kitchenAvailabilityPayload("tomato", "limited", under, shared, new Set());
    expect(saved).toEqual(under);
    expect(kitchenAvailabilityPayload("tomato", "limited", saved, shared, new Set())).toEqual(under);
  });
  it("updates only the explicitly edited shared field", () => {
    expect(kitchenAvailabilityPayload("tomato", "limited", under, shared, new Set(["cycle_notes"]))).toEqual({ ...under, cycle_notes: "Press note" });
  });
  it("keeps the existing shared quantity edit for limited kitchens only", () => {
    expect(kitchenAvailabilityPayload("tomato", "limited", under, shared, new Set(["limited_qty"])).limited_qty).toBe(12);
    expect(kitchenAvailabilityPayload("tomato", "available", under, shared, new Set(["limited_qty"])).limited_qty).toBeNull();
  });
  it("materializes unavailable rows without displaying them to chefs or touching another kitchen", async () => {
    const source = [availRow({ item_id: "basil", status: "available" }), availRow({ item_id: "pea", status: "unavailable" })];
    const other = availRow({ item_id: "pea", restaurant_id: "understudy", delivery_date: "2026-06-11", status: "limited", limited_qty: 5 });
    const admin = makeSupabaseMock({ availability_items: [other] });
    const materialized = await materializeRollover(admin, source, "2026-06-11");
    expect(materialized).toHaveLength(2);
    expect(visibleChefAvailability(materialized).map(x => x.item_id)).toEqual(["basil"]);
    expect(admin._data.availability_items.find(r => r.restaurant_id === "understudy")).toEqual(other);
    expect(admin._data.availability_items.find(r => r.restaurant_id === PRESS && r.item_id === "pea")?.status).toBe("unavailable");
  });
});

function availRow(over: Record<string, any>) {
  return {
    id: over.id ?? crypto.randomUUID(),
    item_id: over.item_id ?? crypto.randomUUID(),
    restaurant_id: PRESS,
    delivery_date: "2026-06-08",
    status: "available",
    limited_qty: null,
    cycle_notes: null,
    available_sizes: null,
    available_colors: null,
    available_varieties: null,
    available_units: null,
    item: { is_archived: false },
    ...over,
  };
}

describe("fetchAvailabilityWithRollover", () => {
  it("returns direct rows without rollover when the date has visible rows", async () => {
    const supabase = makeSupabaseMock({
      availability_items: [
        availRow({ delivery_date: "2026-06-11", status: "available" }),
        availRow({ delivery_date: "2026-06-08", status: "available" }),
      ],
    });
    const { data, isInherited, sourceDate } = await fetchAvailabilityWithRollover(supabase, {
      deliveryDate: "2026-06-11",
      restaurantId: PRESS,
      hideUnavailable: true,
    });
    expect(isInherited).toBe(false);
    expect(sourceDate).toBe("2026-06-11");
    expect(data).toHaveLength(1);
  });

  it("does NOT roll over when the date is published but everything is unavailable", async () => {
    const supabase = makeSupabaseMock({
      availability_items: [
        availRow({ delivery_date: "2026-06-11", status: "unavailable" }),
        availRow({ delivery_date: "2026-06-11", status: "unavailable" }),
        // Prior date has a real list — must NOT be resurrected.
        availRow({ delivery_date: "2026-06-08", status: "available" }),
      ],
    });
    const { data, isInherited } = await fetchAvailabilityWithRollover(supabase, {
      deliveryDate: "2026-06-11",
      restaurantId: PRESS,
      hideUnavailable: true,
    });
    expect(isInherited).toBe(false);
    expect(data).toHaveLength(0);
  });

  it("rolls over from the most recent prior date when the date has no rows at all", async () => {
    const supabase = makeSupabaseMock({
      availability_items: [
        availRow({ delivery_date: "2026-06-06", status: "available" }),
        availRow({ delivery_date: "2026-06-08", status: "available" }),
        availRow({ delivery_date: "2026-06-08", status: "limited" }),
        availRow({ delivery_date: "2026-06-08", status: "unavailable" }),
      ],
    });
    const { data, isInherited, sourceDate } = await fetchAvailabilityWithRollover(supabase, {
      deliveryDate: "2026-06-11",
      restaurantId: PRESS,
      hideUnavailable: true,
    });
    expect(isInherited).toBe(true);
    expect(sourceDate).toBe("2026-06-08");
    // unavailable filtered, remaining rows remapped to the requested date
    expect(data).toHaveLength(2);
    expect(data.every((r: any) => r.delivery_date === "2026-06-11")).toBe(true);
  });

  it("excludes archived items from rolled-over rows", async () => {
    const supabase = makeSupabaseMock({
      availability_items: [
        availRow({ delivery_date: "2026-06-08", status: "available" }),
        availRow({ delivery_date: "2026-06-08", status: "available", item: { is_archived: true } }),
      ],
    });
    const { data, isInherited } = await fetchAvailabilityWithRollover(supabase, {
      deliveryDate: "2026-06-11",
      restaurantId: PRESS,
      hideUnavailable: true,
    });
    expect(isInherited).toBe(true);
    expect(data).toHaveLength(1);
    expect(data[0].item.is_archived).toBe(false);
  });

  it("scopes rollover to the requested restaurant", async () => {
    const supabase = makeSupabaseMock({
      availability_items: [
        availRow({ delivery_date: "2026-06-09", restaurant_id: "other-id", status: "available" }),
        availRow({ delivery_date: "2026-06-08", status: "available" }),
      ],
    });
    const { sourceDate, data } = await fetchAvailabilityWithRollover(supabase, {
      deliveryDate: "2026-06-11",
      restaurantId: PRESS,
      hideUnavailable: true,
    });
    expect(sourceDate).toBe("2026-06-08");
    expect(data.every((r: any) => r.restaurant_id === PRESS)).toBe(true);
  });
});

describe("materializeRollover", () => {
  it("creates rows for the target date from rolled-over source rows", async () => {
    const supabase = makeSupabaseMock({ availability_items: [] });
    const source = [
      availRow({ item_id: "item-1", status: "available", available_varieties: "Genovese,Thai" }),
      availRow({ item_id: "item-2", status: "limited", limited_qty: 5 }),
    ];
    await materializeRollover(supabase, source, "2026-06-11");
    const rows = supabase._data.availability_items;
    expect(rows).toHaveLength(2);
    expect(rows.every((r: any) => r.delivery_date === "2026-06-11")).toBe(true);
    expect(rows.find((r: any) => r.item_id === "item-2")?.limited_qty).toBe(5);
    // Per-cycle variety override rides the rollover forward like sizes/colors.
    expect(rows.find((r: any) => r.item_id === "item-1")?.available_varieties).toBe("Genovese,Thai");
  });

  it("never materializes archived items", async () => {
    const supabase = makeSupabaseMock({ availability_items: [] });
    const source = [
      availRow({ item_id: "live-item" }),
      availRow({ item_id: "archived-item", item: { is_archived: true } }),
    ];
    await materializeRollover(supabase, source, "2026-06-11");
    const rows = supabase._data.availability_items;
    expect(rows).toHaveLength(1);
    expect(rows[0].item_id).toBe("live-item");
  });

  it("ignores duplicates instead of overwriting existing rows", async () => {
    const supabase = makeSupabaseMock({
      availability_items: [
        availRow({
          item_id: "item-1",
          delivery_date: "2026-06-11",
          status: "unavailable",
        }),
      ],
    });
    await materializeRollover(supabase, [availRow({ item_id: "item-1", status: "available" })], "2026-06-11");
    const rows = supabase._data.availability_items;
    expect(rows).toHaveLength(1);
    // Existing row untouched — ignoreDuplicates, not last-write-wins.
    expect(rows[0].status).toBe("unavailable");
  });
});

/**
 * Regression suite for the 2026-09-03 first-load failure: the order page
 * materialized the rolled-over rows, then "refetched" — but React memoizes
 * identical GETs within a server render, so the refetch replayed the
 * pre-insert result and the form shipped the PRIOR date's ids. Submit then
 * rejected every line ("the availability list changed"). The fix: the
 * materializer hands back rows already carrying the target date's ids.
 */
describe("materializeRollover return value", () => {
  it("returns the source rows rewritten with the target date's real ids", async () => {
    const supabase = makeSupabaseMock({ availability_items: [] });
    const source = [
      availRow({ id: "old-1", item_id: "item-1", _inheritedFrom: "2026-06-08" }),
      availRow({ id: "old-2", item_id: "item-2", _inheritedFrom: "2026-06-08" }),
    ];
    const out = await materializeRollover(supabase, source, "2026-06-11");
    const written = supabase._data.availability_items;
    expect(out).toHaveLength(2);
    for (const row of out) {
      const real = written.find((w: any) => w.item_id === row.item_id);
      expect(real).toBeDefined();
      expect(row.id).toBe(real!.id);
      expect(row.id).not.toMatch(/^old-/);
      expect(row.delivery_date).toBe("2026-06-11");
      expect((row as any)._inheritedFrom).toBeUndefined();
      // Everything else (joined item, per-cycle overrides) survives.
      expect(row.item).toEqual({ is_archived: false });
    }
  });

  it("maps onto rows another request already created (concurrent first loads)", async () => {
    const supabase = makeSupabaseMock({
      availability_items: [
        availRow({ id: "already-there", item_id: "item-1", delivery_date: "2026-06-11", status: "limited" }),
      ],
    });
    const out = await materializeRollover(
      supabase,
      [availRow({ id: "old-1", item_id: "item-1", status: "available" })],
      "2026-06-11",
    );
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("already-there");
  });

  it("returns nothing for archived-only input", async () => {
    const supabase = makeSupabaseMock({ availability_items: [] });
    const out = await materializeRollover(
      supabase,
      [availRow({ item_id: "gone", item: { is_archived: true } })],
      "2026-06-11",
    );
    expect(out).toEqual([]);
  });
});

describe("remapInheritedRows", () => {
  it("swaps ids by item_id and drops rows with no target counterpart", () => {
    const out = remapInheritedRows(
      [
        { id: "old-a", item_id: "a", delivery_date: "2026-06-08", _inheritedFrom: "2026-06-08" } as any,
        { id: "old-b", item_id: "b", delivery_date: "2026-06-08" } as any,
      ],
      [{ id: "new-a", item_id: "a" }],
      "2026-06-11",
    );
    expect(out).toEqual([{ id: "new-a", item_id: "a", delivery_date: "2026-06-11" }]);
  });
});

describe("planCarryForward", () => {
  const row = (delivery_date: string, published_at: string | null = null) => ({
    delivery_date,
    published_at,
  });

  it("copies forward to every later carried-over date", () => {
    const rows = [row("2026-10-08"), row("2026-10-08"), row("2026-10-10"), row("2026-10-12")];
    expect(planCarryForward(rows, "2026-10-05", "2026-10-05")).toEqual({
      carried: ["2026-10-08", "2026-10-10", "2026-10-12"],
      published: [],
    });
  });

  it("switches to changed-items-only from the next date the admin published", () => {
    const rows = [
      row("2026-10-08"),
      row("2026-10-10"),
      row("2026-10-10", "2026-10-04T00:00:00Z"), // one published row marks the date
      row("2026-10-12"), // carried over FROM 10-10, so it follows 10-10's rule
      row("2026-10-15", "2026-10-06T00:00:00Z"),
    ];
    expect(planCarryForward(rows, "2026-10-05", "2026-10-05")).toEqual({
      carried: ["2026-10-08"],
      published: ["2026-10-10", "2026-10-12", "2026-10-15"],
    });
  });

  it("skips past dates and ignores the published date itself", () => {
    const rows = [row("2026-10-01"), row("2026-10-03"), row("2026-10-05"), row("2026-10-08")];
    expect(planCarryForward(rows, "2026-10-01", "2026-10-05")).toEqual({
      carried: ["2026-10-05", "2026-10-08"],
      published: [],
    });
  });

  it("still treats a past published date as the cut-over for later dates", () => {
    const rows = [row("2026-10-03", "2026-10-01T00:00:00Z"), row("2026-10-08")];
    expect(planCarryForward(rows, "2026-10-01", "2026-10-05")).toEqual({
      carried: [],
      published: ["2026-10-08"],
    });
  });

  it("returns nothing when there are no later rows", () => {
    expect(planCarryForward([], "2026-10-05", "2026-10-05")).toEqual({ carried: [], published: [] });
  });
});

describe("diffAvailabilityPayload", () => {
  const base = (over: Record<string, any>) => ({
    item_id: "bouquet",
    status: "available",
    limited_qty: null,
    cycle_notes: null,
    available_sizes: null,
    available_colors: null,
    available_varieties: null,
    available_units: null,
    ...over,
  });

  it("reports items whose status changed", () => {
    expect(
      diffAvailabilityPayload(
        [base({ status: "unavailable" }), base({ item_id: "figs" })],
        [base({}), base({ item_id: "figs" })],
      ),
    ).toEqual(["bouquet"]);
  });

  it("reports changes to limited qty, notes, sizes, colors, varieties and units", () => {
    const cases: Array<Record<string, any>> = [
      { status: "limited", limited_qty: 3 },
      { cycle_notes: "Palm sized" },
      { available_sizes: "" }, // "" = none selected, a real change from null (all)
      { available_colors: "red" },
      { available_varieties: "genovese" },
      { available_units: "sm" },
    ];
    for (const change of cases) {
      expect(diffAvailabilityPayload([base(change)], [base({})])).toEqual(["bouquet"]);
    }
  });

  it("ignores cosmetic differences: blank notes, blank units, missing optional fields", () => {
    expect(
      diffAvailabilityPayload(
        [{ item_id: "bouquet", status: "available", cycle_notes: "  ", available_units: "" }],
        [base({})],
      ),
    ).toEqual([]);
  });

  it("treats an item with no baseline row as changed", () => {
    expect(diffAvailabilityPayload([base({ item_id: "new-item" })], [base({})])).toEqual(["new-item"]);
  });
});

describe("fetchAvailabilityWithRollover — source date", () => {
  it("prefers the latest PUBLISHED date over a later carried-over snapshot", async () => {
    const mk = (date: string, status: string, published_at: string | null) => ({
      id: `${date}-a`,
      item_id: "a",
      restaurant_id: "r1",
      delivery_date: date,
      status,
      published_at,
      item: { is_archived: false },
    });
    const supabase = makeSupabaseMock({
      availability_items: [
        mk("2026-10-03", "unavailable", "2026-10-01T19:10:00Z"),
        // stale snapshot materialized for a future date before the 10/03 publish
        mk("2026-10-05", "available", null),
      ],
    });
    const res = await fetchAvailabilityWithRollover(supabase, {
      deliveryDate: "2026-10-08",
      restaurantId: "r1",
    });
    expect(res.sourceDate).toBe("2026-10-03");
    expect(res.data.map((r) => r.status)).toEqual(["unavailable"]);
  });
});
