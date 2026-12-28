import { requireReceiverPage } from "@/lib/receiver-page";
import { NewTaskView } from "@/components/admin/tasks/NewTaskView";

export const dynamic = "force-dynamic";

export default async function NewTaskPage() {
  await requireReceiverPage();
  return <NewTaskView basePath="/receiver/tasks" />;
}
