import { describe, expect, it } from "vitest";
import { crewDay, cropReference, packLabel } from "@/lib/tasks/crew-day";
import { crewTask, demoDay as today } from "./crew-day-fixture";

describe("personal workday", () => {
  it("keeps the board sequence, shared work and due dates without counting a shared task twice", () => {
    const rows = [
      crewTask("other", { priority: 1, assignee_ids: ["someone-else"] }),
      crewTask("today"),
      crewTask("late", { assignee_ids: ["crew", "another"], due_date: "2026-12-21", priority: 4 }),
      crewTask("urgent", { location_place: "press", priority: 1, assignee_ids: [] }),
      crewTask("next", { due_date: "2026-12-23", assignee_ids: [] }),
      crewTask("later", { due_date: "2026-12-24" }),
    ];
    const day = crewDay(rows, "crew", today);
    expect(day).toMatchObject({ assigned: 2, shared: 1, late: 1, urgent: 1, tomorrow: 1 });
    expect(day.first.id).toBe("urgent");
    expect(day.sites.size).toBe(2);
    expect(day.sites.get("farm")).toMatchObject({ count: 2, first: { id: "late" } });
    expect(crewDay(rows.slice(4), "crew", today).first.id).toBe("next");
    expect(crewDay([rows[0], rows[5]], "crew", today).first).toBeUndefined();
  });
  it("keeps missing locations separate and skips unsafe or unknown crop information", () => {
    expect(crewDay([crewTask("none", {location_place: null})], "crew", today).sites.has(null)).toBe(true);
    const base = "https://rxdfjaseilmjvcwamqyk.supabase.co/storage/v1/object/public/item-photos/items/";
    const good = base + "carrot-327.jpg";
    expect(cropReference({ image_url: good, unit_type: " BU, lbs,bu" })).toEqual({ photo: good, unit: "bu,lbs" });
    for (const image_url of ["https://example.org/a.png", base + "../a.png", base + "a.png?token=x", base + "a.svg"]) {
      expect(cropReference({image_url, unit_type: "toString"})).toEqual({ photo: null, unit: null });
    }
  });
  it("translates pack options only for relevant work, without inventing a pick quantity", () => {
    const task = crewTask("one", { crop: { photo: null, unit: "bu,lbs" } });
    expect(packLabel(task,"es")).toBe("Catálogo · manojo (BU) o libras (LBS)");
    expect(packLabel(task,"en")).toBe("Catalog · bunch (BU) or pounds (LBS)");
    expect(packLabel({ ...task, type: "sow" },"en")).toBeNull();
    expect(packLabel({ ...task, crop: undefined },"es")).toBeNull();
  });
});
