import { requireLiaisonPage } from "@/lib/liaison/server";
import { EditTaskView } from "@/components/admin/tasks/EditTaskView";

export const dynamic = "force-dynamic";

export default async function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  await requireLiaisonPage();
  const { id } = await params;
  return <EditTaskView id={id} basePath="/liaison/tasks" />;
}
