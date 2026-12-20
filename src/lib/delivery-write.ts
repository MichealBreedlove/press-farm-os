import { createHash, randomUUID } from "node:crypto";
import type { createAdminClient } from "@/lib/supabase/admin";

// New additions get an app-specific UUIDv8 in the existing primary key.
// The "PFEX" tag and version distinguish them from v4 legacy and manually
// entered rows. Never parse a note or infer origin from a price or quantity.
// Include the delivery so another kitchen cannot consume a retry token.
export function extraLineId(deliveryId: string, submission: string = randomUUID()): string {
  const h = createHash("sha256").update(JSON.stringify([deliveryId, submission])).digest("hex");
  return `50464558-${h.slice(0, 4)}-8${h.slice(4, 7)}-a${h.slice(7, 10)}-${h.slice(10, 22)}`;
}

export function isAddedExtra(row: { id?: string; is_bonus?: boolean | null }): boolean {
  return row.is_bonus === true && /^50464558-[a-f0-9]{4}-8[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/i.test(row.id ?? "");
}

export function deliveryLocked(row?: { status?: string | null; closed_at?: string | null } | null): boolean {
  return row?.status === "finalized" || row?.status === "closed" || !!row?.closed_at;
}

export const lockedMessage = "This delivery is closed. No delivery lines were changed.";
export const busyMessage = "Another delivery save is in progress. Refresh and try again.";

// These server routes run in separate workers. Use the farm's existing unique
// (farm_id, key) constraint to serialize the short write phase with month
// finalization. No user setting is updated. A failed owner cannot release
// another worker's lease. Expiry is longer than the server request budget.
type Client = ReturnType<typeof createAdminClient>;
export async function withDeliveryWrite<T>(
  admin: Client,
  date: string,
  write: () => Promise<T>,
): Promise<T | null> {
  const { data: farm, error } = await admin.from("farms").select("id").order("id").limit(1).maybeSingle();
  if (error || !farm?.id) return null;
  const key = "delivery-write:" + date.slice(0, 7);
  const id = randomUUID();
  const take = () => admin.from("farm_settings").insert({ id, farm_id: farm.id, key, value: null });
  let lock = await take();
  if (lock.error?.code === "23505") {
    const cutoff = new Date(Date.now() - 10 * 60_000).toISOString();
    const removal = await admin.from("farm_settings").delete().eq("farm_id", farm.id)
      .eq("key", key).lt("created_at", cutoff).select("id");
    if (removal.error || !removal.data?.length) return null;
    lock = await take();
  }
  if (lock.error) {
    if (lock.error.code !== "23505") console.error("[delivery write] lock unavailable", lock.error.code);
    return null;
  }
  try {
    return await write();
  } finally {
    try {
      const release = await admin.from("farm_settings").delete().eq("id", id).eq("farm_id", farm.id).eq("key", key);
      if (release.error) console.error("[delivery write] lock release failed", release.error.code);
    } catch {
      console.error("[delivery write] lock release unavailable");
    }
  }
}
