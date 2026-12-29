/**
 * Press Farm OS — Receiver-notify shared helpers.
 *
 * Both the manual admin trigger (POST /api/receiver/notify) and the cron
 * safety net (GET /api/cron/receiver-notify) use the same data model and
 * send pipeline. Centralized here so the two paths can never drift in
 * how they compute the receiver's view.
 */

import React from "react";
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

/**
 * Send the receiver-daily email to every active receiver. Throttled at
 * 600ms to stay under Resend's 2 req/sec limit.
 */
export async function sendToReceivers(
  delivery_date: string,
  blocks: ReceiverBlock[],
): Promise<SendResult[]> {
  const admin = createAdminClient();

  // Settings override — if email_receiver is set in farm_settings, that's
  // the canonical recipient list (comma-separated supported). Otherwise
  // fall back to whatever email is on the active receiver profile(s).
  const { data: overrideSetting } = await (admin as any)
    .from("farm_settings")
    .select("value")
    .eq("key", "email_receiver")
    .maybeSingle();
  const overrideRaw = (overrideSetting?.value ?? "").trim();
  const overrideEmails = overrideRaw
    ? overrideRaw.split(",").map((s: string) => s.trim()).filter(Boolean)
    : [];

  let profiles: Array<{ id: string; full_name: string | null; email?: string }> = [];

  if (overrideEmails.length > 0) {
    // Synthetic profiles — one per override email so the loop below
    // iterates over them like real receivers.
    profiles = overrideEmails.map((email: string) => ({ id: email, full_name: "Receiver", email }));
  } else {
    const { data: receiverProfiles } = await (admin as any)
      .from("profiles")
      .select("id, full_name")
      .eq("role", "receiver")
      .eq("is_active", true);
    profiles = (receiverProfiles ?? []) as Array<{ id: string; full_name: string | null }>;
    if (profiles.length === 0) return [];
  }

  const { data: authUsers } = await admin.auth.admin.listUsers();
  const emailMap = new Map<string, string>();
  for (const u of authUsers?.users ?? []) {
    if (u.email) emailMap.set(u.id, u.email);
  }

  const results: SendResult[] = [];

  for (const recv of profiles) {
    // Synthetic override-mode profiles already carry their own email;
    // real profiles look up by id from the auth.users map.
    const email = (recv as any).email ?? emailMap.get(recv.id);
    if (!email) continue;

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
      });
      if (error) {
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
