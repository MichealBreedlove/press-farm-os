import Image from "next/image";
import Link from "next/link";
import { CheckCircle2, Plus } from "lucide-react";
import type { BoardTask, TaskBoard } from "@/lib/tasks/board";
import { TASK_TYPE_ICONS, TASK_TYPE_LABELS } from "@/lib/tasks/constants";
import { localizeTaskDescription, localizeTaskTitle } from "@/lib/tasks/localize";
import { dueStart, groupByDue, windowLabel } from "@/lib/tasks/due";
import { groupWorkday } from "@/lib/tasks/workday";
import { todayPacific, formatDeliveryDate } from "@/lib/utils";
import { ANYONE_LABEL, summarizeWorkload } from "@/lib/tasks/assign";
import { formatLocation } from "@/lib/tasks/location";
import { TaskActionButton } from "./TaskActionButton";
import { TaskManageButtons } from "./TaskManageButtons";
import { CropUnit } from "./CrewToday";

/**
 * Farm task board — what needs doing, what's coming, what was accomplished. Used by the Farm Liaison (/liaison/tasks) and the Receiver
 * (/receiver/tasks). `bilingual` prints the Spanish the farm hands read
 * under each English line, so the receiver can translate for the crew.
 *
 * Read-only by default. `canComplete` adds Finished / Undo; `manageBase` also
 * adds New task, Edit and Delete (the roles in src/lib/tasks/managers.ts).
 */
export function TaskBoardView({
  board,
  today,
  bilingual = false,
  whoHasWhat = false,
  canComplete: finishOnly = false,
  manageBase,
  crew,
}: {
  crew?: {actor:string;preview:boolean};
  board: TaskBoard;
  today: string;
  bilingual?: boolean;
  /** Adds the per-person summary card at the top (Farm Liaison). */
  whoHasWhat?: boolean;
  /** Shows Finished / Undo buttons (Head Farm Hand). Read-only without it. */
  canComplete?: boolean;
  /** This list's address, e.g. "/liaison/tasks" — turns on New / Edit / Delete. */
  manageBase?: string;
}) {
  const canComplete = finishOnly || !!manageBase;
  const workload = whoHasWhat ? summarizeWorkload(board.todo, board.upcoming) : [];
  const queues = groupWorkday(board.todo, today);

  return (
    <div className="space-y-6">
      {manageBase && (
        <Link href={`${manageBase}/new`} className="w-full min-h-[48px] rounded-xl bg-farm-green text-white text-base font-semibold hover:bg-farm-green/90 inline-flex items-center justify-center gap-2">
          <Plus className="w-5 h-5" aria-hidden="true" /> New task
        </Link>
      )}
      <nav aria-label="Task sections" className="grid grid-cols-3 gap-2 rounded-2xl bg-farm-dark p-2 text-white">
        {[
          { href: "#board-todo", count: board.todo.length, label: "Due now", es: "Pendientes" },
          { href: "#board-upcoming", count: board.upcoming.length, label: "Coming up", es: "Próximas" },
          { href: "#board-done", count: board.done.length, label: "Finished", es: "Terminadas" },
        ].map((link) => (
          <a key={link.href} href={link.href} className="min-h-[68px] rounded-xl p-2 text-center hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white">
            <span className="block text-2xl font-bold tabular-nums">{link.count}</span>
            <span className="block text-xs">{link.label}</span>
            {bilingual && <span lang="es" className="block text-xs text-white/80">{link.es}</span>}
          </a>
        ))}
      </nav>
      {whoHasWhat && workload.length > 0 && (
        <section aria-labelledby="board-who" className="card p-4">
          <h2 id="board-who" className="section-eyebrow text-farm-muted mb-2">Who has what</h2>
          <ul className="divide-y divide-farm-dark/5">
            {workload.map((w) => (
              <li key={w.id ?? "anyone"} className="py-2.5 flex items-baseline justify-between gap-3">
                <span className="text-base font-semibold text-farm-dark">{w.name}</span>
                <span className="text-sm text-farm-muted tabular-nums text-right">
                  <span className={w.todo > 0 ? "font-semibold text-farm-dark" : ""}>{w.todo} to do now</span>
                  {" · "}
                  {w.upcoming} coming up
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="board-todo">
        <SectionHeading id="board-todo" label="Needs to be done" count={board.todo.length} />
        {board.todo.length === 0 ? (
          <p className="card p-4 text-sm text-farm-muted">Nothing waiting right now — everything due is finished.</p>
        ) : (
          <div className="space-y-4">
            {[
              { rows: queues.urgent, title: "Urgent · do first", es: "Urgentes · haga primero" },
              { rows: queues.overdue, title: "Other overdue tasks", es: "Otras tareas atrasadas" },
              { rows: queues.due, title: "Remaining tasks", es: "Tareas restantes" },
              { rows: queues.week, title: "Any day this week", es: "Cualquier día de esta semana" },
              { rows: queues.month, title: "By the end of the month", es: "Antes de fin de mes" },
            ].filter((group) => group.rows.length > 0).map((group) => (
              <div key={group.title}>
                <h3 className="text-sm font-bold text-farm-dark mb-2">{group.title} · {group.rows.length}{bilingual && <span lang="es" className="block font-normal text-farm-muted">{group.es}</span>}</h3>
                <ul className="space-y-3">{group.rows.map((t) => <TaskRow key={t.id} task={t} today={today} bilingual={bilingual} canComplete={canComplete} manageBase={manageBase} crew={crew} />)}</ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="board-upcoming">
        <SectionHeading id="board-upcoming" label="Coming up" count={board.upcoming.length} />
        {board.upcoming.length === 0 ? (
          <p className="card p-4 text-sm text-farm-muted">Nothing scheduled yet.</p>
        ) : (
          <div className="space-y-4">
            {groupByDue(board.upcoming).map((g) => (
              <div key={g.key}>
                <h3 className="text-sm font-semibold text-farm-dark mb-2">{windowLabel(g.due) ?? formatDeliveryDate(g.due.due_date)}{bilingual && windowLabel(g.due) && <span lang="es" className="block font-normal text-farm-muted">{windowLabel(g.due, "es")}</span>}</h3>
                <ul className="space-y-3">
                  {g.tasks.map((t) => (
                    <TaskRow key={t.id} task={t} today={today} bilingual={bilingual} canComplete={canComplete} manageBase={manageBase} crew={crew} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="board-done">
        <SectionHeading id="board-done" label="Accomplished" count={board.done.length} />
        {board.done.length === 0 ? (
          <p className="card p-4 text-sm text-farm-muted">Nothing finished in this period yet.</p>
        ) : (
          <ul className="space-y-2">
            {board.done.map((t) => (
              <TaskRow key={t.id} task={t} today={today} bilingual={bilingual} canComplete={canComplete} manageBase={manageBase} crew={crew} done />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SectionHeading({ id, label, count }: { id: string; label: string; count: number }) {
  return (
    <h2 id={id} className="section-eyebrow text-farm-muted mb-2">
      {label}
      {count > 0 && <span className="text-farm-dark"> · {count}</span>}
    </h2>
  );
}

function TaskRow({
  task,
  today,
  bilingual,
  canComplete,
  manageBase,
  done = false,
  crew,
}: {
  crew?: {actor:string;preview:boolean};
  task: BoardTask;
  today: string;
  bilingual: boolean;
  canComplete: boolean;
  manageBase?: string;
  done?: boolean;
}) {
  const en = { title: localizeTaskTitle(task, "en"), description: localizeTaskDescription(task, "en") };
  const es = { title: localizeTaskTitle(task, "es"), description: localizeTaskDescription(task, "es") };
  const overdue = !done && task.due_date < today;
  const location = formatLocation(task);
  const locationEs = formatLocation(task, "es");
  const photos = canComplete && task.crop?.photo && !task.photo_urls.includes(task.crop.photo)
    ? [...task.photo_urls, task.crop.photo] : task.photo_urls;
  const meta = [
    TASK_TYPE_LABELS[task.type],
    task.subject,
    task.stage_index && task.stage_count && task.stage_count > 1
      ? `Step ${task.stage_index} of ${task.stage_count}`
      : null,
    task.due_time?.slice(0, 5),
  ].filter(Boolean);

  return (
    <li id={canComplete ? "crew-task-" + task.id : undefined} tabIndex={canComplete ? -1 : undefined}
      className="card scroll-mt-28 p-4 [overflow-wrap:anywhere] target:ring-2 target:ring-farm-green">
      <div className="flex items-start gap-3">
        {done ? (
          <CheckCircle2 className="w-6 h-6 text-farm-green flex-shrink-0 mt-0.5" aria-label="Finished" />
        ) : (
          <span className="text-xl leading-none mt-0.5 flex-shrink-0" aria-hidden="true">
            {TASK_TYPE_ICONS[task.type]}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-base font-semibold text-farm-dark leading-snug">{en.title}</p>
          {bilingual && es.title !== en.title && (
            <p lang="es" className="text-sm text-pf-master-blue leading-snug mt-0.5">
              {es.title}
            </p>
          )}
          {!done && (
            <div className="mt-2 rounded-lg bg-farm-cream p-2.5 text-sm space-y-1">
              <p><strong>Where{bilingual ? " / Dónde" : ""}:</strong> {location ?? "Location not listed — ask your lead"}
                {bilingual && locationEs !== location && <span lang="es" className="block text-pf-master-blue">{locationEs}</span>}
                {bilingual && !location && <span lang="es" className="block text-pf-master-blue">Lugar no indicado — pregunte al encargado</span>}
              </p>
              <p><strong>Assigned to{bilingual ? " / Asignada a" : ""}:</strong> {task.assignee_names.length > 0 ? task.assignee_names.join(", ") : bilingual ? "Anyone / Cualquiera" : ANYONE_LABEL}</p>
              <p><strong>Due{bilingual ? " / Fecha" : ""}:</strong> {windowLabel(task) ?? formatDeliveryDate(task.due_date)}{bilingual && windowLabel(task) && <span lang="es" className="block text-pf-master-blue">{windowLabel(task, "es")}</span>}</p>
              {canComplete && <CropUnit task={task} lang={bilingual ? "both" : "en"} />}
            </div>
          )}
          <p className="text-xs text-farm-muted mt-1">{meta.join(" · ")}</p>

          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {done ? (
              <span className="badge-green text-[11px] px-2 py-0.5 rounded">
                Finished {task.completed_at ? formatDeliveryDate(todayPacific(new Date(task.completed_at))) : ""}
                {task.completed_by_name ? ` · ${task.completed_by_name}` : ""}
              </span>
            ) : overdue ? (
              <span className="badge-red text-[11px] px-2 py-0.5 rounded">
                Overdue · was due {formatDeliveryDate(task.due_date)}
              </span>
            ) : task.due_date === today ? (
              <span className="badge-gold text-[11px] px-2 py-0.5 rounded">Due today</span>
            ) : null}
            {!done && task.priority === 1 && (
              <span className="badge-red text-[11px] px-2 py-0.5 rounded">Urgent</span>
            )}
          </div>

          {!done && en.description && (
            <div className="mt-3"><p className="font-semibold text-sm">Instructions{bilingual ? " / Instrucciones" : ""}</p><p className="text-base text-farm-dark/90 whitespace-pre-wrap leading-relaxed mt-1">{en.description}</p></div>
          )}
          {!done && bilingual && es.description && es.description !== en.description && (
            <p lang="es" className="text-sm text-pf-master-blue whitespace-pre-wrap leading-relaxed mt-1.5">
              {es.description}
            </p>
          )}

          {!done && photos.length > 0 && (
            <ul className="flex gap-2 overflow-x-auto mt-3">
              {photos.map((url) => (
                <li key={url} className="flex-shrink-0">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open task photo"
                    className="block relative w-28 h-28 rounded-xl overflow-hidden border border-farm-dark/10 bg-farm-cream"
                  >
                    <Image src={url} alt="Task photo" fill sizes="112px" className="object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {canComplete && !crew?.preview && (!crew || !task.is_microgreen) && <TaskActionButton key={crew?.actor}
            crew={crew ? {actor:crew.actor,title:en.title} : undefined} taskId={task.id} action={done ? "reopen" : "complete"} startsOn={dueStart(task)} today={today} bilingual={bilingual} />}
          {manageBase && <TaskManageButtons taskId={task.id} title={en.title} editHref={`${manageBase}/${task.id}/edit`} canDelete={!done} bilingual={bilingual} />}
        </div>
      </div>
    </li>
  );
}
