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
  const es = lang === "es" && !!spanish[kind];
  const [prompt, answers, correct, reason] = (es && spanish[kind]) || checks[kind];
  return <div className="rounded-xl border border-farm-green/25 bg-farm-cream p-3 text-sm">
    <h3 className="font-semibold"><span className="mb-1 block text-xs font-bold uppercase tracking-wide text-farm-green">
      {es ? "Primer turno · Elija una respuesta" : "First shift · Choose an answer"}</span>{prompt}</h3>
    <div className="mt-3 grid items-start gap-2 sm:grid-cols-2">
      {answers.map((answer, i) => <details key={answer} className="rounded-xl border border-farm-green/30 bg-white">
        <summary className="min-h-12 cursor-pointer p-3 font-semibold">{answer}</summary>
        <p className="px-3 pb-3"><strong className={i === correct ? "text-farm-green" : "text-amber-900"}>
          {i === correct ? (es ? "Correcto." : "That’s right.") : (es ? "Inténtelo de nuevo." : "Try again.")}
        </strong> {reason}</p>
      </details>)}
    </div>
  </div>;
}
