import { NextResponse } from "next/server";
import React from "react";
import { render } from "@react-email/render";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/api-auth";
import { formatDeliveryDate } from "@/lib/utils";
import ReceiverDaily from "@/emails/receiver-daily";
import {
  buildReceiverBlocks,
  sendReceiverNotice,
  receiverContacts,
} from "@/lib/receiver-notify";

export const maxDuration = 30;

/**
 * GET /api/receiver/notify?date=YYYY-MM-DD&preview=true
 *
 * Renders the receiver-daily email HTML for the given delivery date WITHOUT
 * sending it. Returns text/html so admin can preview the exact email body
 * the receiver will get. Mounts on the orders page as a "Preview" link.
 *
 * Admin only.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const date = url.searchParams.get("date") ?? "";
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date required (YYYY-MM-DD)" }, { status: 400 });
  }

  const blocks = await buildReceiverBlocks(date).catch(()=>null);
  if (!blocks) return NextResponse.json({error:"Receiving list unavailable."},{status:503});

  // ?format=json → return summary counts for the pre-send confirmation UI.
  // Default behaviour stays text/html so the existing Preview link works.
  if (url.searchParams.get("format") === "json") {
    const counts = blocks.reduce(
      (acc: any, b: any) => {
        for (const line of b.lines) acc[line.status]++;
        return acc;
      },
      { ready: 0, short: 0, pending: 0, extra: 0 } as Record<string, number>,
    );

    // Count active receivers so the UI can warn admin if there's nobody to send to.
    const admin2 = createAdminClient();
    const contacts = await receiverContacts().catch(()=>null);
    if (!contacts) return NextResponse.json({error:"Receiver settings unavailable."},{status:503});
    const receiverCount = contacts.length;

    // Most recent send for this date — drives the re-send warning in the UI
    const { data: lastLog, error:logError } = await (admin2 as any)
      .from("receiver_notify_log")
      .select("sent_at, succeeded_count, failed_count, fulfilled_orders_count")
      .eq("delivery_date", date)
      .gt("succeeded_count",0)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (logError) return NextResponse.json({error:"Notice history unavailable."},{status:503});

    return NextResponse.json({
      delivery_date: date,
      restaurants: blocks.length,
      lineCount: blocks.reduce((s: number, b: any) => s + b.lines.length, 0),
      counts,
      receiverCount: receiverCount ?? 0,
      lastSentAt: lastLog?.sent_at ?? null,
      lastSendSucceeded: lastLog?.succeeded_count ?? null,
      lastSendFailed: lastLog?.failed_count ?? null,
    });
  }

  const html = await render(
    ReceiverDaily({
      receiverName: "Admin (preview)",
      deliveryDate: formatDeliveryDate(date),
      restaurants: blocks,
    }) as React.ReactElement,
  );

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

// buildReceiverBlocks() lives in src/lib/receiver-notify.ts so the cron
// route can share it. See that file for the two-pass status computation.

/**
 * POST /api/receiver/notify
 * Body: { delivery_date: "YYYY-MM-DD", mark_fulfilled?: boolean }
 *
 * Builds the per-receiver "today's incoming" summary by joining orders +
 * deliveries for the given delivery date, computes ready/short/pending/extra
 * status per item (same logic as the /receiver dashboard), and emails every
 * active receiver.
 *
 * When mark_fulfilled = true (default) submitted or in-progress orders for
 * the date are marked fulfilled before the
 * email is rendered — so the "Finish & Send" button closes pick-and-pack
 * and notifies the receiver in a single tap.
 *
 * Intended trigger: admin's "Finish & Send" button on the orders dashboard
 * after pick-and-pack is done with shortages annotated. Admin only.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;
  const user = auth.user;

  let body: { delivery_date: string; mark_fulfilled?: boolean };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const { delivery_date } = body;
  // Default to true — the button is "Finish & Send" so closing the orders
  // is the natural side effect. Pass false to send a heads-up without
  // moving the orders out of in-progress.
  const markFulfilled = body.mark_fulfilled !== false;

  if (!delivery_date || !/^\d{4}-\d{2}-\d{2}$/.test(delivery_date)) {
    return NextResponse.json({ error: "delivery_date required (YYYY-MM-DD)" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Optionally close out any open orders for this date so they move to
  // 'fulfilled' status. Done BEFORE the data join so the email reflects
  // the post-finish state.
  //
  // Auto-fill quantity_fulfilled for any non-shorted line that's still NULL
  // — same fix the PATCH /api/orders/[orderId] handler applies. Without
  // this, lines admin never tapped (because they weren't shorted) stay at
  // NULL and the receiver email computes them as "pending" instead of
  // "ready" even though they'll be delivered in full.
  const incomplete = () => NextResponse.json({error:"Could not verify all orders. Check the saved quantities before retrying. No email was sent."},{status:503});
  let fulfilledCount = 0;
  if (markFulfilled) {
    const { data: openOrders, error:orderError } = await (admin as any)
      .from("orders")
      .select("id")
      .eq("delivery_date", delivery_date)
      .in("status", ["submitted","in_progress"]);
    if (orderError || !openOrders) return incomplete();
    const ids = (openOrders ?? []).map((o: any) => o.id);
    if (ids.length > 0) {
      // 1. Auto-fill quantity_fulfilled = quantity_requested for non-shorted
      //    lines on these orders that don't have an explicit fulfilled qty.
      const { data: openLines, error:lineError } = await (admin as any)
        .from("order_items")
        .select("id, quantity_requested")
        .in("order_id", ids)
        .eq("is_shorted", false)
        .is("quantity_fulfilled", null);
      if (lineError || !openLines) return incomplete();
      for (const line of (openLines ?? []) as Array<{ id: string; quantity_requested: number }>) {
        const {error:writeError} = await (admin as any)
          .from("order_items")
          .update({ quantity_fulfilled: line.quantity_requested })
          .eq("id", line.id).is("quantity_fulfilled",null).eq("is_shorted",false);
        if (writeError) return incomplete();
      }
      // 2. Then flip the orders to 'fulfilled'.
      const { error: fErr, data:fulfilledRows } = await (admin as any)
        .from("orders")
        .update({ status: "fulfilled" })
        .in("id", ids).in("status",["submitted","in_progress"]).select("id");
      if (fErr || !fulfilledRows || fulfilledRows.length !== ids.length) return incomplete();
      fulfilledCount = fulfilledRows.length;
    }
  }

  // Build per-restaurant blocks via the shared two-pass status computation
  // (same helper the GET /preview path and the cron route use, so the
  // three send paths can never drift in how they read the data).
  const restaurantBlocks = await buildReceiverBlocks(delivery_date).catch(()=>null);
  if (!restaurantBlocks) return incomplete();
  if (restaurantBlocks.length === 0) {
    return NextResponse.json({
      error: "No orders or deliveries for this date — nothing to send",
    }, { status: 422 });
  }

  const notice = await sendReceiverNotice(delivery_date,restaurantBlocks,user.id,fulfilledCount);
  if (!notice.ok) return NextResponse.json({error:notice.error,fulfilled_orders:fulfilledCount},{status:notice.status});
  return NextResponse.json({
    delivery_date, sent_to:notice.succeeded, succeeded:notice.succeeded, failed:notice.failed,
    fulfilled_orders:fulfilledCount, results:notice.results, warning:notice.warning,
  });
}
