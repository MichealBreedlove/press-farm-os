import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { STAGE_META, STAGE_ORDER, type FrostDates } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";
import { monthDay } from "./format";

function Entry({ swatch, label, meaning }: { swatch: ReactNode; label: string; meaning: string }) {
  return (
    <li className="flex items-start gap-2 text-xs leading-4">
      <span aria-hidden="true" className="flex h-4 w-6 flex-shrink-0 items-center justify-center">{swatch}</span>
      <span>
        <span className="block font-medium text-farm-dark">{label}</span>
        <span className="block text-[11px] text-farm-muted">{meaning}</span>
      </span>
    </li>
  );
}

const LIST = "grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-5";

/** What the timeline's colours mean, above the bars: the stages always, the other marks one tap away. */
export function CalendarLegend({ view, frost }: { view: "rows" | "boxes" | "crops"; frost: FrostDates }) {
  return (
    <section aria-label="Color key" className="border-b border-farm-dark/5 px-3 pt-2.5">
      <ul className={LIST}>
        {STAGE_ORDER.map((stage) => (
          <Entry
            key={stage}
            swatch={<span className={cn("h-3.5 w-6 rounded-sm", STAGE_META[stage].bar)} />}
            label={STAGE_META[stage].label}
            meaning={STAGE_META[stage].meaning}
          />
        ))}
        <Entry
          swatch={
            <span className="relative h-3.5 w-6">
              <span className={cn("absolute inset-0 rounded-sm opacity-[0.55]", STAGE_META.growing.bar)} />
              <span className="absolute inset-0 rounded-sm border border-dashed border-farm-green" />
            </span>
          }
          label="Pale, dashed outline"
          meaning={view === "boxes" ? "planned, not in the box yet" : "planned, not sown yet"}
        />
      </ul>
      <details className="group">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-1 text-xs text-farm-green [&::-webkit-details-marker]:hidden">
          Lines and outlines
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <ul className={cn(LIST, "pb-3")}>
          <Entry swatch={<span className="h-4 w-px bg-pf-master-orange" />} label="Orange line" meaning="today" />
          <Entry
            swatch={<span className="h-3.5 w-6 border-x border-dashed border-pf-master-blue/40 bg-pf-master-blue/[0.12]" />}
            label="Pale blue band"
            meaning={`frost season, ${monthDay(`2023-${frost.first}`)} – ${monthDay(`2023-${frost.last}`)}`}
          />
          <Entry
            swatch={<span className={cn("h-3.5 w-6 rounded-sm opacity-50", STAGE_META.harvest.bar)} />}
            label="Faded bar"
            meaning="already pulled out"
          />
          {view === "rows" ? (
            <>
              <Entry
                swatch={<span className={cn("h-3.5 w-6 rounded-sm ring-1 ring-amber-700", STAGE_META.growing.bar)} />}
                label="Amber outline"
                meaning="more feet booked than the row has"
              />
              <Entry
                swatch={<span className="h-1.5 w-6 bg-gradient-to-r from-farm-green/15 to-farm-green/90" />}
                label="Green strip under the months"
                meaning="how full the quadrant is; darker is fuller"
              />
            </>
          ) : view === "boxes" ? (
            <Entry
              swatch={<span className="h-1.5 w-6 bg-gradient-to-r from-farm-green/15 to-farm-green/90" />}
              label="Green strip under the months"
              meaning="how many of the boxes are in use; darker is more"
            />
          ) : (
            <Entry
              swatch={<span className="h-3.5 w-6 rounded-sm border border-dashed border-red-700/40 bg-red-50" />}
              label="Dashed red block"
              meaning="nothing to pick between two sowings"
            />
          )}
        </ul>
      </details>
    </section>
  );
}
