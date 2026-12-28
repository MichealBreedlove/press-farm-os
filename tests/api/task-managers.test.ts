import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";
import { addDaysISO, todayPacific } from "@/lib/utils";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST: CREATE } = await import("@/app/api/tasks/route");
const { PATCH, DELETE } = await import("@/app/api/tasks/[id]/route");
const { POST: COMPLETE } = await import("@/app/api/tasks/[id]/complete/route");
const { POST: REOPEN } = await import("@/app/api/tasks/[id]/reopen/route");
const { POST: SNOOZE } = await import("@/app/api/tasks/[id]/snooze/route");
const { POST: CANCEL } = await import("@/app/api/tasks/[id]/cancel/route");
const { POST: MOVE } = await import("@/app/api/tasks/[id]/move/route");
const { POST: STAGES } = await import("@/app/api/tasks/[id]/stages/route");
const { POST: REGENERATE } = await import("@/app/api/tasks/regenerate/route");
const { POST: MINE } = await import("@/app/api/tasks/mine/route");
const { POST: SIGN } = await import("@/app/api/upload/sign/route");

const today = todayPacific();
let sb: ReturnType<typeof makeSupabaseMock>;

function signIn(role: string, active = true) {
  sb = makeSupabaseMock({
    profiles: [
      { id: "test-admin", role, full_name: "Someone", is_active: active },
      { id: "owner", role: "admin", full_name: "Micheal", is_active: true },
    ],
    farms: [{ id: "farm-1" }],
    farm_tasks: [
      { id: "weed", farm_id: "farm-1", title: "Weed", source: "manual", status: "open", due_date: today, assignee_ids: [], stage_group_id: null },
      { id: "tray", farm_id: "farm-1", title: "Sow 1 tray", source: "microgreens-auto", status: "open", due_date: today, assignee_ids: [], stage_group_id: null },
    ],
  });
  vi.mocked(createAdminClient).mockReturnValue(sb as never);
  vi.mocked(createClient).mockResolvedValue(sb as never);
}
const req = (body?: unknown) => new Request("http://test/api", { method: "POST", body: body ? JSON.stringify(body) : undefined });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const task = (id: string) => sb._data.farm_tasks.find((t) => t.id === id)!;
const sign = (folder: string) => SIGN(req({ folder, files: [{ name: "a.jpg", type: "text/plain", size: 1 }] }));

describe.each(["receiver", "liaison"])("%s runs the task list", (role) => {
  beforeEach(() => signIn(role));

  it("creates, edits, snoozes and deletes", async () => {
    const res = await CREATE(req({ title: "Fix the hose", due_date: today }));
    expect(res.status).toBe(200);
    expect(sb._data.farm_tasks).toHaveLength(3);
    expect((await PATCH(req({ title: "Weed row 4" }), ctx("weed"))).status).toBe(200);
    expect(task("weed").title).toBe("Weed row 4");
    expect((await SNOOZE(req({ days: 3 }), ctx("weed"))).status).toBe(200);
    expect(task("weed").due_date).not.toBe(today);
    expect((await DELETE(req(), ctx("weed"))).status).toBe(200);
    expect(task("weed").status).toBe("cancelled");
  });

  it("finishes and undoes any task, microgreens included, under their own name", async () => {
    for (const id of ["weed", "tray"]) {
      expect((await COMPLETE(req(), ctx(id))).status).toBe(200);
      expect(task(id)).toMatchObject({ status: "completed", completed_by: "test-admin" });
      expect((await REOPEN(req(), ctx(id))).status).toBe(200);
      expect(task(id).status).toBe("open");
    }
  });

  it("adds photos to tasks, and nothing else opens up", async () => {
    expect((await sign("tasks")).status).toBe(200);
    expect((await sign("items")).status).toBe(403);
    expect((await sign("notes")).status).toBe(403);
    expect((await REGENERATE()).status).toBe(403);
    expect((await MINE(req({ title: "x" }))).status).toBe(403);
  });
});

describe.each([["chef", true], ["harvester", true], ["head_farmhand", true], ["receiver", false], ["liaison", false]])(
  "%s (active: %s) cannot run the task list",
  (role, active) => {
    it("is refused everywhere but finishing", async () => {
      signIn(role, active);
      const calls = [
        CREATE(req({ title: "x", due_date: today })),
        PATCH(req({ title: "x" }), ctx("weed")),
        DELETE(req(), ctx("weed")),
        CANCEL(req(), ctx("weed")),
        SNOOZE(req({ days: 1 }), ctx("weed")),
        MOVE(req({ direction: "up" }), ctx("weed")),
        STAGES(req({ stages: [{ title: "x", due_date: addDaysISO(today, 1) }] }), ctx("weed")),
        sign("tasks"),
        COMPLETE(req(), ctx("tray")),
      ];
      for (const r of await Promise.all(calls)) expect(r.status).toBe(403);
      expect(task("weed")).toMatchObject({ title: "Weed", status: "open", due_date: today });
    });
  },
);
