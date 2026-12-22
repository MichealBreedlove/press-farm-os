import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
import { previewOnly } from "@/lib/operations/preview";
import { costKey, costMonths, parseAllocation, type Allocation } from "@/lib/operations/costs";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const conflict = () => fail("This allocation changed. Refresh to see the latest costs.", 409);

export async function POST(request: Request) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly()) return fail("Use the trial in preview.", 403);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail("Expected JSON.", 415);
  const body = await request.json().catch(() => null);
  const { itemId, month, version } = body ?? {};
  const allocation = parseAllocation(body?.allocation);
  if (typeof itemId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(itemId) ||
      !costMonths(todayPacific()).includes(month) || !allocation ||
      !(version === null || (typeof version === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(version) && Number.isFinite(Date.parse(version))))) {
    return fail("Check the crop, month, costs and area.", 400);
  }
  try {
    return await save(auth.user.id, itemId, month, version, allocation);
  } catch {
    return fail("Could not confirm the save. Refresh to verify.", 503);
  }
}

async function save(actor: string, itemId: string, month: string, version: string | null, allocation: Allocation) {
  const db = createAdminClient() as any;
  const [farm, manager] = await Promise.all([
    db.from("farms").select("id").single(),
    db.from("profiles").select("id").eq("id", actor).eq("role", "admin").eq("is_active", true).single(),
  ]);
  if (manager.error || !manager.data?.id) return fail("Active manager required.", 403);
  if (farm.error || !farm.data?.id) return fail("Could not verify the farm.", 503);
  const farmId = farm.data.id;
  const item = await db.from("items").select("id").eq("farm_id", farmId).eq("id", itemId).maybeSingle();
  if (item.error) return fail("Could not verify the crop.", 503);
  if (!item.data) return fail("Crop is unavailable.", 404);
  const value = JSON.stringify({ ...allocation, updatedBy: actor });
  const key = costKey(month, itemId);
  // First save uses UNIQUE(farm_id,key). Edits must match the timestamp that
  // came from the last read. Never replace another manager's unseen changes.
  const settings = db.from("farm_settings");
  const write = version === null
    ? settings.insert({ farm_id: farmId, key, value })
    : settings.update({ value }).eq("farm_id", farmId).eq("key", key).eq("updated_at", version);
  const result = await write.select("updated_at").maybeSingle();
  if (result.error?.code === "23505" || (!result.error && !result.data)) return conflict();
  if (result.error || !result.data?.updated_at) return fail("Could not confirm the save. Refresh to verify.", 503);
  return NextResponse.json({ version: result.data.updated_at });
}
