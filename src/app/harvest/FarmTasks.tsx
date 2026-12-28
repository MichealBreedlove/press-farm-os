"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CrewToday, CropUnit } from "@/components/shared/CrewToday";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Check, MapPin, RotateCcw, X } from "lucide-react";
import { cn, todayPacific } from "@/lib/utils";
import { groupWorkday, needsEarlyConfirmation, taskActionOutcome } from "@/lib/tasks/workday";
import { addDaysISO } from "@/lib/utils";
import { TASK_TYPE_ICONS } from "@/lib/tasks/constants";
import { localizeTaskDescription, localizeTaskTitle } from "@/lib/tasks/localize";
import { isForPerson } from "@/lib/tasks/assign";
import { dueStart, groupByDue, windowLabel } from "@/lib/tasks/due";
import { formatLocation } from "@/lib/tasks/location";
import { HARVEST_STRINGS, formatHarvestDate, type HarvestLang } from "@/lib/i18n/harvest";
import type { BoardTask } from "@/lib/tasks/board";

/** A farm task as the portal sees it — shared shape, see src/lib/tasks/board.ts. */
export type FarmHandTask = BoardTask;

interface Props {
  lang: HarvestLang;
  today: string; // Pacific YYYY-MM-DD
  todayTasks: FarmHandTask[];
  upcomingTasks: FarmHandTask[];
  doneTasks: FarmHandTask[];
  /** The signed-in person — "My tasks" = assigned to them, or to anyone. */
  meId: string;
  preview?: boolean;
}

/**
 * Farm-hand task list — the Tasks tab of /harvest. Every open farm task
 * (what's due now, what's coming up) with its photos, in English or
 * Spanish; one big button marks a task finished, "Undo" on the finished
 * list takes it back. Creating / editing tasks stays on /admin/tasks.
 */
export function FarmTasks({ lang, today, todayTasks, upcomingTasks, doneTasks, meId, preview=false }: Props) {
  const t = HARVEST_STRINGS[lang];
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const saving = useRef(false);
  const [notice, setNotice] = useState<"saved" | "reopened" | "refresh" | null>(null);
  // A slow save can finish after a newer list arrived. Only hide cards on
  // the exact list the person acted on. Fresh server data wins immediately.
  const list = useMemo(
    () => ({ today, meId, todayTasks, upcomingTasks, doneTasks }),
    [today, meId, todayTasks, upcomingTasks, doneTasks],
  );
  const [changes, setChanges] = useState<{
    list: typeof list;
    done: Set<string>;
    reopened: Set<string>;
  } | null>(null);
  const current = changes?.list === list ? changes : null;
  const [error, setError] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);

  // The list changes during the day (Micheal adds tasks) — refresh when the
  // phone comes back to the page so it's never stale.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  async function act(id: string, action: "complete" | "reopen") {
    if (saving.current || preview) return;
    saving.current = true;
    setBusyId(id);
    setError(false);
    setNotice(null);
    try {
      const res = await fetch(`/api/tasks/${id}/${action}`, { method: "POST" });
      const body = res.ok ? await res.json().catch(() => null) : null;
      const outcome = taskActionOutcome(action, res.status, body?.task?.status);
      if (outcome === "error") throw new Error();
      if (outcome === "saved") {
        setChanges((previous) => {
          const sameList = previous?.list === list ? previous : null;
          const done = new Set(sameList?.done);
          const reopened = new Set(sameList?.reopened);
          if (action === "complete") done.add(id);
          else reopened.add(id);
          return { list, done, reopened };
        });
        setNotice(action === "complete" ? "saved" : "reopened");
      } else setNotice("refresh");
      router.refresh();
    } catch {
      setError(true);
    } finally {
      saving.current = false;
      setBusyId(null);
    }
  }

  // "My tasks" (default): mine + the ones for anyone. "Everyone's" shows the
  // whole farm, each card naming who it belongs to.
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const inScope = (x: FarmHandTask) =>
    scope === "all" || isForPerson(x.assignee_ids, meId);
  const openToday = todayTasks.filter((x) => !current?.done.has(x.id) && inScope(x));
  const openUpcoming = upcomingTasks.filter((x) => !current?.done.has(x.id) && inScope(x));
  const done = doneTasks.filter((x) => !current?.reopened.has(x.id));
  const queues = groupWorkday(openToday, today);
  const mineCount = todayTasks.filter((x) => !current?.done.has(x.id) && isForPerson(x.assignee_ids, meId)).length;
  const allCount = todayTasks.filter((x) => !current?.done.has(x.id)).length;

  const tomorrow = addDaysISO(today, 1);
  const dateHeading = (d: string) =>
    d === tomorrow ? `${t.taskTomorrow} · ${formatHarvestDate(d, lang)}` : formatHarvestDate(d, lang);

  const cardProps = { lang, today, busyId:preview ? "preview" : busyId, onPhoto: setLightbox };

  return (
    <div className="space-y-7">
      <CrewToday rows={[...openToday,...openUpcoming]} today={today} me={meId} lang={lang} />
      <div className="grid grid-cols-2 gap-2" role="group" aria-label={t.taskShowing}>
        {(["mine", "all"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setScope(key)}
            aria-pressed={scope === key}
            className={cn(
              "min-h-[48px] rounded-xl border text-sm font-semibold transition-colors",
              scope === key
                ? "bg-farm-dark text-white border-farm-dark"
                : "bg-white text-farm-dark/80 border-farm-dark/10 hover:border-farm-dark/30",
            )}
          >
            {key === "mine" ? t.taskMine : t.taskEveryone} · {key === "mine" ? mineCount : allCount}
          </button>
        ))}
      </div>

      <nav aria-label={t.taskStartHere} className="grid grid-cols-3 gap-2 rounded-2xl bg-farm-dark p-2 text-white">
        {[
          { href: "#tasks-today", n: openToday.length, label: t.taskDueNow },
          { href: "#tasks-upcoming", n: openUpcoming.length, label: t.tasksUpcoming },
          { href: "#tasks-done", n: done.length, label: t.taskTeamFinished },
        ].map((item) => (
          <a key={item.href} href={item.href} className="min-h-[68px] p-2 text-center rounded-xl hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white">
            <span className="block text-2xl font-bold tabular-nums">{item.n}</span>
            <span className="block text-xs leading-tight text-white/90">{item.label}</span>
          </a>
        ))}
      </nav>
      {notice && <p role="status" className="card px-3 py-3 text-sm font-medium text-farm-dark">{notice === "saved" ? t.taskSaved : notice === "reopened" ? t.taskReopened : t.taskListChanged}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {t.taskSaveFailed}
        </p>
      )}

      <section aria-labelledby="tasks-today">
        <h2 id="tasks-today" className="text-xs font-bold uppercase tracking-wider text-farm-muted mb-2">
          {t.tasksToday}
          {openToday.length > 0 && <span className="text-farm-dark"> · {openToday.length}</span>}
        </h2>
        {openToday.length === 0 ? (
          <div className="text-center py-8">
            <Image src="/assets/pressfarm/flowers/pea-flower.png" alt="" aria-hidden="true" width={96} height={96} sizes="80px" className="mx-auto h-20 w-auto mb-3" />
            <p className="text-base font-semibold text-farm-dark">{t.tasksNoneToday}</p>
            <p className="text-sm text-farm-muted mt-1 max-w-sm mx-auto">{t.tasksNoneTodayHint}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {[
              { items: queues.urgent, label: t.taskUrgentFirst },
              { items: queues.overdue, label: t.taskOtherOverdue },
              { items: queues.due, label: t.taskRemainingToday },
              { items: queues.week, label: t.taskThisWeek },
              { items: queues.month, label: t.taskThisMonth },
            ].filter((group) => group.items.length > 0).map((group) => (
              <div key={group.label}>
                <h3 className="text-sm font-bold text-farm-dark mb-2">{group.label} · {group.items.length}</h3>
                <ul className="space-y-3">
                  {group.items.map((task) => (
                    <TaskCard key={task.id} task={task} {...cardProps} onAction={() => act(task.id, "complete")} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="tasks-upcoming">
        <h2 id="tasks-upcoming" className="text-xs font-bold uppercase tracking-wider text-farm-muted mb-2">
          {t.tasksUpcoming}
          {openUpcoming.length > 0 && <span className="text-farm-dark"> · {openUpcoming.length}</span>}
        </h2>
        {openUpcoming.length === 0 ? (
          <p className="text-sm text-farm-muted">{t.tasksNoneUpcoming}</p>
        ) : (
          <div className="space-y-4">
            {groupByDue(openUpcoming).map((g) => (
              <div key={g.key}>
                <h3 className={cn("text-sm font-semibold text-farm-dark mb-2", !windowLabel(g.due) && "capitalize")}>{windowLabel(g.due, lang) ?? dateHeading(g.due.due_date)}</h3>
                <ul className="space-y-3">
                  {g.tasks.map((task) => (
                    <TaskCard key={task.id} task={task} {...cardProps} onAction={() => act(task.id, "complete")} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="tasks-done">
        <h2 id="tasks-done" className="text-xs font-bold uppercase tracking-wider text-farm-muted mb-2">
          {t.tasksDone}
          {done.length > 0 && <span className="text-farm-dark"> · {done.length}</span>}
        </h2>
        {done.length === 0 ? (
          <p className="text-sm text-farm-muted">{t.tasksNoneDone}</p>
        ) : (
          <ul className="space-y-2">
            {done.map((task) => (
              <TaskCard key={task.id} task={task} {...cardProps} variant="done" onAction={() => act(task.id, "reopen")} />
            ))}
          </ul>
        )}
      </section>

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.taskPhoto}
          className="fixed inset-0 z-50 bg-farm-dark/95 flex items-center justify-center"
          onClick={() => setLightbox(null)}
        >
          <div className="relative w-full h-full">
            <Image src={lightbox} alt={t.taskPhoto} fill sizes="100vw" className="object-contain" />
          </div>
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label={t.taskClosePhoto}
            className="absolute top-3 right-3 w-12 h-12 rounded-full bg-white text-farm-dark flex items-center justify-center shadow"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      )}
    </div>
  );
}

function TaskCard({
  task,
  lang,
  today,
  busyId,
  variant = "open",
  onAction,
  onPhoto,
}: {
  task: FarmHandTask;
  lang: HarvestLang;
  today: string;
  busyId: string | null;
  variant?: "open" | "done";
  onAction: () => void;
  onPhoto: (url: string) => void;
}) {
  const t = HARVEST_STRINGS[lang];
  const title = localizeTaskTitle(task, lang);
  const description = localizeTaskDescription(task, lang);
  const isDone = variant === "done";
  const overdue = !isDone && task.due_date < today;
  const busy = busyId === task.id;
  const disabled = busyId !== null;
  const [confirmEarly, setConfirmEarly] = useState(false);
  const place = formatLocation(task, lang);
  const photos = task.crop?.photo && !task.photo_urls.includes(task.crop.photo)
    ? [...task.photo_urls, task.crop.photo] : task.photo_urls;

  const meta: string[] = [t.taskTypeLabels[task.type] ?? task.type];
  if (task.subject) meta.push(task.subject);
  if (task.stage_index && task.stage_count && task.stage_count > 1) meta.push(t.taskStep(task.stage_index, task.stage_count));
  if (task.due_time) meta.push(task.due_time.slice(0, 5));

  return (
    <li id={"crew-task-" + task.id} tabIndex={-1} className={cn("card scroll-mt-28 p-4 [overflow-wrap:anywhere] target:ring-2 target:ring-farm-green", isDone && "opacity-80")}>
      <div className="flex items-start gap-3">
        <span className="text-xl leading-none mt-0.5 flex-shrink-0" aria-hidden="true">
          {isDone ? "✓" : TASK_TYPE_ICONS[task.type]}
        </span>
        <div className="flex-1 min-w-0">
          <p className={cn("text-base font-semibold text-farm-dark leading-snug", isDone && "line-through decoration-farm-muted/60")}>
            {title}
          </p>
          {!isDone && (
            <div className="mt-2 rounded-lg bg-farm-cream p-2.5 space-y-1 text-sm">
              <p className="flex items-start gap-1.5"><MapPin className="w-4 h-4 shrink-0 mt-0.5 text-farm-green" aria-hidden="true" /><span><strong>{t.taskWhere}:</strong> {place ?? t.taskWhereUnknown}</span></p>
              <p><strong>{t.taskWho}:</strong> {task.assignee_names.length > 0 ? task.assignee_names.join(", ") : t.taskAnyone}</p>
              <p><strong>{windowLabel(task) ? t.taskWhen : t.taskDue}:</strong> {windowLabel(task, lang) ?? (task.due_date === today ? t.taskToday : formatHarvestDate(task.due_date, lang))}</p>
              <CropUnit task={task} lang={lang} />
            </div>
          )}
          <p className="text-xs text-farm-muted mt-0.5">{meta.join(" · ")}</p>
          {!isDone && (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {overdue && (
                <span className="badge-red text-[11px] px-2 py-0.5 rounded">
                  {t.taskOverdue} · {formatHarvestDate(task.due_date, lang)}
                </span>
              )}
              {!isDone && task.priority === 1 && (
                <span className="badge-red text-[11px] px-2 py-0.5 rounded">{t.taskUrgent}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {!isDone && description && (
        <div className="mt-3"><p className="font-semibold text-sm text-farm-dark">{t.taskInstructions}</p><p className="text-base text-farm-dark/90 whitespace-pre-wrap leading-relaxed mt-1">{description}</p></div>
      )}

      {!isDone && photos.length > 0 && (
        <ul className={cn("grid gap-2 mt-3", photos.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
          {photos.map((url) => (
            <li key={url}>
              <button
                type="button"
                onClick={() => onPhoto(url)}
                aria-label={t.taskPhoto + " · " + (task.subject || title)}
                className={cn(
                  "relative block w-full rounded-xl overflow-hidden border border-farm-dark/10 bg-farm-cream",
                  photos.length === 1 ? "aspect-[4/3]" : "aspect-square",
                )}
              >
                <Image src={url} alt={t.taskPhoto} fill sizes="(max-width: 768px) 100vw, 720px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {isDone ? (
        <div className="flex items-center justify-between gap-3 mt-2">
          <p className="text-xs text-farm-muted min-w-0 truncate">
            {task.completed_at ? formatHarvestDate(todayPacific(new Date(task.completed_at)), lang) : ""}
            {task.completed_by_name ? ` · ${t.taskDoneBy} ${task.completed_by_name}` : ""}
          </p>
          <button
            type="button"
            onClick={onAction}
            disabled={disabled}
            className="flex-shrink-0 min-h-[44px] px-3 rounded-lg text-sm font-medium text-farm-dark border border-farm-dark/15 bg-white hover:bg-farm-cream/60 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" /> {busy ? t.taskSaving : t.taskUndo}
          </button>
        </div>
      ) : confirmEarly ? (
        <div className="mt-3 rounded-xl border border-farm-dark/15 bg-farm-cream p-3 space-y-2">
          <p className="text-sm font-medium">{t.taskEarlyQuestion}</p>
          <button type="button" disabled={disabled} onClick={() => { setConfirmEarly(false); onAction(); }} className="w-full min-h-[48px] rounded-xl bg-farm-green text-white font-semibold disabled:opacity-50">{t.taskConfirmEarly}</button>
          <button type="button" onClick={() => setConfirmEarly(false)} className="w-full min-h-[44px] rounded-xl border border-farm-dark/20 bg-white font-semibold">{t.cancel}</button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => needsEarlyConfirmation("complete", dueStart(task), today) ? setConfirmEarly(true) : onAction()}
          disabled={disabled}
          aria-label={`${t.taskDoneAria}: ${title}`}
          className="mt-3 w-full min-h-[48px] rounded-xl bg-farm-green text-white text-base font-semibold hover:bg-farm-green/90 disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          <Check className="w-5 h-5" aria-hidden="true" /> {busy ? t.taskSaving : t.taskMarkDone}
        </button>
      )}
    </li>
  );
}
