"use client";

import { useState } from "react";
import Link from "next/link";
import type { GuideKind, GuideLanguage } from "@/lib/workspace-guide";

type Lesson = [prompt: string, answers: [string, string], correct: number, reason: string];
const checks: Record<GuideKind, Lesson> = {
  manager: ["Two kitchens order for Thursday. What should the calendar show?",
    ["Two different order days", "One order day · two kitchen orders"], 1, "Harvest the combined quantity and pack each kitchen’s portion separately."],
  chef: ["A teammate already ordered. You need two more bunches. What do you do?",
    ["Add two bunches to the order", "Replace the existing order"], 0, "Use Add to order for the extra amount. Check History before retrying an uncertain submission."],
  harvest: ["You picked the PRESS portion. Under-Study still needs its share. What do you check?",
    ["The whole item", "Only the PRESS portion"], 1, "Check each portion as you pick it. Report any shortage to your manager."],
  tasks: ["The location is missing. What comes first?",
    ["Ask the farm manager", "Mark the job finished"], 0, "Confirm the location and instructions before you begin."],
  head: ["Someone else’s task is still open. What comes first?",
    ["Close the task", "Check with the assigned worker"], 1, "Confirm the work was done before marking it finished."],
  receiver: ["Five bunches were ordered and three arrived. What do you do?",
    ["Check the shortage with the farm", "Sign for five"], 0, "Confirm the actual quantity first. Sign with your own name after checking every item."],
  events: ["A Saturday event needs flowers on Thursday. Which delivery date do you enter?",
    ["Saturday", "Thursday"], 1, "Enter Saturday as the event date and Thursday as the delivery date."],
  liaison: ["What do you check before sending a PRESS order?",
    ["Kitchen, date and existing order", "Only the item name"], 0, "Check the shared order before adding anything."],
};
const spanish: Partial<Record<GuideKind, Lesson>> = {
  harvest: ["Ya cosechó la parte de PRESS. Falta la de Under-Study. ¿Qué marca?",
    ["Todo el artículo", "Solo la parte de PRESS"], 1, "Marque cada porción al cosecharla. Avise al encargado si falta producto."],
  tasks: ["Falta la ubicación. ¿Qué hace primero?",
    ["Preguntar al encargado", "Marcar la tarea terminada"], 0, "Confirme la ubicación y las instrucciones antes de empezar."],
  head: ["Sigue abierta la tarea de otra persona. ¿Qué hace primero?",
    ["Cerrar la tarea", "Consultar a la persona asignada"], 1, "Confirme que se terminó el trabajo antes de marcarlo."],
};

// A local exercise only. No employee progress or identifiers persist on a shared device.
export function FirstShift({ kind, lang }: { kind: GuideKind; lang: GuideLanguage }) {
  const [choice, setChoice] = useState<number | null>(null);
  const es = lang === "es" && !!spanish[kind];
  const [prompt, answers, correct, reason] = (es && spanish[kind]) || checks[kind];
  return <div className="rounded-xl border border-farm-green/25 bg-farm-cream p-3 text-sm">
    <fieldset>
      <legend className="font-semibold"><span className="mb-1 block text-xs font-bold uppercase tracking-wide text-farm-green">
        {es ? "Primer turno · Ejercicio" : "First shift · Quick check"}</span>{prompt}</legend>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {answers.map((answer, i) => <button type="button" key={answer} aria-pressed={choice === i}
          onClick={() => setChoice(i)}
          className="min-h-12 rounded-xl border border-farm-green/30 bg-white p-3 text-left font-semibold aria-pressed:bg-farm-green aria-pressed:text-white">
          {answer}
        </button>)}
      </div>
    </fieldset>
    <p role="status" className="mt-2">{choice !== null && <>
      <strong>{choice === correct ? (es ? "Correcto." : "That’s right.") : (es ? "Inténtelo de nuevo." : "Try again.")}</strong> {reason}
    </>}</p>
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <Link href={"/practice?lang=" + lang} prefetch={false} className="inline-flex min-h-11 items-center font-bold text-farm-green underline">
        {es ? "Practicar con un pedido de ejemplo" : "Practice with a sample order"} →
      </Link>
      {choice !== null && <button type="button" className="min-h-11 underline" onClick={() => setChoice(null)}>
        {es ? "Reiniciar" : "Reset"}</button>}
    </div>
  </div>;
}
