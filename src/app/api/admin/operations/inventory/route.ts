import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { StockError } from "@/lib/operations/inventory";
import { saveStock } from "@/lib/operations/inventory-server";
import { previewOnly } from "@/lib/operations/preview";

export async function POST(request: Request) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly()) return NextResponse.json({ error: "Inventory writes are disabled in preview." }, { status: 403 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error:"Reload before trying again." }, { status:403 });
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return NextResponse.json({ error: "Use JSON." }, { status: 415 });
  }
  const input = await request.json().catch(() => null);
  if (!input) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const db = createAdminClient(auth.user?.id);
    const [farm, person] = await Promise.all([
      db.from("farms").select("id").single(),
      db.from("profiles").select("full_name").eq("id", auth.user.id).eq("is_active",true).eq("role","admin").single(),
    ]);
    if (!farm.data?.id || farm.error || !person.data || person.error) {
      return NextResponse.json({ error: "Unable to verify manager and farm." }, { status: 403 });
    }
    const actor = person.data.full_name?.trim() || "Manager " + auth.user.id.slice(0,8);
    const stock = await saveStock(db,farm.data.id,actor,input);
    return NextResponse.json({ stock });
  } catch (e) {
    if (e instanceof StockError) return NextResponse.json({ error: e.message }, { status:e.status });
    return NextResponse.json({ error: "Cannot confirm the count. Refresh before retrying." }, { status:500 });
  }
}
