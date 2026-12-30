"use client";

import { CrewFinish } from "@/app/farm-tasks/CrewFinish";
import { crewRequest } from "@/lib/tasks/crew-mobile";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, RotateCcw } from "lucide-react";
import { needsEarlyConfirmation, taskActionOutcome } from "@/lib/tasks/workday";

/**
 * "Finished" / "Undo" button for a task on the board, for the roles
 * allowed to finish tasks there (Head Farm Hand, Receiver, Farm Liaison).
 */
export function TaskActionButton({ taskId, action, startsOn, today, crew, bilingual = false }: { crew?:{actor:string;title:string}; taskId: string; action: "complete" | "reopen"; startsOn?: string; today?: string; bilingual?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState(false);
  const [confirmEarly, setConfirmEarly] = useState(false);
  const lock = useRef(false);

  async function run(note?:string) {
    if (lock.current) return false;
    lock.current = true;
    setConfirmEarly(false);
    setBusy(true);
    setFailed(false);
    setChanged(false);
    try {
      const res = await fetch(`/api/tasks/${taskId}/${action}`, crewRequest(action,note));
      const body = res.ok ? await res.json().catch(() => null) : null;
      const outcome = taskActionOutcome(action, res.status, body?.task?.status);
      if (outcome === "error") setFailed(true);
      if (outcome === "refresh") setChanged(true);
      router.refresh();
      return outcome==="saved" && (!note || (body?.task?.id===taskId && body.task.completion_notes===note));
    } catch {
      setFailed(true);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (crew && action==="complete" && startsOn && today) return (
    <CrewFinish key={crew.actor+":"+taskId} actor={crew.actor} taskId={taskId} title={crew.title} lang="both"
      startsOn={startsOn} today={today} busy={busy} onFinish={run}/>
  );

  return (
    <div className="mt-3">
      {confirmEarly ? (
        <div className="rounded-xl bg-farm-cream p-3 space-y-2">
          <p className="text-sm font-medium">This task is scheduled for later. Is it really finished?{bilingual && <span lang="es" className="block">Esta tarea está programada para otra fecha. ¿Ya se terminó?</span>}</p>
          <button type="button" onClick={()=>void run()} disabled={busy} className="w-full min-h-[48px] rounded-xl bg-farm-green text-white font-semibold">Yes, mark finished{bilingual ? " / Sí, marcar terminada" : ""}</button>
          <button type="button" onClick={() => setConfirmEarly(false)} className="w-full min-h-[44px] rounded-xl border border-farm-dark/15 bg-white">Cancel{bilingual ? " / Cancelar" : ""}</button>
        </div>
      ) : action === "complete" ? (
        <button
          type="button"
          onClick={() => startsOn && today && needsEarlyConfirmation(action, startsOn, today) ? setConfirmEarly(true) : run()}
          disabled={busy}
          className="w-full min-h-[48px] rounded-xl bg-farm-green text-white text-base font-semibold hover:bg-farm-green/90 disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          <Check className="w-5 h-5" aria-hidden="true" /> {busy ? "Saving…" : bilingual ? "Finished / Terminada" : "Finished"}
        </button>
      ) : (
        <button
          type="button"
          onClick={()=>void run()}
          disabled={busy}
          className="min-h-[44px] px-3 rounded-lg text-sm font-medium text-farm-dark border border-farm-dark/15 bg-white hover:bg-farm-cream/60 disabled:opacity-50 inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" /> {busy ? "Saving…" : bilingual ? "Undo / Deshacer" : "Undo"}
        </button>
      )}
      {failed && <p role="alert" className="text-sm text-red-700 mt-1.5">Couldn&apos;t save — try again.{bilingual && <span lang="es" className="block">No se pudo guardar — intente de nuevo.</span>}</p>}
      {changed && <p role="status" className="text-sm mt-1.5">Task status changed. Check the refreshed list before trying again.{bilingual && <span lang="es" className="block">El estado cambió. Revise la lista actualizada.</span>}</p>}
    </div>
  );
}
