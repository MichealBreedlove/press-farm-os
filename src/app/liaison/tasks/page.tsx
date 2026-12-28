import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { TaskBoardView } from "@/components/shared/TaskBoardView";
import { loadTaskBoard } from "@/lib/tasks/board";
import { requireLiaisonPage } from "@/lib/liaison/server";
import { todayPacific } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** /liaison/tasks — the whole farm task list; the liaison may create, edit, delete and finish tasks. Microgreen tasks are left out, as on the receiver's list. */
export default async function LiaisonTasksPage() {
  await requireLiaisonPage();
  const admin = createAdminClient();
  const today = todayPacific();
  const board = await loadTaskBoard(admin, today, { upcomingDays: 30, doneDays: 30, hideMicrogreens: true, farWindows: true });

  return (
    <main id="main" className="min-h-screen pb-28 bg-farm-cream">
      <EditorialHero
        eyebrow="Farm Liaison"
        title="Farm Tasks"
        subtitle={`${board.todo.length} to do · ${board.upcoming.length} coming up · ${board.done.length} accomplished in the last 30 days`}
        flower="green-leaf"
        backHref="/liaison"
      />
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <TaskBoardView board={board} today={today} whoHasWhat manageBase="/liaison/tasks" />
      </div>
    </main>
  );
}
