import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { CropForm } from "@/components/admin/microgreens/CropForm";

// Always read live data. This page only uses the service-role client (no
// cookies), so without this Next's data cache replays the first load —
// a second edit then started from the copy taken before the first one.
export const dynamic = "force-dynamic";

export default async function EditCropPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = createAdminClient();
  const { data: crop } = await (admin as any)
    .from("microgreen_crops").select("*").eq("id", (await params).id).maybeSingle();
  if (!crop) notFound();

  const { data: items } = await (admin as any)
    .from("items").select("id, name").order("name");

  return (
    <main className="pb-24">
      <EditorialHero
        eyebrow="Microgreens / Crops"
        title={crop.name}
        subtitle={crop.variety ?? undefined}
        backHref="/admin/microgreens/crops"
      />
      <div className="px-4 max-w-xl mx-auto">
        <CropForm initial={crop} items={items ?? []} />
      </div>
    </main>
  );
}
