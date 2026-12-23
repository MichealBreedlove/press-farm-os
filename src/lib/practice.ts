import { aggregateHarvest } from "@/lib/harvest";

/** Fictional, in-memory shift. There are no farm IDs, credentials, storage
 * keys, real order objects or write callbacks in this module. */
export const departments = ["PRESS", "Understudy", "PRESS Bar", "Events"] as const;
export type Department = typeof departments[number];
export const stages = ["order", "harvest", "pack", "deliver", "receive", "done"] as const;
type Stage = typeof stages[number];
export const crops = {
  tomato: { en: "Sungold tomatoes", es: "Tomates Sungold", unit: "lbs", category: "fruit_veg" },
  basil: { en: "Basil", es: "Albahaca", unit: "bu", category: "herbs_leaves" },
  mint: { en: "Mint", es: "Menta", unit: "bu", category: "herbs_leaves" },
  blossoms: { en: "Squash blossoms", es: "Flores de calabaza", unit: "ea", category: "flowers" },
};
export type Portion = {
  id: string; department: Department; crop: keyof typeof crops;
  ordered: number; picked: number; actual: number; packed: boolean; received: boolean;
};
type Shift = {
  stage: Stage; portions: Portion[]; increased: boolean;
  delivered: Department[]; signatures: Partial<Record<Department, string>>;
};
type Action =
  | { type: "add" | "advance" | "increase" | "reset" }
  | { type: "check"; id: string }
  | { type: "adjust"; id: string; by: 1 | -1 }
  | { type: "deliver"; department: Department }
  | { type: "sign"; department: Department; name: string };

function portion(id: string, department: Department, crop: Portion["crop"], ordered: number): Portion {
  return { id, department, crop, ordered, picked: 0, actual: ordered, packed: false, received: false };
}

export function practiceShift(): Shift {
  return {
    stage: "order", increased: false, delivered: [], signatures: {},
    portions: [
      portion("press-tomato", "PRESS", "tomato", 5),
      portion("understudy-tomato", "Understudy", "tomato", 2),
      portion("bar-mint", "PRESS Bar", "mint", 3),
      portion("events-flowers", "Events", "blossoms", 12),
    ],
  };
}

/** The same grouping rules as the live sheet, using only made-up portions. */
export function practiceHarvest(portions: Portion[], lang: "en" | "es") {
  return aggregateHarvest(departments.map(department => ({
    restaurant: { id: department, name: department }, status: "submitted",
    order_items: portions.filter(p => p.department === department).map(p => ({
      id: p.id, quantity_requested: p.ordered, unit_type: crops[p.crop].unit,
      is_shorted: false, quantity_fulfilled: null,
      availability_item: { item: { id: p.crop, name: crops[p.crop][lang], category: crops[p.crop].category } },
    })),
  }))).categories.flatMap(c => c.rows);
}

export function ready(shift: Shift) {
  switch (shift.stage) {
    case "order": return shift.portions.some(p => p.id === "press-basil");
    case "harvest": return shift.portions.every(p => p.picked === p.ordered);
    case "pack": return shift.portions.every(p => p.packed);
    case "deliver": return departments.every(d => shift.delivered.includes(d));
    default: return false;
  }
}

export function practiceReducer(shift: Shift, action: Action): Shift {
  const { portions, stage } = shift;
  switch (action.type) {
    case "reset": return practiceShift();
    case "add":
      if (stage !== "order" || ready(shift)) return shift;
      return { ...shift, portions: [...portions, portion("press-basil", "PRESS", "basil", 2)] };
    case "advance":
      if (!ready(shift) || (stage === "harvest" && !shift.increased)) return shift;
      return { ...shift, stage: stages[stages.indexOf(stage) + 1] };
    case "increase":
      if (stage !== "harvest" || shift.increased || !ready(shift)) return shift;
      return { ...shift, increased: true, portions: portions.map(p =>
        p.id === "press-tomato" ? { ...p, ordered: p.ordered + 3, actual: p.ordered + 3 } : p) };
    case "adjust":
      if (stage !== "pack" && stage !== "order") return shift;
      return { ...shift, portions: portions.map(p => {
        if (p.id !== action.id || (stage === "order" && p.department === "PRESS")) return p;
        const value = p.actual + action.by;
        if (value < (stage === "order" ? 1 : 0) || value > 99) return p;
        return { ...p, actual: value, ordered: stage === "order" ? value : p.ordered, packed: false };
      }) };
    case "check":
      return { ...shift, portions: portions.map(p => {
        if (p.id !== action.id) return p;
        if (stage === "harvest") {
          // Reopening the supplemental pick should keep the original five.
          const before = shift.increased && p.id === "press-tomato" ? p.ordered - 3 : 0;
          return { ...p, picked: p.picked === p.ordered ? before : p.ordered };
        }
        if (stage === "pack") return { ...p, packed: !p.packed };
        if (stage === "receive" && !shift.signatures[p.department]) return { ...p, received: !p.received };
        return p;
      }) };
    case "deliver":
      if (stage !== "deliver") return shift;
      return { ...shift, delivered: shift.delivered.includes(action.department)
        ? shift.delivered.filter(d => d !== action.department) : [...shift.delivered, action.department] };
    case "sign": {
      const name = action.name.trim();
      if (stage !== "receive" || !name || name.length > 100 || shift.signatures[action.department]
        || !shift.delivered.includes(action.department)
        || portions.some(p => p.department === action.department && !p.received)) return shift;
      const signatures = { ...shift.signatures, [action.department]: name };
      return { ...shift, signatures, stage: departments.every(d => signatures[d]) ? "done" : "receive" };
    }
  }
}
