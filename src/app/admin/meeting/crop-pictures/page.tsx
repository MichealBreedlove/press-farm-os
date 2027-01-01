import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { CROP_PICKS_KEY, CROP_PICTURES_KEY, parseCropPicks, parseCropPictures } from "@/lib/meeting/crop-pictures";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CropPictureSheet } from "./CropPictureSheet";

export const dynamic = "force-dynamic";

/** /admin/meeting/crop-pictures — a picture of each harvested item; the ticked ones print. */
export default async function CropPicturesPage() {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const { data, error } = await createAdminClient().from("farm_settings").select("key, value").in("key", [CROP_PICTURES_KEY, CROP_PICKS_KEY]);
  let list = null;
  try {
    if (error) throw error;
    list = parseCropPictures(data.find((r) => r.key === CROP_PICTURES_KEY)?.value);
  } catch (err) {
    console.error("[meeting/crop-pictures]", err);
  }

  return (
    <main className="min-h-screen pb-24">
      <div className="print-hide mx-auto max-w-5xl px-4 pt-4">
        <Link href="/admin/reports?section=meeting" className="inline-flex min-h-[44px] items-center text-sm text-farm-green">← Meeting documents</Link>
        <h1 className="page-title">Crop pictures</h1>
        {!list && <p role="alert" className="mt-2">The crop list could not be read. Refresh to try again.</p>}
        {list?.length === 0 && <p className="mt-2">There are no crops on this sheet yet.</p>}
      </div>
      {list && list.length > 0 && (
        <CropPictureSheet crops={list} startPicks={parseCropPicks(data?.find((r) => r.key === CROP_PICKS_KEY)?.value, list)} />
      )}
    </main>
  );
}
