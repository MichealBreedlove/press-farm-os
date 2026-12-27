import { roughNumber, yieldText } from "@/lib/planting-calendar";
import type { YieldAmount, YieldEstimate } from "@/lib/planting-calendar";

const range = (a: YieldAmount) => `${roughNumber(a.low)} to ${roughNumber(a.high)} ${a.what}`;

/** About what the open planting should bring in, how sure that is, and what it was worked out from. */
export function YieldCard({ estimate: e }: { estimate: YieldEstimate }) {
  const size = [e.plants ? `${e.plants} plants` : null, e.feet ? `${Math.round(e.feet)} ft of row` : null].filter(Boolean).join(", ");
  const weeks = e.weeks ? Math.max(1, Math.round(e.weeks)) : null;
  return (
    <section aria-label="Expected yield" className="rounded-xl border border-farm-green/20 bg-farm-green/[0.04] p-3">
      <p className="text-lg font-semibold text-farm-green leading-snug">{yieldText(e)}</p>
      {e.rows > 1 && (
        <p className="text-sm font-medium text-farm-dark">
          {roughNumber(e.total)} {e.what}
          {e.or ? ` or ${roughNumber(e.or.total)} ${e.or.what}` : ""}
          {e.also ? ` and ${roughNumber(e.also.total)} ${e.also.what}` : ""} in all
        </p>
      )}
      {e.perWeek !== null && weeks !== null && (
        <p className="text-sm text-farm-dark">
          About {roughNumber(e.perWeek)} a week{e.rows > 1 ? " in all" : ""} over {weeks} week{weeks === 1 ? "" : "s"} of picking
        </p>
      )}
      <p className="text-xs text-farm-muted mt-1 leading-snug">
        Estimate, not a count. {e.rows > 1 ? "All rows together could be" : "Could be"} {range(e)}
        {e.or ? `, or ${range(e.or)}` : ""}
        {e.also ? `, and ${range(e.also)}` : ""}. Worked out from {size}.
        {e.lineFactor > 1 ? ` The extra-wide row is assumed to hold ${roughNumber(e.lineFactor)} times the planting lines of a normal one.` : ""}
        {e.basis ? ` ${e.basis}` : ""}
      </p>
    </section>
  );
}
