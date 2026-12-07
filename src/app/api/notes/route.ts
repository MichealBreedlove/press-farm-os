import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeLocation } from "@/lib/tasks/location";
import { sanitizeNotePhotoUrls } from "@/lib/tasks/photos";
import { todayPacific } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES = ["observation", "season_update", "task", "harvest_note", "general"];

/**
 * GET /api/notes — List all farm notes (admin only)
 */
export async function GET() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("farm_notes")
    .select("*")
    .order("date", { ascending: false })
    .limit(500);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}

/**
 * POST /api/notes — Create a farm note (admin only).
 *
 * A note taken on the field walk also says where (`location_place` /
 * `location_quadrant` / `location_rows`), may be about one planting
 * (`planting_id`) and may carry pictures (`photo_urls`, uploaded through
 * /api/upload/sign with folder "notes").
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const { date, text, category } = body ?? {};

  if (typeof text !== "string" || !text.trim()) {
    return NextResponse.json({ error: "text is required" }, { status: 400 });
  }
  const where = sanitizeLocation(body);
  const hasPlace = !!(where.location_place || where.location_quadrant || where.location_rows);

  const admin = createAdminClient();
  const { data: farms } = await admin.from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id;
  if (!farmId) return NextResponse.json({ error: "No farm found" }, { status: 500 });

  const { data, error } = await admin.from("farm_notes").insert({
    farm_id: farmId,
    date: typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayPacific(),
    text: text.trim().slice(0, 4000),
    category: CATEGORIES.includes(category) ? category : "observation",
    ...(hasPlace ? where : {}),
    planting_id: typeof body.planting_id === "string" && UUID.test(body.planting_id) ? body.planting_id : null,
    photo_urls: sanitizeNotePhotoUrls(body.photo_urls),
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}
