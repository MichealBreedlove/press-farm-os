import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { EditTaskView } from "@/components/admin/tasks/EditTaskView";

export const dynamic = "force-dynamic";

export default async function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { id } = await params;
  return <EditTaskView id={id} basePath="/admin/tasks" />;
}
