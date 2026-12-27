"use client";

import { useSearchParams } from "next/navigation";
import { GrowingTabs } from "@/components/admin/GrowingTabs";
import { EditorialHero } from "@/components/shared/EditorialHero";

/** The page's title and section tabs. `?view=greenhouse` is the Greenhouse section of the same calendar. */
export function CalendarHead({ liveCount }: { liveCount: number }) {
  const greenhouse = useSearchParams().get("view") === "greenhouse";
  const title = greenhouse ? "Greenhouse" : "Planting Calendar";
  return (
    <>
      <header className="page-header">
        <h1 className="page-title">{title}</h1>
      </header>
      <EditorialHero
        eyebrow="Growing"
        title={title}
        subtitle={
          greenhouse
            ? "When to start each crop, how many to sow and when it goes out"
            : liveCount > 0
              ? `${liveCount} planting${liveCount === 1 ? "" : "s"} planned or in the ground — by day, by row, by crop`
              : "Plan every sowing and track it to harvest — by day, by row, by crop"
        }
        flower={greenhouse ? "thai-basil" : "squash-bud"}
        backHref="/admin/growing"
      />
      <GrowingTabs active={greenhouse ? "greenhouse" : "crop-plan"} />
    </>
  );
}
