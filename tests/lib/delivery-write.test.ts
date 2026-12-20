import { describe, expect, it } from "vitest";
import { deliveryLocked, extraLineId, isAddedExtra, withDeliveryWrite } from "@/lib/delivery-write";

const FARM = "e352a6d3-8f33-47a9-b057-d69212393409";
const DELIVERY = "76397cec-cfb6-4478-9ae7-3a844aeb3945";
const SUBMISSION = "78a6675d-5a88-421e-8002-db33dabfc4bd";
const DATE = "2026-12-21";
const KEY = "delivery-write:2026-12";

type Lease = { id: string; farm_id: string; key: string; value: null; created_at: string };

// Only the farm lookup, unique (farm_id, key) insert and conditional deletes.
// An awaited delete without .select() returns no rows, like Supabase.
function fakeAdmin() {
  const rows: Lease[] = [];
  function from(table: string) {
    if (table === "farms") {
      return {
        select() { return this; },
        order() { return this; },
        limit() { return this; },
        async maybeSingle() { return { data: { id: FARM }, error: null }; },
      };
    }
    if (table !== "farm_settings") throw new Error("Unexpected table " + table);
    return {
      async insert(row: Omit<Lease, "created_at">) {
        if (rows.some((r) => r.farm_id === row.farm_id && r.key === row.key)) {
          return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        rows.push({ ...row, created_at: new Date().toISOString() });
        return { data: null, error: null };
      },
      delete() {
        const filters: ((r: Lease) => boolean)[] = [];
        function remove() {
          const deleted = rows.filter((r) => filters.every((matches) => matches(r)));
          for (const row of deleted) rows.splice(rows.indexOf(row), 1);
          return deleted.map(({ id }) => ({ id }));
        }
        return {
          eq(key: keyof Lease, value: string) {
            filters.push((row) => row[key] === value);
            return this;
          },
          lt(key: "created_at", cutoff: string) {
            filters.push((row) => Date.parse(row[key]) < Date.parse(cutoff));
            return this;
          },
          async select() { return { data: remove(), error: null }; },
          then(resolve: (result: { data: null; error: null }) => void) {
            remove();
            resolve({ data: null, error: null });
          },
        };
      },
    };
  }
  return { rows, run: <T>(date: string, write: () => Promise<T>) =>
    withDeliveryWrite({ from } as any, date, write) };
}

describe("delivery entry identity and lock state", () => {
  it("reuses the ID only for a retry of the same extra on the same delivery", () => {
    const id = extraLineId(DELIVERY, SUBMISSION);
    expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
    expect(extraLineId(DELIVERY, SUBMISSION)).toBe(id);
    expect(extraLineId(DELIVERY, FARM)).not.toBe(id);
    expect(extraLineId(FARM, SUBMISSION)).not.toBe(id);
    expect(extraLineId(DELIVERY)).not.toBe(extraLineId(DELIVERY));
    expect(isAddedExtra({ id, is_bonus: true })).toBe(true);
    expect(isAddedExtra({ id, is_bonus: false })).toBe(false);
    expect(isAddedExtra({ id, is_bonus: null })).toBe(false);
    expect(isAddedExtra({ id: DELIVERY, is_bonus: true })).toBe(false);
    expect(isAddedExtra({ id: "12bc8f50" + id.slice(8), is_bonus: true })).toBe(false);
    expect(isAddedExtra({ id: id.toUpperCase(), is_bonus: true })).toBe(true);
    expect(isAddedExtra({ is_bonus: true })).toBe(false);
  });

  it("locks a closed or finalized delivery even when only one field indicates it", () => {
    expect(deliveryLocked({ status: "logged", closed_at: null })).toBe(false);
    expect(deliveryLocked({ status: "finalized", closed_at: null })).toBe(true);
    expect(deliveryLocked({ status: "closed", closed_at: null })).toBe(true);
    expect(deliveryLocked({ status: "logged", closed_at: "2026-12-21T14:30:00Z" })).toBe(true);
  });
});

describe("delivery writes", () => {
  it("rejects overlapping writes for the same month and allows a different month", async () => {
    const { rows, run } = fakeAdmin();
    const writes: string[] = [];
    const result = await run(DATE, async () => {
      const owner = rows[0]?.id;
      expect(owner).toBeTruthy();
      expect(rows).toMatchObject([{ farm_id: FARM, key: KEY, value: null }]);
      expect(await run(DATE, async () => writes.push("same day"))).toBeNull();
      expect(await run("2026-12-31", async () => writes.push("month close"))).toBeNull();
      expect(await run("2027-01-01", async () => writes.push("next month"))).toBe(1);
      expect(rows.map((row) => row.id)).toEqual([owner]);
      return writes.push("first");
    });
    expect(result).toBe(2);
    expect(rows).toEqual([]);
    expect(await run(DATE, async () => writes.push("retry"))).toBe(3);
    expect(writes).toEqual(["next month", "first", "retry"]);
    expect(rows).toEqual([]);
  });

  it("releases the lease when a delivery write throws", async () => {
    const { rows, run } = fakeAdmin();
    await expect(run(DATE, async () => { throw new Error("write failed"); })).rejects.toThrow("write failed");
    expect(rows).toEqual([]);
    expect(await run(DATE, async () => "saved")).toBe("saved");
    expect(rows).toEqual([]);
  });

  it("never releases a different owner that replaced an expired lease", async () => {
    const { rows, run } = fakeAdmin();
    await run(DATE, async () => {
      rows[0]!.id = SUBMISSION;
    });
    expect(rows).toMatchObject([{ id: SUBMISSION, key: KEY }]);
    expect(await run(DATE, async () => "unsafe")).toBeNull();
  });

  it("reclaims only the expired month and farm, then retries exactly one write", async () => {
    const { rows, run } = fakeAdmin();
    const expired: Lease = { id: DELIVERY, farm_id: FARM, key: KEY, value: null, created_at: "2000-01-01T00:00:00Z" };
    const otherFarm = { ...expired, id: "other-farm", farm_id: "another" };
    const otherMonth = { ...expired, id: "other-month", key: "delivery-write:2026-11" };
    rows.push(expired, otherFarm, otherMonth);
    let calls = 0;
    expect(await run(DATE, async () => {
      expect(rows).not.toContain(expired);
      expect(rows.filter((r) => r.farm_id === FARM && r.key === KEY)).toHaveLength(1);
      return ++calls;
    })).toBe(1);
    expect(calls).toBe(1);
    expect(rows).toEqual([otherFarm, otherMonth]);
  });
});
