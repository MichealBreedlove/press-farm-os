/**
 * Press Farm OS — Receiver-notify shared helpers.
 *
 * Both the manual admin trigger (POST /api/receiver/notify) and the cron
 * safety net (GET /api/cron/receiver-notify) use the same data model and
 * send pipeline. Centralized here so the two paths can never drift in
 * how they compute the receiver's view.
 */

import React from "react";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeResendSend } from "@/lib/resend/client";
import { FROM_ADDRESSES } from "@/lib/constants";
import { formatDeliveryDate } from "@/lib/utils";
import { buildKitchenReceiving, type ReceivingLine } from "@/lib/receiver-lines";
import ReceiverDaily from "@/emails/receiver-daily";

export type ReceiverLineStatus = ReceivingLine["status"];

export interface ReceiverLine {
  itemName: string;
  unit: string;
  /** Size descriptor when the chef picked one ("Quarter", "Palm"). undefined otherwise. */
  sizeLabel?: string;
  /** Comma-separated colors the chef picked ("red,blue"). undefined when none. */
  colorKey?: string;
  /** Comma-separated varieties the chef picked ("Genovese,Thai"). undefined when none. */
  varietyKey?: string;
  ordered: number;
  delivered: number;
  status: ReceiverLineStatus;
  shortageReason?: string;
  substitute?: string;
  isEvent?: boolean;
}

export interface ReceiverBlock {
  restaurantName: string;
  freeformNotes?: string;
  lines: ReceiverLine[];
}

/**
 * Use the receiver dashboard's quantity reconciliation for the email summary.
 * Excludes the legacy "Events" pseudo-restaurant; events are now an
 * is_event_item flag on items.
 */
export async function buildReceiverBlocks(delivery_date: string): Promise<ReceiverBlock[]> {
  const admin = createAdminClient();

  const { data: restaurants, error:restaurantError } = await (admin as any)
    .from("restaurants")
    .select("id, name")
    .not("name", "ilike", "%event%")
    .order("name");

  const { data: orders, error:orderError } = await (admin as any)
    .from("orders")
    .select(`
      id, restaurant_id, status, freeform_notes, event_date,
      order_items (
        id, quantity_requested, quantity_fulfilled, is_shorted, shortage_reason, picked_at, replacement_label, replacement_quantity, replacement_unit,
        unit_type, size_label, color_key, variety_key,
        availability_items (
          id, item_id,
          items ( id, name, unit_type, is_event_item, show_in_regular_menu )
        )
      )
    `)
    .eq("delivery_date", delivery_date);

  const { data: deliveries, error:deliveryError } = await (admin as any)
    .from("deliveries")
    .select(`
      id, restaurant_id, status, closed_at,
      delivery_items (
        id, item_id, quantity, unit, size_label, is_bonus,
        items ( id, name, unit_type, is_event_item, show_in_regular_menu )
      )
    `)
    .eq("delivery_date", delivery_date);

  if (restaurantError || orderError || deliveryError || !restaurants || !orders || !deliveries)
    throw new Error("Could not verify the complete receiving list. Refresh and retry.");
  return (restaurants ?? []).map((r: any) => {
    const kitchenOrders = (orders ?? []).filter((o: any) => o.restaurant_id === r.id);
    const delivery = (deliveries ?? []).find((d: any) => d.restaurant_id === r.id);

    const kitchen = buildKitchenReceiving(kitchenOrders, delivery);
    const lines = kitchen.lines
      .map((line): ReceiverLine => ({
        itemName: line.item.name,
        unit: line.unit,
        sizeLabel: line.sizeLabel ?? undefined,
        colorKey: line.colorKey ?? undefined,
        varietyKey: line.varietyKey ?? undefined,
        ordered: line.ordered,
        delivered: line.delivered,
        status: line.status,
        shortageReason: line.shortageReason ?? undefined,
        substitute: line.substitute,
        isEvent: line.isEvent,
      }));

    return {
      restaurantName: r.name,
      freeformNotes: kitchen.freeformNotes ?? undefined,
      lines,
    };
  }).filter((b: ReceiverBlock) => b.lines.length > 0);
}

/** Aggregate ready/short/pending/extra counts across all blocks. */
export function statusCountsFromBlocks(blocks: ReceiverBlock[]) {
  return blocks.reduce(
    (acc, b) => {
      for (const line of b.lines) acc[line.status]++;
      return acc;
    },
    { ready: 0, short: 0, pending: 0, extra: 0 } as Record<ReceiverLineStatus, number>,
  );
}

interface SendResult {
  receiver: string;
  status: "sent" | "failed" | "exception";
  id?: string;
  error?: any;
}

export async function receiverContacts() {
  const admin = createAdminClient();
  const { data: setting, error: settingError } = await admin
    .from("farm_settings").select("value").eq("key", "email_receiver").maybeSingle();
  if (settingError) throw new Error("Receiver settings unavailable.");
  const addresses = new Map<string,string>();
  function add(email:string, name:string) {
    const key = email.trim().toLowerCase();
    if (key && !addresses.has(key)) addresses.set(key,name);
  }
  const raw = (setting?.value ?? "").trim();
  if (raw) {
    for (const address of raw.split(",")) add(address,"Receiver");
  } else {
    const {data: profiles, error} = await admin.from("profiles").select("id,full_name")
      .eq("role","receiver").eq("is_active",true);
    if (error || !profiles) throw new Error("Receiver profiles unavailable.");
    // Resolve only the active receivers, including accounts beyond the first auth page.
    for (const profile of profiles) {
      const { data, error: lookupError } = await admin.auth.admin.getUserById(profile.id);
      if (lookupError || !data?.user?.email) throw new Error("Receiver address unavailable.");
      add(data.user.email,profile.full_name ?? "Receiver");
    }
  }
  return Array.from(addresses, ([email,full_name])=>({email,full_name}));
}

export async function sendToReceivers(
  delivery_date: string,
  blocks: ReceiverBlock[],
  scheduled = false,
): Promise<SendResult[]> {
  const profiles = await receiverContacts();
  const results: SendResult[] = [];

  for (const recv of profiles) {
    const email = recv.email;
    // Two scheduled invocations can overlap. Manual sends may intentionally include updates.
    const key = "receiving-"+delivery_date+"-"+createHash("sha256").update(email).digest("hex");

    try {
      const { data: sendData, error } = await safeResendSend({
        from: FROM_ADDRESSES.orders,
        to: email,
        subject: `Today's Receiving — ${formatDeliveryDate(delivery_date)}`,
        react: ReceiverDaily({
          receiverName: recv.full_name ?? "Receiver",
          deliveryDate: formatDeliveryDate(delivery_date),
          restaurants: blocks,
        }) as React.ReactElement,
      }, scheduled ? { headers: { "Idempotency-Key": key } } : undefined);
      if (error || !sendData?.id) {
        results.push({ receiver: email, status: "failed", error });
      } else {
        results.push({ receiver: email, status: "sent", id: sendData?.id });
      }
    } catch (err: any) {
      results.push({ receiver: email, status: "exception", error: err?.message ?? String(err) });
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
  }

  return results;
}

/** All delivery notices use the same audit log. A failed attempt never counts as a successful send. */
export async function sendReceiverNotice(
  date: string, blocks: ReceiverBlock[], sentBy: string, fulfilled = 0, scheduled = false,
) {
  const unavailable = (error:string, status=503) => ({ok:false as const,error,status});
  if (!process.env.RESEND_API_KEY) return unavailable("Email is unavailable. Check the delivery records before retrying.");
  let results: SendResult[];
  try {
    results = await sendToReceivers(date,blocks,scheduled);
  } catch {
    return unavailable("Could not verify receiver addresses. No email was sent. Check settings and retry.");
  }
  if (!results.length) return unavailable("No receivers configured. Check receiver settings before retrying.",422);
  const succeeded = results.filter(r=>r.status==="sent").length;
  const failed = results.length - succeeded;
  const counts = statusCountsFromBlocks(blocks);
  let logged = false;
  try {
    const {error} = await createAdminClient().from("receiver_notify_log").insert({
      delivery_date:date, sent_by:sentBy, recipients_count:results.length, succeeded_count:succeeded,
      failed_count:failed, fulfilled_orders_count:fulfilled, ready_count:counts.ready,
      short_count:counts.short, pending_count:counts.pending, extra_count:counts.extra,
    });
    logged = !error;
  } catch { /* A provider success must never be reported as a failed send. */ }
  if (!logged) console.error("[receiver-notify] Could not record notification counts for",date);
  if (!succeeded) return unavailable("No receiver email was confirmed. Check delivery records and mail status before retrying.",502);
  const warning = logged ? undefined : "Could not record this send. Check email history before resending.";
  return {ok:true as const, results, succeeded, failed, warning};
}
