// Server-only stage timings. Use fixed labels so logs never include farm
// records, URLs, user IDs, session tokens, or Supabase response/error bodies.
type AdminStage =
  | "middleware.session"
  | "layout.session"
  | "layout.profile"
  | "nav.inbox"
  | "nav.tasks"
  | "farm.lookup"
  | "catalog.session"
  | "supplies.authorization"
  | "supplies.inventory"
  | "supplies.planning"
  | "supplies.packetTerms";

const SLOW_STAGE_MS = 1000;

/** Observe the existing read without retrying, caching, or changing its result.
 * Concurrent stages can overlap, so their durations must not be added together.
 * A completed promise may still contain a handled database error.
 */
export async function timeAdminStage<T>(
  stage: AdminStage,
  read: () => PromiseLike<T>,
): Promise<T> {
  if (process.env.VERCEL_ENV !== "production") return await read();

  const start = performance.now();
  let settlement: "completed" | "rejected" = "rejected";
  try {
    const result = await read();
    settlement = "completed";
    return result;
  } finally {
    const durationMs = Math.round(performance.now() - start);
    if (durationMs >= SLOW_STAGE_MS) {
      console.warn("[pressfarm-admin-latency]", JSON.stringify({ stage, durationMs, settlement }));
    }
  }
}
