import Link from "next/link";
import { Briefing } from "@/app/admin/briefing/Briefing";
import { sampleBriefing } from "@/lib/briefing/sample";
import Planning from "@/app/admin/planning/Planning";
import Produce from "@/app/admin/produce/Produce";
import { SimulationClient } from "@/app/admin/training-simulation/SimulationClient";
import { samplePlan, sampleStock } from "./examples";
import { Catalog } from "./Catalog";
import { Packing } from "./Packing";
import { Orientation } from "./Orientation";
import SampleCosts from "@/app/admin/reports/operations/SampleCosts";

const sections = [
  ["planting", "Planting", "Try Row 15 for six more bunches of basil. It frees up on January 6. Choose two weeks in trays and enter 24 starts to see the greenhouse and field tasks."],
  ["briefing", "Daily briefing", "Filter the work due today and check which kitchen still needs to sign."],
  ["packing", "Harvest & packing", "Pick, pack and deliver the PRESS portion on one basil card. Try adding extra mint for Understudy."],
  ["catalog", "Menus & demand", "Choose where an item appears. Review a suggested target for PRESS and try changing the quantity."],
  ["harvest", "Forecast", "Look at this week’s gap. Check the weather and harvest timing before promising basil to either kitchen."],
  ["stock", "Inventory", "Count the basil in storage first. Then try adding a harvest or recording waste."],
  ["costs", "Costs", "Compare delivered value by kitchen and check which crops have enough information for a margin."],
  ["team", "First shift", "Choose a kitchen or practice the steps for another role."],
  ["practice", "Order practice", "Follow a separate sample order through harvest and receiving across four kitchens."],
] as const;

export function Review({ view }: { view?: string }) {
  const [active, , hint] = sections.find(([key]) => key === view) ?? sections[0];
  return <div className="min-h-screen bg-farm-cream text-farm-dark [overflow-wrap:anywhere]">
    <div className="border-b border-stone-200 bg-white">
      <div className="mx-auto max-w-5xl space-y-3 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <strong className="text-xs uppercase tracking-widest text-farm-green-dark">Press Farm · Phase 7 preview</strong>
          <span className="text-sm font-medium text-amber-950">Sample data only · No changes saved</span>
        </div>
        <nav aria-label="Preview sections" className="flex flex-wrap gap-x-1 gap-y-1">
          {sections.map(([key, title]) => <Link key={key} href={"/about/phase-7?view=" + key}
            aria-current={active === key ? "page" : undefined} prefetch={false}
            className={"inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold " +
              (active === key ? "bg-farm-green-dark text-white" : "bg-stone-100 text-farm-green-dark hover:bg-farm-green-light")}>
            {title}
          </Link>)}
        </nav>
        <p className="text-sm leading-relaxed text-stone-700">{hint}</p>
      </div>
    </div>
    {(active === "planting" || active === "harvest") && <Planning key={active} data={samplePlan()} sample={active} />}
    {active === "packing" && <Packing />}
    {active === "catalog" && <Catalog />}
    {active === "briefing" && <Briefing data={sampleBriefing()} demo />}
    {active === "stock" && <Produce initial={sampleStock()} preview sample />}
    {active === "costs" && <SampleCosts />}
    {active === "team" && <Orientation />}
    {active === "practice" && <SimulationClient />}
  </div>;
}
