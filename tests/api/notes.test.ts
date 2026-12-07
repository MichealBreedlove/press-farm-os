import { describe, it, expect, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST } = await import("@/app/api/notes/route");
const { POST: MAKE_TASK } = await import("@/app/api/notes/[id]/task/route");

const PHOTO = "https://rxdfjaseilmjvcwamqyk.supabase.co/storage/v1/object/public/item-photos/notes/aphids-1.jpg";
const PLANTING = "44444444-4444-4444-8444-444444444444";

function seed(extra: Record<string, unknown[]> = {}) {
  const sb = makeSupabaseMock({
    profiles: [{ id: "test-admin", role: "admin", is_active: true }],
    farms: [{ id: "farm-1" }],
    farm_notes: [],
    farm_tasks: [],
    ...extra,
  });
  (createAdminClient as any).mockReturnValue(sb);
  (createClient as any).mockResolvedValue(sb);
  return sb;
}

const post = (body: unknown) => POST(new Request("http://test/api/notes", { method: "POST", body: JSON.stringify(body) }));
const makeTask = (id: string, body?: unknown) =>
  MAKE_TASK(new Request(`http://test/api/notes/${id}/task`, { method: "POST", body: body ? JSON.stringify(body) : undefined }), {
    params: Promise.resolve({ id }),
  });

describe("POST /api/notes", () => {
  it("keeps a plain note plain", async () => {
    const sb = seed();
    const res = await post({ text: "  Frost on the north rows this morning  " });
    expect(res.status).toBe(200);
    expect(sb._data.farm_notes[0]).toMatchObject({
      farm_id: "farm-1",
      text: "Frost on the north rows this morning",
      category: "observation",
      planting_id: null,
      photo_urls: [],
    });
    expect(sb._data.farm_notes[0].location_quadrant).toBeUndefined();
  });

  it("keeps a field-walk note with its row, its planting and its pictures — and nothing it should not", async () => {
    const sb = seed();
    await post({
      text: "Aphids on the north end",
      date: "2026-12-07",
      category: "made-up",
      location_place: "farm",
      location_quadrant: 1,
      location_rows: "4",
      planting_id: PLANTING,
      photo_urls: [PHOTO, "https://evil.example/x.jpg", "https://rxdfjaseilmjvcwamqyk.supabase.co/storage/v1/object/public/item-photos/items/catalog.jpg"],
      farm_id: "someone-elses-farm",
    });
    expect(sb._data.farm_notes[0]).toMatchObject({
      farm_id: "farm-1",
      date: "2026-12-07",
      category: "observation",
      location_place: "farm",
      location_quadrant: 1,
      location_rows: "4",
      planting_id: PLANTING,
      photo_urls: [PHOTO],
    });
  });

  it("refuses an empty note and a planting id that is not one", async () => {
    const sb = seed();
    expect((await post({ text: "   " })).status).toBe(400);
    await post({ text: "ok", planting_id: "not-a-uuid" });
    expect(sb._data.farm_notes[0].planting_id).toBeNull();
  });
});

describe("POST /api/notes/[id]/task", () => {
  const note = {
    id: "n1",
    farm_id: "farm-1",
    date: "2026-12-07",
    text: "Aphids on the north end. Spray with soap Thursday morning.",
    location_place: "farm",
    location_quadrant: 1,
    location_rows: "4",
    photo_urls: [PHOTO],
    task_id: null,
  };

  it("makes a task in the same place with the same pictures, for anyone, and remembers it", async () => {
    const sb = seed({ farm_notes: [{ ...note }] });
    const res = await makeTask("n1", { due_date: "2026-12-10" });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(sb._data.farm_tasks).toHaveLength(1);
    expect(sb._data.farm_tasks[0]).toMatchObject({
      farm_id: "farm-1",
      title: "Aphids on the north end",
      description: note.text,
      source: "manual",
      due_date: "2026-12-10",
      location_place: "farm",
      location_quadrant: 1,
      location_rows: "4",
      photo_urls: [PHOTO],
      assignee_ids: [],
    });
    expect(sb._data.farm_notes[0].task_id).toBe(json.task.id);
  });

  it("is made once: a second ask answers with the task it already has", async () => {
    const sb = seed({ farm_notes: [{ ...note }] });
    const first = await (await makeTask("n1")).json();
    const again = await makeTask("n1");
    expect(again.status).toBe(409);
    expect((await again.json()).task_id).toBe(first.task.id);
    expect(sb._data.farm_tasks).toHaveLength(1);
  });

  it("answers 404 for a note that is not there", async () => {
    seed();
    expect((await makeTask("missing")).status).toBe(404);
  });
});
