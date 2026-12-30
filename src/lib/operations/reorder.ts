import { stockSites, type InventoryData, type Stock } from "./inventory";
import { onHandText, type SeedOrderLine } from "@/lib/planting-calendar/seed-order";
import { csvCell } from "@/lib/planting-calendar/view";

import type { UsageReview } from "./seed-use";

export type SupplyData = {
  reviews?: UsageReview[];
  today: string;
  inventory: InventoryData;
  plan: SeedOrderLine[] | null;
  rangeEnd: string;
};

export type Reorder = {
  key: string;
  label: string;
  context: string;
  amount: number | null;
  unit: string;
  explanation: string;
  lotChecks?: SeedOrderLine["lotChecks"];
  sowings?: SeedOrderLine["sowings"];
};

// Work in thousandths, exactly as the inventory adjustment handler does.
// Missing targets must not become proposed purchases of one arbitrary unit.
export function reorderAmount(stock: Stock): number | null {
  if (stock.quantity > stock.threshold) return 0;
  if (stock.target == null || stock.target <= stock.threshold) return null;
  return (Math.round(stock.target * 1000) - Math.round(stock.quantity * 1000)) / 1000;
}

export function reorderList(inventory: InventoryData, plan: SeedOrderLine[] | null) {
  const supplies: Reorder[] = [];
  for (const s of inventory.stock) {
    const amount = reorderAmount(s);
    if (amount === 0) continue;
    supplies.push({
      key:s.id, label:s.name, context:stockSites[s.site], amount, unit:s.unit,
      explanation:s.quantity + " " + s.unit + " on hand · " +
        (amount === null ? "Set a restock target under Edit details." : "Restock to " + s.target + " " + s.unit),
    });
  }
  supplies.sort((a,b)=>a.context.localeCompare(b.context) || a.label.localeCompare(b.label));

  const seeds: Reorder[] = [];
  if (!inventory.seedIssue && plan) {
    for (const line of plan) {
      const reasons = [...new Set(line.uncounted.map(u => u.reason))];
      const amount = line.assigned?.review || line.lotChecks?.length || reasons.length || !line.itemId || line.onHandSeeds === null ? null : line.toOrder;
      if (amount === 0) continue;
      const detail = reasons.length ? reasons.join(", ") : !line.itemId ? "Link a catalog crop." :
        amount == null ? "Check lot units and earlier allocations." : line.seedsNeeded + " seeds needed";
      seeds.push({
        key:line.key, label:[line.crop,line.variety].filter(Boolean).join(" · "),
        context:"Sow " + line.earliestSow, amount, unit:"seeds",
        lotChecks:line.lotChecks, sowings:line.sowings,
        explanation:[line.assigned && "Selected · "+line.assigned.label,
          line.stockReview || line.assigned?.review || (line.lotChecks?.length ? "Check seed lots before ordering" : onHandText(line.onHand) + " available"),
          detail].filter(Boolean).join(" · "),
      });
    }
  }
  return { supplies, seeds };
}

// Keep seed shortages separate from low-lot warnings. Several lots can
// satisfy one planned sowing, and a warning does not mandate a purchase.
export function reorderCsv(list: ReturnType<typeof reorderList>) {
  const lines: (string | number)[][] = [["Type","Item","Location or sow date","Suggested quantity","Unit","Notes"]];
  for (const group of ["supplies","seeds"] as const) {
    for (const row of list[group]) {
      lines.push([group === "seeds" ? "Seed" : "Supply", row.label,row.context,
        row.amount ?? "Review",row.unit,[row.explanation,...(row.lotChecks??[]).map(l=>l.reason+" - "+l.label)].join(" / ")]);
    }
  }
  return lines.map(line => line.map(value=>csvCell(typeof value === "string" ? value.trimStart() : value)).join(",")).join("\r\n");
}
