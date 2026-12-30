/** Inline onboarding copy only. Never grants access or changes workflow state. */
export type GuideKind = "manager" | "harvest" | "tasks" | "head" | "receiver" | "chef" | "events" | "liaison";
export type GuideLanguage = "en" | "es";
type Guide = { title: string; steps: readonly string[]; warning: string; links?: readonly { href: string; label: string }[] };
const en: Record<GuideKind, Guide> = {
  manager: {
    title: "Start here — running the farm",
    steps: ["Open Tasks to see who needs to do what today.", "Open Orders, choose the delivery day, harvest the total and pack each kitchen’s portion.", "Record actual quantities, including shortages and extras, before sending the delivery to receiving.", "Use Growing to plan crops and Availability to publish what kitchens can order."],
    warning: "One delivery date counts as one order day. Chefs can add to their kitchen’s order while ordering is open. Keep each kitchen’s portions separate. Check the weekly chef update before Monday at 4 PM Pacific.",
    links: [{href:"/admin/dashboard?section=briefing",label:"Daily briefing"},{href:"/admin/growing?section=produce",label:"Produce on hand"},{href:"/admin/tasks",label:"Today’s tasks"},{href:"/admin/orders",label:"Orders to harvest"},{href:"/admin/growing",label:"Growing"},{href:"/admin/availability",label:"Kitchen availability"}],
  },
  harvest: {
    title: "New to harvesting? How to use this list",
    steps: ["Choose a delivery date marked Order, or tap Next order. Confirm the date above the list. Check Pick from for the crop location.", "Harvest the Total quantity in the unit shown (for example bunches or pounds).", "Separate the amounts under Pack for each kitchen. Check each kitchen’s portion when it is harvested, or the whole item when all portions are ready.", "Use Extra Items to record additional produce for the correct kitchen."],
    warning: "Do not check a portion you could not harvest. Tell the farm manager about shortages. If you tap the wrong item, tap it again to undo.",
  },
  tasks: {
    title: "New to farm tasks? How to get started",
    steps: ["Start with Remaining tasks. Check who is assigned, where to work and any instructions or photos.", "Do urgent or overdue work first. Follow multi-step work in order.", "Tap Finished only after the work is done. Use Undo if it was marked by mistake."],
    warning: "If the location, instructions or quantities are unclear, ask the farm manager before starting.",
  },
  head: {
    title: "New head farm hand? Start here",
    steps: ["Choose Everyone’s to see the crew’s work, or My tasks for your assignments.", "Read the current step, location and instructions before starting work.", "Use Finished after the task is complete; use Undo to correct an accidental tap."],
    warning: "Do not mark work finished for another employee until you have confirmed it is actually done.",
  },
  receiver: {
    title: "New to receiving? How to check a delivery",
    steps: ["Choose the delivery date and the kitchen you are checking in.", "Compare the physical delivery with the listed quantities and units. Pending means the farm has not logged the drop-off; Short means less than ordered; Extra means additional produce.", "Verify each item only once you have checked its actual quantity. Switch to All items to review or undo.", "Enter your name and choose Close out after the kitchen’s delivery has been checked."],
    warning: "Close out locks the checklist. Resolve unexpected discrepancies with the farm before signing off.",
    links: [{href:"/receiver/archive",label:"Past deliveries"},{href:"/receiver/tasks",label:"Farm tasks"}],
  },
  chef: {
    title: "New to ordering? How to order",
    steps: ["Confirm the restaurant name and delivery date at the top of the screen.", "Choose items and enter quantities in their displayed units.", "If another chef already ordered for this day, Add to order adds your selections. Use the edit option only when you intend to change existing items.", "Review your selections, submit, and wait for confirmation. Check History for submitted orders."],
    warning: "Do not use Edit Order just to add items. If the response is unclear, check History before starting a separate submission.",
  },
  events: {
    title: "New to event ordering? Start here",
    steps: ["Enter the event information and choose both the event date and the delivery date.", "Choose items and quantities from the available produce for that delivery date.", "Check both dates and your quantities before selecting Submit Event Order. Wait for confirmation."],
    warning: "The delivery date is when the farm must bring the produce, not necessarily the event date. Avoid starting another submission if the previous result is unclear.",
  },
  liaison: {
    title: "New to the liaison role? Start here",
    steps: ["Use Order to place orders under Press.", "Use Production to see what the farm has delivered.", "Use Farm Tasks to see the crew’s work, and to add, change, finish or delete tasks."],
    warning: "Check the restaurant and delivery date before placing an order. A task you delete disappears from everyone’s list.",
    links: [{href:"/order",label:"Order for Press"},{href:"/liaison/production",label:"Production"},{href:"/liaison/tasks",label:"Farm tasks"}],
  },
};
const es: Partial<Record<GuideKind, Guide>> = {
  harvest: {
    title: "¿Es nuevo en la cosecha? Cómo usar la lista",
    steps: ["Elija una fecha marcada con Pedido o toque Próximo pedido. Confirme la fecha sobre la lista. Consulte Cosechar de para saber dónde está el cultivo.", "Coseche la Cantidad total en la unidad indicada (por ejemplo, manojos o libras).", "Separe las cantidades de cada cocina. Marque cada porción cuando esté cosechada, o todo el artículo cuando todas las porciones estén listas.", "Use Artículos Extra para registrar producto adicional para la cocina correcta."],
    warning: "No marque lo que no pudo cosechar. Avise al encargado de la granja si falta producto. Si marcó algo por error, tóquelo otra vez.",
  },
  tasks: {
    title: "¿Es nuevo en las tareas? Cómo empezar",
    steps: ["Empiece con Tareas restantes. Revise quién está asignado, dónde trabajar y las instrucciones o fotos.", "Haga primero las tareas urgentes o atrasadas. Siga los pasos en orden.", "Marque Terminada solo al completar el trabajo. Use Deshacer si la marcó por error."],
    warning: "Si no entiende el lugar, las instrucciones o las cantidades, pregunte al encargado antes de empezar.",
  },
  head: {
    title: "¿Es nuevo como jefe de campo? Empiece aquí",
    steps: ["Elija Everyone’s para ver el trabajo del equipo o My tasks para ver sus tareas.", "Revise el paso actual, el lugar y las instrucciones antes de empezar.", "Marque Finished al terminar; use Undo para corregir un error."],
    warning: "No marque el trabajo de otra persona como terminado sin confirmar que se completó.",
  },
};
export function workspaceGuide(kind: GuideKind, lang: GuideLanguage = "en"): Guide {
  return (lang === "es" ? es[kind] : undefined) ?? en[kind];
}
