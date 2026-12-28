import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/receiver-page", () => ({ requireReceiverPage: vi.fn() }));
vi.mock("@/lib/liaison/server", () => ({ requireLiaisonPage: vi.fn() }));
vi.mock("@/lib/tasks/queries", () => ({ listTodayTasks: vi.fn(), listUpcomingTasks: vi.fn(), listCompletedTasks: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const queries = await import("@/lib/tasks/queries");
const { makeSupabaseMock } = await import("../../helpers/supabase-mock");
const { default: ReceiverTasks } = await import("@/app/receiver/tasks/page");
const { default: LiaisonTasks } = await import("@/app/liaison/tasks/page");
const { renderToStaticMarkup } = await import("react-dom/server");
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), redirect: vi.fn() }));

const task = (id: string, title: string, source: string, people: string[] = []) => ({
  id, title, source, type: "custom", status: "open", due_date: "2026-12-28", priority: 2,
  assignee_ids: people, photo_urls: [], stage_group_id: null, item_id: null, microgreen_crop_id: null,
});

beforeEach(() => {
  vi.mocked(createAdminClient).mockReturnValue(makeSupabaseMock({
    farms: [{ id: "farm-1" }],
    profiles: [{ id: "owner", role: "admin", full_name: "Micheal", is_active: true }],
  }) as never);
  vi.mocked(queries.listTodayTasks).mockResolvedValue([
    task("a", "Owner job", "manual", ["owner"]), task("b", "Anyone job", "manual"), task("c", "Tray job", "microgreens-auto"),
  ] as never);
  vi.mocked(queries.listUpcomingTasks).mockResolvedValue([]);
  vi.mocked(queries.listCompletedTasks).mockResolvedValue([]);
});

describe.each([["receiver", ReceiverTasks], ["liaison", LiaisonTasks]])("%s task list", (_name, Page) => {
  it("shows the owner's and anyone's tasks, not microgreens", async () => {
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain("Owner job");
    expect(html).toContain("Anyone job");
    expect(html).not.toContain("Tray job");
  });
});
