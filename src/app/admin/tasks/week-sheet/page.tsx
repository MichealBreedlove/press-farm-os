import Link from "next/link";
import { redirect } from "next/navigation";
import { PrintButton } from "@/components/shared/PrintButton";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadTaskBoard, type BoardTask } from "@/lib/tasks/board";
import { localizeTaskTitle } from "@/lib/tasks/localize";
import { formatLocation } from "@/lib/tasks/location";
import { addDaysISO, todayPacific } from "@/lib/utils";

export const dynamic = "force-dynamic";

const dayLabel = (iso: string, locale: string) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

/**
 * /admin/tasks/week-sheet — the week's farm-hand tasks on paper (build 8).
 *
 * One block per day, each task in English with the Spanish under it, where it
 * is, who has it, and a box to tick. It shows what the Farm Hand task list
 * shows: tasks for a farm hand or for anyone, one step at a time, never
 * microgreen work. Nothing is saved from this page.
 */
export default async function WeekSheetPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/");

  const today = todayPacific();
  const board = await loadTaskBoard(admin, today, {
    upcomingDays: 7,
    doneDays: 0,
    hideMicrogreens: true,
    farmHandsOnly: true,
    currentStageOnly: true,
  });

  const days = new Map<string, BoardTask[]>();
  const late = board.todo.filter((t) => t.due_date < today);
  for (const t of [...board.todo.filter((t) => t.due_date >= today), ...board.upcoming]) {
    days.set(t.due_date, [...(days.get(t.due_date) ?? []), t]);
  }
  const blocks: { key: string; en: string; es: string; tasks: BoardTask[] }[] = [
    ...(late.length > 0 ? [{ key: "late", en: "Still to do from earlier", es: "Pendiente de antes", tasks: late }] : []),
    ...Array.from(days.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, tasks]) => ({ key: date, en: dayLabel(date, "en-US"), es: dayLabel(date, "es-MX"), tasks })),
  ];
  const total = blocks.reduce((n, b) => n + b.tasks.length, 0);

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 bg-white min-h-screen print:py-0">
      <div className="print-hide flex items-center justify-between gap-3 mb-4">
        <Link href="/admin/tasks" className="text-sm text-farm-green min-h-[44px] inline-flex items-center">
          ← Tasks
        </Link>
        <PrintButton label="Print the week sheet" />
      </div>

      <header className="border-b border-farm-dark/20 pb-2 mb-4">
        <h1 className="font-display text-2xl text-farm-dark">Week sheet · Hoja de la semana</h1>
        <p className="text-sm text-farm-muted">
          {dayLabel(today, "en-US")} – {dayLabel(addDaysISO(today, 7), "en-US")} · {total} task{total === 1 ? "" : "s"} · tick the box when it is done / marque la casilla al terminar
        </p>
      </header>

      {blocks.length === 0 && <p className="text-sm text-farm-muted py-8">Nothing on the farm-hand list for the next seven days.</p>}

      <div className="space-y-5">
        {blocks.map((block) => (
          <section key={block.key} className="break-inside-avoid">
            <h2 className="text-sm font-semibold text-farm-dark border-b border-farm-dark/10 pb-1 mb-1 capitalize">
              {block.en} <span className="font-normal text-farm-muted">· {block.es}</span>
            </h2>
            <ul>
              {block.tasks.map((t) => {
                const en = localizeTaskTitle(t, "en");
                const es = localizeTaskTitle(t, "es");
                const whereEn = formatLocation(t, "en");
                const whereEs = formatLocation(t, "es");
                return (
                  <li key={t.id} className="flex gap-3 py-2 border-b border-farm-dark/5 break-inside-avoid">
                    <span className="mt-0.5 w-5 h-5 flex-shrink-0 border border-farm-dark/60 rounded-sm" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-farm-dark">
                        {en}
                        {t.stage_index && t.stage_count ? <span className="text-farm-muted"> · step {t.stage_index} of {t.stage_count}</span> : null}
                      </p>
                      {es !== en && <p className="text-sm text-farm-muted">{es}</p>}
                      {(whereEn || t.assignee_names.length > 0 || block.key === "late") && (
                        <p className="text-xs text-farm-green mt-0.5">
                          {[
                            whereEn && whereEs && whereEs !== whereEn ? `${whereEn} / ${whereEs}` : whereEn,
                            t.assignee_names.length > 0 ? t.assignee_names.join(", ") : null,
                            block.key === "late" ? `due ${t.due_date.slice(5).replace("-", "/")}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
