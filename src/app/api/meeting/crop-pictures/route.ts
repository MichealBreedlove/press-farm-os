import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { CROP_PICKS_KEY, CROP_PICTURES_KEY, cleanCropPicks, isSheetPhoto, parseCropPictures } from "@/lib/meeting/crop-pictures";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/meeting/crop-pictures — `{ picks: { on, no } }` saves what is
 * ticked; `{ photo: { id, url } }` puts another picture on one crop.
 */
export async function POST(request: Request) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const admin = createAdminClient();
  const { data: row, error } = await admin.from("farm_settings").select("farm_id, value").eq("key", CROP_PICTURES_KEY).maybeSingle();
  let list;
  try {
    if (error) throw error;
    list = parseCropPictures(row?.value);
  } catch (err) {
    console.error("[crop-pictures] list unreadable:", err);
    return NextResponse.json({ error: "The crop list could not be read" }, { status: 500 });
  }
  if (!row || list.length === 0) return NextResponse.json({ error: "There is no crop list yet" }, { status: 404 });

  const save = async (key: string, value: string) => {
    const { error: failed } = await admin.from("farm_settings").upsert({ farm_id: row.farm_id, key, value }, { onConflict: "farm_id,key" });
    if (!failed) return NextResponse.json({ success: true });
    console.error("[crop-pictures] save failed:", key, failed);
    return NextResponse.json({ error: "That could not be saved" }, { status: 500 });
  };

  if (body?.picks) {
    const picks = cleanCropPicks(body.picks, list);
    if (!picks) return NextResponse.json({ error: "picks needs on and no" }, { status: 400 });
    return save(CROP_PICKS_KEY, JSON.stringify(picks));
  }
  if (body?.photo) {
    const { id, url } = body.photo;
    if (!list.some((c) => c.id === id)) return NextResponse.json({ error: "That crop is not on the list" }, { status: 404 });
    if (!isSheetPhoto(url)) return NextResponse.json({ error: "That picture is not on this site" }, { status: 400 });
    // The credit and the "close match" note belonged to the old picture.
    const next = list.map((c) => (c.id === id ? { ...c, photo: url, credit: undefined, close: undefined } : c));
    return save(CROP_PICTURES_KEY, JSON.stringify(next));
  }
  return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
}
