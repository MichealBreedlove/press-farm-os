import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { TaskBoardView } from "@/components/shared/TaskBoardView";
import { loadTaskBoard } from "@/lib/tasks/board";
import { requireReceiverPage } from "@/lib/receiver-page";
import { todayPacific } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * /receiver/tasks — the whole farm task list, each task in English AND the
 * Spanish the farm hands read (the receiver is the crew's translator). Since
 * 2026-12-28 the receiver has the same task access as Micheal: every task,
 * his own and the microgreens included, with create, edit, delete and finish.
 */
export default async function ReceiverTasksPage() {
  await requireReceiverPage();
  const admin = createAdminClient();
  const today = todayPacific();
  const board = await loadTaskBoard(admin, today, { upcomingDays: 30, doneDays: 30 });

  return (
    <main id="main" className="min-h-screen pb-24 bg-farm-cream">
      <EditorialHero
        eyebrow="Receiving"
        title="Farm Tasks"
        subtitle="Everything on the farm task list — English and Spanish"
        flower="green-leaf"
        backHref="/receiver"
      />
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <TaskBoardView board={board} today={today} bilingual whoHasWhat manageBase="/receiver/tasks" />
      </div>
    </main>
  );
}
