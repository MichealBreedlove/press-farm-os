import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { NewTaskView } from "@/components/admin/tasks/NewTaskView";

export const dynamic = "force-dynamic";

export default async function NewTaskPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return <NewTaskView basePath="/admin/tasks" />;
}
