import { requireReceiverPage } from "@/lib/receiver-page";
import { EditTaskView } from "@/components/admin/tasks/EditTaskView";

export const dynamic = "force-dynamic";

export default async function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  await requireReceiverPage();
  const { id } = await params;
  return <EditTaskView id={id} basePath="/receiver/tasks" />;
}
