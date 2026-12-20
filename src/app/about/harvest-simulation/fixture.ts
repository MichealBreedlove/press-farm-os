import type { HarvestOrder } from "@/lib/harvest";
import type { ItemCategory, UnitType } from "@/types";

export const departments = [
  { id: "demo-press", name: "PRESS" },
  { id: "demo-understudy", name: "Understudy" },
  { id: "demo-bar", name: "PRESS Bar" },
  { id: "demo-events", name: "Events" },
] as const;

// Synthetic, deliberately demanding day. Quantities are not estimates of actual
// farm supply or demand. Allocation order follows departments above.
type Spec = {
  id: string; name: string; category: ItemCategory; unit: UnitType;
  quantities: [number, number, number, number]; size?: string; color?: string; variety?: string;
};
const spec = (id: string, name: string, category: ItemCategory, unit: UnitType, quantities: Spec["quantities"], details: Partial<Pick<Spec, "size" | "color" | "variety">> = {}): Spec => ({ id, name, category, unit, quantities, ...details });
const specs: Spec[] = [
  spec("marigold", "Marigold blossoms", "flowers", "sm", [6, 4, 8, 12], { color: "Orange" }),
  spec("marigold", "Marigold blossoms", "flowers", "sm", [3, 2, 5, 8], { color: "Yellow" }),
  spec("nasturtium", "Nasturtium flowers", "flowers", "lg", [8, 5, 6, 12]),
  spec("viola", "Viola flowers", "flowers", "sm", [5, 4, 8, 10]),
  spec("borage", "Borage flowers", "flowers", "sm", [4, 3, 7, 5]),
  spec("pea-flower", "Pea blossoms", "flowers", "sm", [5, 4, 0, 8]),
  spec("squash-blossom", "Squash blossoms", "flowers", "ea", [24, 18, 0, 48]),
  spec("calendula", "Calendula flowers", "flowers", "sm", [3, 2, 5, 6]),
  spec("sunflower-micro", "Sunflower microgreens", "micros_leaves", "lg", [5, 8, 0, 10]),
  spec("radish-micro", "Radish microgreens", "micros_leaves", "lg", [6, 6, 2, 12]),
  spec("amaranth-micro", "Amaranth microgreens", "micros_leaves", "sm", [10, 6, 5, 14]),
  spec("pea-shoot", "Pea shoots", "micros_leaves", "lg", [8, 5, 0, 12]),
  spec("mustard-micro", "Mustard microgreens", "micros_leaves", "sm", [5, 6, 0, 8]),
  spec("micro-basil", "Micro basil", "micros_leaves", "sm", [6, 5, 3, 10]),
  spec("micro-cilantro", "Micro cilantro", "micros_leaves", "sm", [5, 8, 3, 9]),
  spec("micro-arugula", "Micro arugula", "micros_leaves", "lg", [5, 6, 0, 8]),
  spec("mint", "Mint", "herbs_leaves", "lg", [8, 6, 16, 12], { variety: "Chocolate" }),
  spec("mint", "Mint", "herbs_leaves", "sm", [4, 3, 10, 6], { variety: "Chocolate" }),
  spec("mint", "Mint", "herbs_leaves", "lg", [4, 6, 18, 10], { variety: "Spearmint" }),
  spec("basil", "Basil", "herbs_leaves", "lg", [9, 10, 8, 16], { variety: "Genovese" }),
  spec("basil", "Basil", "herbs_leaves", "sm", [4, 5, 7, 8], { variety: "Purple Ball" }),
  spec("basil", "Basil", "herbs_leaves", "sm", [4, 6, 4, 8], { variety: "Greek" }),
  spec("kale", "Kale", "herbs_leaves", "lg", [6, 8, 0, 10], { size: "Baby" }),
  spec("kale", "Kale", "herbs_leaves", "lg", [8, 6, 0, 14], { size: "Large" }),
  spec("mustard", "Mustard leaves", "herbs_leaves", "sm", [8, 6, 2, 12], { size: "Baby" }),
  spec("cilantro", "Cilantro", "herbs_leaves", "bu", [12, 16, 8, 24]),
  spec("dill", "Dill", "herbs_leaves", "bu", [6, 10, 4, 16]),
  spec("parsley", "Parsley", "herbs_leaves", "bu", [10, 16, 4, 20]),
  spec("hyssop", "Anise hyssop", "herbs_leaves", "sm", [4, 3, 8, 10]),
  spec("thyme", "Thyme", "herbs_leaves", "sm", [5, 6, 8, 12]),
  spec("lemon-verbena", "Lemon verbena", "herbs_leaves", "sm", [4, 3, 10, 8]),
  spec("tomato", "Cherry tomatoes", "fruit_veg", "lbs", [20, 32, 3, 40], { variety: "Sungold" }),
  spec("tomato", "Cherry tomatoes", "fruit_veg", "lbs", [10, 15, 2, 24], { variety: "Red Currant" }),
  spec("cucumber", "Cucumbers", "fruit_veg", "lbs", [15, 24, 12, 36]),
  spec("carrot", "Carrots", "fruit_veg", "bu", [12, 18, 0, 30]),
  spec("radish", "Radishes", "fruit_veg", "bu", [15, 18, 3, 24]),
  spec("turnip", "Salad turnips", "fruit_veg", "bu", [10, 12, 0, 20]),
  spec("squash", "Patty pan squash", "fruit_veg", "lbs", [15, 20, 0, 30]),
  spec("pepper", "Sweet peppers", "fruit_veg", "lbs", [8, 12, 2, 18], { variety: "Nardello" }),
  spec("eggplant", "Eggplant", "fruit_veg", "lbs", [8, 12, 0, 16], { variety: "Fairytale" }),
  spec("herb-kit", "Herb garnish kit", "kits", "kit", [8, 12, 15, 20]),
  spec("flower-kit", "Flower garnish kit", "kits", "kit", [4, 8, 12, 18]),
];

export function makeDemoOrders(): HarvestOrder[] {
  return departments.map((restaurant, index) => ({
    restaurant: { ...restaurant }, status: "submitted",
    order_items: specs.flatMap((s, n) => s.quantities[index] > 0 ? [{
      id: `${restaurant.id}-${n}`,
      quantity_requested: s.quantities[index],
      quantity_fulfilled: null, is_shorted: false, picked_at: null,
      unit_type: s.unit, size_label: s.size ?? null, color_key: s.color ?? null, variety_key: s.variety ?? null,
      availability_item: { item: { id: `demo-${s.id}`, name: s.name, category: s.category, unit_type: s.unit } },
    }] : []),
  }));
}

export const demoSources = Object.fromEntries(specs.map(s => [`demo-${s.id}`, {
  where: [s.category === "micros_leaves" ? "Demo greenhouse" : s.category === "flowers" ? "Demo flower beds" : s.category === "herbs_leaves" ? "Demo herb beds" : s.category === "kits" ? "Demo packing station" : "Demo vegetable rows"],
  noneInHarvest: false,
}]));
