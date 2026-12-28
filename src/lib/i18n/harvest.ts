import { CATEGORY_LABELS } from "@/lib/constants";

/**
 * English/Spanish strings for the harvester portal (/harvest).
 *
 * Kept as a plain two-locale dictionary (no i18n library) — the portal is a
 * single screen and the rest of the app stays English-only. The Spanish is
 * field-crew Spanish: short, concrete, Latin American usage.
 */
export type HarvestLang = "en" | "es";

export interface HarvestStrings {
  harvestList: string;
  forDate: string;
  nextOrder: string;
  showOrder: string;
  moreDates: string;
  retryLoad: string;
  badDate: string;
  datesError: string;
  orderError: string;
  extrasError: string;
  catalogError: string;
  noPickRows: string;
  checkShortages: string;
  itemsToPick: string;
  restaurantsOrdering: string;
  tapToMark: string;
  harvestedCount: string;
  allHarvested: string;
  updateFailed: string;
  noOrders: string;
  findOrder: string;
  noOrdersHint: string;
  containersNeeded: string;
  item: string;
  container: string;
  total: string;
  categoryLabels: Record<string, string>;
  containerLabels: Record<string, string>;
  extrasHeading: string;
  extrasOffline: string;
  refreshExtras: string;
  extraChanged: string;
  extraLocked: string;
  removed: string;
  removeFailed: string;
  extrasHint: string;
  addExtra: string;
  addingExtra: string;
  restaurant: string;
  searchItems: string;
  noItemsMatch: string;
  adding: string;
  change: string;
  qty: string;
  unit: string;
  cancel: string;
  addToDelivery: string;
  addingBusy: string;
  added: string;
  qtyError: string;
  addFailed: string;
  remove: string;
  removing: string;
  noExtrasYet: string;
  signOut: string;
  signOutHint: string;
  language: string;
  // ── Tasks tab (farm-hand task list) ──
  tabHarvest: string;
  tabTasks: string;
  tasksTitle: string;
  tasksToday: string;
  tasksUpcoming: string;
  tasksDone: string;
  tasksNoneToday: string;
  tasksNoneTodayHint: string;
  tasksNoneUpcoming: string;
  tasksNoneDone: string;
  taskMarkDone: string;
  taskDoneAria: string;
  taskUndo: string;
  taskOverdue: string;
  taskUrgent: string;
  taskToday: string;
  taskTomorrow: string;
  taskDue: string;
  taskWhen: string;
  taskThisWeek: string;
  taskThisMonth: string;
  taskPhoto: string;
  taskClosePhoto: string;
  taskSaveFailed: string;
  taskDoneBy: string;
  taskOpenCount: string;
  taskTypeLabels: Record<string, string>;
  taskMine: string;
  taskEveryone: string;
  taskAnyone: string;
  taskShowing: string;
  taskStartHere: string;
  taskDueNow: string;
  taskTeamFinished: string;
  taskUrgentFirst: string;
  taskOtherOverdue: string;
  taskRemainingToday: string;
  taskWhere: string;
  taskWhereUnknown: string;
  taskWho: string;
  taskInstructions: string;
  taskEarlyQuestion: string;
  taskConfirmEarly: string;
  taskSaved: string;
  taskListChanged: string;
  taskSaving: string;
  taskReopened: string;
  taskStep: (n: number, of: number) => string;
}

export const HARVEST_STRINGS: Record<HarvestLang, HarvestStrings> = {
  en: {
    harvestList: "Harvest List",
    forDate: "Delivery for",
    nextOrder: "Next order",
    showOrder: "Order",
    moreDates: "More delivery dates",
    retryLoad: "Try again",
    badDate: "This date is invalid. Choose a delivery date to open the correct list.",
    datesError: "Some delivery dates could not load. Check again before planning ahead.",
    orderError: "The harvest list could not load. Check again before picking.",
    extrasError: "Extra items could not load. Check again before adding or removing anything.",
    catalogError: "The crop list could not load. Adding extras is paused.",
    noPickRows: "No items listed to pick",
    checkShortages: "An order exists for this date. Check shortages or ask the farm manager before picking.",
    itemsToPick: "items to pick",
    restaurantsOrdering: "restaurants ordering",
    tapToMark: "Tap an item when it's harvested",
    harvestedCount: "harvested",
    allHarvested: "Everything harvested ✓",
    updateFailed: "Couldn't save — try again",
    noOrders: "No orders for",
    findOrder: "Choose a date marked Order to see what to pick.",
    noOrdersHint: "Check back later for new orders.",
    containersNeeded: "Containers Needed",
    item: "Item",
    container: "Cont.",
    total: "Tot",
    categoryLabels: CATEGORY_LABELS,
    containerLabels: {
      lg: "Large To-Go",
      sm: "Small To-Go",
      lbs: "Green Bin",
      bx: "Box",
      bu: "Bunch",
      qt: "Quart",
      pt: "Pint",
      cs: "Case",
      kit: "Kit",
    },
    extrasHeading: "Extra Items",
    extrasOffline: "Only harvest checks work offline. Reconnect to add or remove extras.",
    refreshExtras: "Refresh list",
    extraChanged: "Refresh the list and check this delivery before trying again.",
    extraLocked: "Packed, delivered or received. Ask a manager to review.",
    removed: "Removed",
    removeFailed: "Could not confirm removal. Review the list before trying again.",
    extrasHint: "Harvested more than the list? Add it here so the kitchen knows it's coming.",
    addExtra: "Add Extra Item",
    addingExtra: "Add an extra item",
    restaurant: "Restaurant",
    searchItems: "Search items…",
    noItemsMatch: "No items match.",
    adding: "Adding",
    change: "Change",
    qty: "Qty",
    unit: "Unit",
    cancel: "Cancel",
    addToDelivery: "Add to Delivery",
    addingBusy: "Adding…",
    added: "Added",
    qtyError: "Enter a quantity greater than 0 and no more than 10,000.",
    addFailed: "Could not confirm this extra. Retry here with the same quantity to avoid adding it twice.",
    remove: "Remove",
    removing: "Removing…",
    noExtrasYet: "No extras added for this date yet.",
    signOut: "Sign Out",
    signOutHint: "Sign out of Press Farm OS",
    language: "Language",
    tabHarvest: "Harvest",
    tabTasks: "Tasks",
    tasksTitle: "Farm Tasks",
    tasksToday: "To do now",
    tasksUpcoming: "Coming up",
    tasksDone: "Finished",
    tasksNoneToday: "Nothing to do right now",
    tasksNoneTodayHint: "Everything for today is finished. Check what's coming up below.",
    tasksNoneUpcoming: "Nothing scheduled for the next two weeks.",
    tasksNoneDone: "Nothing finished in the last week.",
    taskMarkDone: "Finished",
    taskDoneAria: "Mark as finished",
    taskUndo: "Undo",
    taskOverdue: "Overdue",
    taskUrgent: "Urgent",
    taskToday: "Today",
    taskTomorrow: "Tomorrow",
    taskDue: "Due",
    taskWhen: "When",
    taskThisWeek: "Any day this week",
    taskThisMonth: "By the end of the month",
    taskPhoto: "Photo",
    taskClosePhoto: "Close photo",
    taskSaveFailed: "Couldn't save — try again",
    taskDoneBy: "by",
    taskOpenCount: "to do",
    taskTypeLabels: {
      sow: "Sow",
      transplant: "Transplant",
      harvest: "Harvest",
      terminate: "Terminate",
      maintenance: "Maintenance",
      inventory: "Inventory",
      "delivery-prep": "Delivery prep",
      "chef-request": "Chef request",
      custom: "Task",
    },
    taskMine: "My tasks",
    taskEveryone: "Everyone's",
    taskAnyone: "Anyone",
    taskShowing: "Whose tasks",
    taskStartHere: "Start here",
    taskDueNow: "Due now",
    taskTeamFinished: "Team finished (7 days)",
    taskUrgentFirst: "Urgent · do first",
    taskOtherOverdue: "Other overdue tasks",
    taskRemainingToday: "Remaining tasks",
    taskWhere: "Where",
    taskWhereUnknown: "Location not listed — ask your lead",
    taskWho: "Assigned to",
    taskInstructions: "Instructions",
    taskEarlyQuestion: "This task is scheduled for a later date. Has the work really been done?",
    taskConfirmEarly: "Yes, mark finished",
    taskSaved: "Task saved",
    taskListChanged: "The task status changed. Refreshing the list; check the result before trying again.",
    taskSaving: "Saving…",
    taskReopened: "Task reopened",
    taskStep: (n, of) => `Step ${n} of ${of}`,
  },
  es: {
    harvestList: "Lista de Cosecha",
    forDate: "Entrega del",
    nextOrder: "Próximo pedido",
    showOrder: "Pedido",
    moreDates: "Más fechas de entrega",
    retryLoad: "Volver a intentar",
    badDate: "Esta fecha no es válida. Elige una fecha de entrega para abrir la lista correcta.",
    datesError: "No se pudieron cargar todas las fechas de entrega. Revisa de nuevo antes de planear la cosecha.",
    orderError: "No se pudo cargar la lista de cosecha. Revisa de nuevo antes de cosechar.",
    extrasError: "No se pudieron cargar los extras. Revisa de nuevo antes de agregar o quitar algo.",
    catalogError: "No se pudo cargar la lista de cultivos. Por ahora no se pueden agregar extras.",
    noPickRows: "No hay productos en la lista para cosechar",
    checkShortages: "Hay un pedido para esta fecha. Revisa los faltantes o consulta al encargado antes de cosechar.",
    itemsToPick: "artículos por cosechar",
    restaurantsOrdering: "restaurantes con pedido",
    tapToMark: "Toque un artículo cuando esté cosechado",
    harvestedCount: "cosechados",
    allHarvested: "Todo cosechado ✓",
    updateFailed: "No se pudo guardar — intente de nuevo",
    noOrders: "No hay pedidos para el",
    findOrder: "Elige una fecha marcada con Pedido para ver qué cosechar.",
    noOrdersHint: "Revisa más tarde si hay pedidos nuevos.",
    containersNeeded: "Envases necesarios",
    item: "Artículo",
    container: "Env.",
    total: "Tot",
    categoryLabels: {
      flowers: "Flores",
      micros_leaves: "Microgreens",
      herbs_leaves: "Hierbas y Hojas",
      fruit_veg: "Frutas y Verduras",
      kits: "Kits",
      family_meal: "Comida Familiar",
    },
    containerLabels: {
      lg: "Envase grande",
      sm: "Envase chico",
      lbs: "Caja verde",
      bx: "Caja",
      bu: "Manojo",
      qt: "Cuarto (qt)",
      pt: "Pinta (pt)",
      cs: "Caja grande",
      kit: "Kit",
    },
    extrasHeading: "Artículos Extra",
    extrasOffline: "Sin conexión solo puedes marcar la cosecha. Vuelve a conectarte para agregar o quitar extras.",
    refreshExtras: "Actualizar lista",
    extraChanged: "Actualiza la lista y revisa esta entrega antes de volver a intentarlo.",
    extraLocked: "Empacado, entregado o recibido. Pide ayuda al encargado.",
    removed: "Eliminado",
    removeFailed: "No se pudo confirmar si se quitó. Revisa la lista antes de volver a intentarlo.",
    extrasHint: "¿Cosechó más de lo que pide la lista? Agréguelo aquí para avisar a la cocina.",
    addExtra: "Agregar artículo extra",
    addingExtra: "Agregar un artículo extra",
    restaurant: "Restaurante",
    searchItems: "Buscar artículos…",
    noItemsMatch: "No hay artículos con ese nombre.",
    adding: "Agregando",
    change: "Cambiar",
    qty: "Cant.",
    unit: "Unidad",
    cancel: "Cancelar",
    addToDelivery: "Agregar a la entrega",
    addingBusy: "Agregando…",
    added: "Agregado",
    qtyError: "Pon una cantidad mayor que 0 y de hasta 10,000.",
    addFailed: "No se pudo confirmar este extra. Reintenta aquí con la misma cantidad para evitar duplicarlo.",
    remove: "Quitar",
    removing: "Quitando…",
    noExtrasYet: "Todavía no hay extras para esta fecha.",
    signOut: "Cerrar sesión",
    signOutHint: "Salir de Press Farm OS",
    language: "Idioma",
    tabHarvest: "Cosecha",
    tabTasks: "Tareas",
    tasksTitle: "Tareas de la Granja",
    tasksToday: "Por hacer ahora",
    tasksUpcoming: "Próximas",
    tasksDone: "Terminadas",
    tasksNoneToday: "No hay nada pendiente ahora",
    tasksNoneTodayHint: "Todo lo de hoy está terminado. Revise abajo lo que viene.",
    tasksNoneUpcoming: "No hay nada programado para las próximas dos semanas.",
    tasksNoneDone: "No se terminó nada en la última semana.",
    taskMarkDone: "Terminada",
    taskDoneAria: "Marcar como terminada",
    taskUndo: "Deshacer",
    taskOverdue: "Atrasada",
    taskUrgent: "Urgente",
    taskToday: "Hoy",
    taskTomorrow: "Mañana",
    taskDue: "Para el",
    taskWhen: "Cuándo",
    taskThisWeek: "Cualquier día de esta semana",
    taskThisMonth: "Antes de fin de mes",
    taskPhoto: "Foto",
    taskClosePhoto: "Cerrar foto",
    taskSaveFailed: "No se pudo guardar — intente de nuevo",
    taskDoneBy: "por",
    taskOpenCount: "por hacer",
    taskTypeLabels: {
      sow: "Siembra",
      transplant: "Trasplante",
      harvest: "Cosecha",
      terminate: "Terminar",
      maintenance: "Mantenimiento",
      inventory: "Inventario",
      "delivery-prep": "Preparar entrega",
      "chef-request": "Pedido del chef",
      custom: "Tarea",
    },
    taskMine: "Mis tareas",
    taskEveryone: "De todos",
    taskAnyone: "Cualquiera",
    taskShowing: "Tareas de quién",
    taskStartHere: "Empiece aquí",
    taskDueNow: "Pendientes ahora",
    taskTeamFinished: "Terminadas por el equipo (7 días)",
    taskUrgentFirst: "Urgentes · haga primero",
    taskOtherOverdue: "Otras tareas atrasadas",
    taskRemainingToday: "Tareas restantes",
    taskWhere: "Dónde",
    taskWhereUnknown: "Lugar no indicado — pregunte al encargado",
    taskWho: "Asignada a",
    taskInstructions: "Instrucciones",
    taskEarlyQuestion: "Esta tarea está programada para otra fecha. ¿De verdad ya se terminó?",
    taskConfirmEarly: "Sí, marcar terminada",
    taskSaved: "Tarea guardada",
    taskListChanged: "El estado de la tarea cambió. Se está actualizando la lista; revise el resultado antes de intentarlo de nuevo.",
    taskSaving: "Guardando…",
    taskReopened: "Tarea reabierta",
    taskStep: (n, of) => `Paso ${n} de ${of}`,
  },
};

/** Localized "Thursday, Mar 19" — Spanish uses es-MX (field-crew usage). */
export function formatHarvestDate(dateStr: string, lang: HarvestLang): string {
  const date = new Date(dateStr + "T12:00:00");
  return date.toLocaleDateString(lang === "es" ? "es-MX" : "en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

export function formatSheetDate(day: string, today: string, lang: HarvestLang) {
  return formatHarvestDate(day,lang) + (day.slice(0,4) === today.slice(0,4) ? "" : " " + day.slice(0,4));
}

/** Short pill label — "Thu 19" / "jue 19". */
export function formatHarvestDateShort(dateStr: string, lang: HarvestLang): string {
  const date = new Date(dateStr + "T12:00:00");
  return date.toLocaleDateString(lang === "es" ? "es-MX" : "en-US", {
    weekday: "short",
    day: "numeric",
  });
}
