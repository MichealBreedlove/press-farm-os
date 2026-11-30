"use client";

import { usePickAdjusted } from "./pick-events";

/**
 * "7/12" badge on a restaurant card — picked + shorted over total lines.
 * Follows pick ticks live (see pick-events.ts) instead of waiting for a
 * page reload.
 */
export function PickProgressBadge({
  orderId,
  picked,
  shorted,
  total,
}: {
  orderId: string;
  picked: number;
  shorted: number;
  total: number;
}) {
  const livePicked = Math.max(
    0,
    Math.min(total, usePickAdjusted(picked, (c) => (c.orderId === orderId ? c.delta : 0))),
  );
  const resolved = livePicked + shorted;

  if (total <= 0) return null;
  return (
    <span
      className={`text-[11px] font-semibold tabular-nums px-2 py-1 rounded-full ${
        resolved === total
          ? "bg-farm-green/15 text-farm-green"
          : resolved > 0
            ? "bg-pf-master-violet/10 text-pf-master-violet"
            : "bg-farm-cream text-farm-muted"
      }`}
      title={`${livePicked} picked · ${shorted} shorted · ${total - resolved} remaining`}
    >
      {resolved}/{total}
    </span>
  );
}
