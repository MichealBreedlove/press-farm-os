import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { listTaskPeople } from "@/lib/tasks/people";
import { NewTaskForm } from "@/components/admin/tasks/NewTaskForm";

/** The new-task page body. The page that renders it does the sign-in check. */
export async function NewTaskView({ basePath }: { basePath: string }) {
  const admin = createAdminClient();
  const { data: items } = await admin
    .from("items")
    .select("id, name")
    .eq("is_archived", false)
    .order("name", { ascending: true });

  const people = await listTaskPeople(admin);

  return (
    <div className="min-h-screen">
      <EditorialHero
        eyebrow="Operations"
        title="New task"
        subtitle="Add a one-off task — not part of a recurring schedule"
        flower="borage-2"
        backHref={basePath}
      />
      <div className="max-w-md mx-auto px-4 py-6">
        <NewTaskForm items={items ?? []} people={people} basePath={basePath} />
      </div>
    </div>
  );
}
