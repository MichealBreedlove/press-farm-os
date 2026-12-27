import { describe, expect, it, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST } = await import("@/app/api/meeting/crop-pictures/route");

const LIST = JSON.stringify([
  { id: "a", name: "Alyssum", part: "Flowers", group: "Flowers", photo: "/assets/pressfarm/items/a.jpg", credit: "Someone", close: "Not this one" },
  { id: "b", name: "Borage", part: "Flowers", group: "Flowers", photo: null },
]);

function seed(role = "admin", value = LIST) {
  const sb = makeSupabaseMock({
    profiles: [{ id: "test-admin", role, is_active: true }],
    farm_settings: [{ farm_id: "farm-1", key: "crop_pictures", value }],
  });
  (createAdminClient as any).mockReturnValue(sb);
  (createClient as any).mockResolvedValue(sb);
  return sb;
}
const post = (body: unknown) => POST(new Request("http://test/api/meeting/crop-pictures", { method: "POST", body: JSON.stringify(body) }));
const saved = (sb: any, key: string) => JSON.parse(sb._data.farm_settings.filter((r: any) => r.key === key).at(-1).value);

describe("POST /api/meeting/crop-pictures", () => {
  it("saves the ticks beside the list, without touching it", async () => {
    const sb = seed();
    expect((await post({ picks: { on: ["b", "nope"], no: ["a"] } })).status).toBe(200);
    expect(saved(sb, "crop_picture_picks")).toEqual({ on: ["b"], no: ["a"] });
    expect(saved(sb, "crop_pictures")).toEqual(JSON.parse(LIST));
  });
  it("swaps a picture and drops the old one's credit", async () => {
    const sb = seed();
    const url = "https://rxdfjaseilmjvcwamqyk.supabase.co/storage/v1/object/public/item-photos/notes/mine.jpg";
    expect((await post({ photo: { id: "a", url } })).status).toBe(200);
    expect(saved(sb, "crop_pictures")[0]).toEqual({ id: "a", name: "Alyssum", part: "Flowers", group: "Flowers", photo: url });
  });
  it("refuses other sites' pictures, unknown crops, damaged lists and chefs", async () => {
    seed();
    expect((await post({ photo: { id: "a", url: "https://evil.example/x.jpg" } })).status).toBe(400);
    expect((await post({ photo: { id: "zzz", url: "/assets/pressfarm/items/a.jpg" } })).status).toBe(404);
    expect((await post({})).status).toBe(400);
    seed("admin", "{oops");
    expect((await post({ picks: { on: [], no: [] } })).status).toBe(500);
    seed("chef");
    expect((await post({ picks: { on: [], no: [] } })).status).toBe(403);
  });
});
