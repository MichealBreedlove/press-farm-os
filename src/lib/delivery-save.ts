import { busyMessage, lockedMessage } from "@/lib/delivery-write";
import type { createAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

type SaveResult = {
  deliveries: { id: string; status: string; total_value: number }[];
  actions: string[];
  lines: number;
};

/** Keep the RPC cast local until the generated Supabase schema is refreshed. */
export async function saveDeliveryLogs(
  admin: ReturnType<typeof createAdminClient>, logs: object[], mode: "preview" | "import" | "manual",
): Promise<SaveResult | NextResponse> {
  const { data, error } = await (admin as any).rpc("save_delivery_logs", {
    p_logs: logs, p_import: mode !== "manual", p_preview: mode === "preview",
  });
  if (error) {
    const [code, date] = String(error.message ?? "").split(" ");
    const explanations: Record<string, string> = {
      DELIVERY_BUSY: busyMessage,
      STALE_DELIVERY: "This delivery changed or already exists. Download a fresh export for edits or reload the log.",
      INCOMPLETE_DELIVERY: "Each saved line must be included exactly once. Use the delivery log to remove a line.",
      HANDLED_LINE: "This line was packed, dropped off or received. Review its handoff before changing it.",
      LOCKED_DELIVERY: lockedMessage,
      INVALID_DELIVERY: "Check the kitchen, quantities, prices and units. No changes were saved.",
    };
    const label = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date + " · " : "";
    if (Object.hasOwn(explanations, code)) return NextResponse.json({ error: label + explanations[code] }, { status: 409 });
    console.error("[delivery save]", error.code);
  }
  if (error || data?.actions?.length !== logs.length ||
      (mode !== "preview" && data?.deliveries?.length !== logs.length)) {
    return NextResponse.json({ error: "Could not confirm the delivery save. Reload and check the log before retrying." }, { status: 500 });
  }
  return data;
}
