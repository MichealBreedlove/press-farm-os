import { requireLiaisonPage } from "@/lib/liaison/server";
import { NewTaskView } from "@/components/admin/tasks/NewTaskView";

export const dynamic = "force-dynamic";

export default async function NewTaskPage() {
  await requireLiaisonPage();
  return <NewTaskView basePath="/liaison/tasks" />;
}
