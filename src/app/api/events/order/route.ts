import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/api-auth";
import { submissionRequest } from "@/lib/order/submission-request";
import { recordOrderAudit } from "@/lib/order-audit";
import { resolveOrderUnitPrice } from "@/lib/pricing";
import { MAX_LINE_TEXT, capText, isIsoDate, validateLineOptions } from "@/lib/order-line-validation";
import { sendOrderSubmittedEmail } from "@/lib/email";
import { buildOrderEmailItems } from "@/lib/order/email-lines";
import { todayPacific, minOrderableDatePacific, ORDER_CUTOFF_LABEL, FARM_TIMEZONE } from "@/lib/utils";

/**
 * POST /api/events/order — Events-team order submission.
 *
 * The Events team has its own ordering system (separate from the chef /order +
 * /events request flows). Unlike chefs, they pick BOTH:
 *   • event_date    — the day of the event itself
 *   • delivery_date — when the items should be delivered (drives availability,
 *                     harvest, and the admin orders dashboard)
 *
 * Submissions are AUTO-CONFIRMED: they land straight in the orders system for
 * the chosen delivery date. Each new submission is a distinct event order.
 *
 * Gating: only the shared Events account (restaurant slug 'events') may post
 * here. The Events restaurant id is derived server-side from the session — the
 * client never supplies a restaurant id.
 *
 * Items are validated against published Events availability for the delivery
 * date (the same scoped, anti-tamper check the chef route uses).
 */
export async function POST(request: Request) {
  const supabase = await createClient();

  const auth = await requireUser(supabase);
  if (!auth.ok) return auth.response;
  const user = auth.user;

  // Resolve the caller's restaurant and confirm it's the Events account. The
  // restaurant id is taken from the membership row, never from the request, so
  // a chef can't post an event order against another restaurant.
  const { data: membership } = await (supabase as any)
    .from("restaurant_users")
    .select("restaurant_id, restaurants(id, name, slug)")
    .eq("user_id", user.id)
    .single();

  const restaurant = membership?.restaurants;
  if (!restaurant || restaurant.slug !== "events") {
    return NextResponse.json(
      { error: "This ordering system is for the Events team only." },
      { status: 403 },
    );
  }
  const restaurantId: string = restaurant.id;

  let body: {
    delivery_date?: string;
    event_date?: string;
    event_name?: string | null;
    freeform_notes?: string | null;
    idempotency_key?: string | null;
    items?: {
      availability_item_id: string;
      quantity: number;
      unit_type?: string | null;
      size_label?: string | null;
      color_key?: string | null;
      variety_key?: string | null;
      /** The "Add a note..." text on the line (same column chefs' notes use). */
      notes?: string | null;
    }[];
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const {
    delivery_date,
    event_date,
    event_name,
    freeform_notes,
    idempotency_key,
    items,
  } = body;

  if (!delivery_date || !event_date || !Array.isArray(items)) {
    return NextResponse.json(
      { error: "Missing required fields: delivery_date, event_date, items" },
      { status: 400 },
    );
  }

  if (!isIsoDate(delivery_date) || !isIsoDate(event_date)) {
    return NextResponse.json({ error: "Dates must be YYYY-MM-DD." }, { status: 400 });
  }

  // What the event is, when it is, and when it's delivered are all required.
  const eventLabel = (event_name ?? "").trim().slice(0, MAX_LINE_TEXT);
  if (!eventLabel) {
    return NextResponse.json(
      { error: "Tell us what the event is (event name is required)." },
      { status: 400 },
    );
  }

  if (typeof idempotency_key !== "string" || !idempotency_key.trim() || idempotency_key.length > 200) {
    return NextResponse.json({error:"Refresh the event order form before submitting."},{status:400});
  }
  const today = todayPacific();
  if (event_date < today) {
    return NextResponse.json(
      { error: "The event date must be today or later." },
      { status: 400 },
    );
  }

  // Only positive-quantity lines are persisted. Reject an all-empty submission
  // so we never create a phantom order with no items.
  const ordered = items.filter(
    (i) => i && typeof i.quantity === "number" && i.quantity > 0 && i.availability_item_id,
  );
  if (ordered.length === 0) {
    return NextResponse.json(
      { error: "Add at least one item before submitting." },
      { status: 400 },
    );
  }

  // Delivery date must be a real, open delivery date.
  const { data: deliveryDate } = await (supabase as any)
    .from("delivery_dates")
    .select("id, ordering_open")
    .eq("date", delivery_date)
    .single();

  if (!deliveryDate?.ordering_open) {
    return NextResponse.json(
      { error: "Ordering is closed for this delivery date." },
      { status: 409 },
    );
  }

  // Ordering cutoff backstop: after 3:30 PM Pacific today's harvest is done, so
  // a delivery for today (or any past date) is no longer accepted even if
  // the date row is still marked open — the order rolls to the next harvest
  // day. (The event date above may still be today; only delivery is gated.)
  if (delivery_date < minOrderableDatePacific()) {
    return NextResponse.json(
      {
        error: `Delivery for ${delivery_date} has closed (orders after ${ORDER_CUTOFF_LABEL} go to the next harvest day). Please pick the next delivery date.`,
      },
      { status: 409 },
    );
  }

  // Validate every line against published Events availability for this date —
  // don't trust client-supplied availability ids (a tampered id could point at
  // another restaurant, date, or an unavailable item). Pull pricing inputs so
  // we can freeze the per-unit price onto each line.
  const submittedIds = ordered.map((i) => i.availability_item_id);
  const { data: availItems } = await (supabase as any)
    .from("availability_items")
    .select(
      "id, available_units, available_sizes, available_colors, available_varieties, " +
        "item:items(name, default_price, unit_prices, size_prices, unit_type, size, color, variety)",
    )
    .eq("restaurant_id", restaurantId)
    .eq("delivery_date", delivery_date)
    .neq("status", "unavailable")
    .in("id", submittedIds);

  const availInfo = new Map<
    string,
    {
      unitPrices: Record<string, number>;
      defaultPrice: number | null;
      sizePrices: Record<string, number> | null;
      firstUnit: string | null;
    }
  >(
    (availItems ?? []).map((a: any) => [
      a.id,
      {
        unitPrices: (a.item?.unit_prices ?? {}) as Record<string, number>,
        defaultPrice: typeof a.item?.default_price === "number" ? a.item.default_price : null,
        sizePrices: (a.item?.size_prices ?? null) as Record<string, number> | null,
        firstUnit: String(a.item?.unit_type ?? "").split(",")[0]?.trim() || null,
      },
    ]),
  );

  const tampered = submittedIds.filter((id) => !availInfo.has(id));
  if (tampered.length > 0) {
    return NextResponse.json(
      {
        error:
          "Some items are no longer available for this delivery date. Reload the page and re-add them.",
      },
      { status: 400 },
    );
  }

  // Unit / size pick the frozen price tier — they must be real options for
  // this row (see src/lib/order-line-validation.ts).
  for (const i of ordered) {
    const row = (availItems ?? []).find((a: any) => a.id === i.availability_item_id);
    if (!row?.item) continue;
    const problem = validateLineOptions(row, i, row.item.name ?? "an item");
    if (problem) {
      return NextResponse.json({ error: `${problem} Reload the page and re-add it.` }, { status: 400 });
    }
  }

  // Build each order_items line, freezing the per-unit price.
  const lines = ordered.map((i) => {
    const info = availInfo.get(i.availability_item_id);
    const unit = (i.unit_type ?? null) || info?.firstUnit || null;
    return {
      availability_item_id: i.availability_item_id,
      quantity_requested: i.quantity,
      unit_price_at_order: resolveOrderUnitPrice(info, unit, i.size_label ?? null),
      unit_type: unit,
      size_label: capText(i.size_label),
      color_key: capText(i.color_key),
      variety_key: capText(i.variety_key),
      menu_section: null,
      // Was silently dropped before 2026-10-27 — the form showed the box,
      // the API never read it (the chef flow had the same bug; migration 080).
      notes: capText(i.notes),
      created_by: user.id,
    };
  });

  // Compose the notes so the event context is visible everywhere the order
  // shows (the admin dashboard already renders freeform_notes); the structured
  // event_date / event_name columns are stored on the row too.
  const eventLine = `Event: ${eventLabel} — ${event_date}`;
  const userNote = (freeform_notes ?? "").trim().slice(0, 2000);
  const composedNotes = userNote ? `${eventLine}\n\n${userNote}` : eventLine;

  const admin = createAdminClient(user.id);
  const { data: submitted, error: submitError } = await (admin as any).rpc("submit_event_order_v1", {
    p_actor: user.id, p_kitchen: restaurantId, p_date: delivery_date, p_event: event_date,
    p_name: eventLabel, p_notes: composedNotes, p_lines: lines, p_token: idempotency_key,
    p_request: submissionRequest({restaurant:restaurantId, date:delivery_date, eventDate:event_date,
      eventName:eventLabel, lines:ordered, notes:userNote}),
  });
  if (submitError || !submitted?.order_id) {
    const message = String(submitError?.message ?? "");
    if (message.includes("SUBMISSION_CHANGED")) return NextResponse.json({
      error:"This event was already submitted with different details. Check your order history before submitting a new event.",
    },{status:409});
    if (message.includes("ORDERING_CLOSED") || message.includes("AVAILABILITY_CHANGED"))
      return NextResponse.json({error:"Event availability changed. Reload the menu before submitting."},{status:409});
    console.error("Events order transaction failed", submitError);
    return NextResponse.json({error:"Could not confirm the event order. Retry the same submission."},{status:503});
  }
  const orderId: string = submitted.order_id;
  if (submitted.replayed) return NextResponse.json({data:{orderId},error:null});

  const { data: actorProfile } = await (supabase as any)
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .single();
  const actorName: string | null = actorProfile?.full_name ?? null;

  await recordOrderAudit(admin, {
    orderId: orderId as string,
    restaurantId,
    deliveryDate: delivery_date,
    actorId: user.id,
    actorName,
    action: "submitted",
    detail: { delivery_date, event_date, event_name: eventLabel || null, item_count: lines.length },
  });

  try {
    const orderedAvailIds = lines.map((l) => l.availability_item_id);
    const { data: availDetails } = await (admin as any)
      .from("availability_items")
      .select("id, item:items(name, unit_type)")
      .in("id", orderedAvailIds);
    const nameMap = new Map((availDetails ?? []).map((a: any) => [a.id, a.item]));
    const emailItems = buildOrderEmailItems(lines, nameMap as any);
    await sendOrderSubmittedEmail({
      restaurantName: `Events${eventLabel ? ` · ${eventLabel}` : ""}`,
      chefName: actorName ?? "Events team",
      deliveryDate: delivery_date,
      items: emailItems,
      freeformNotes: composedNotes,
      submittedAt: new Date().toLocaleString("en-US", { timeZone: FARM_TIMEZONE }),
    });
  } catch (emailErr) {
    console.error("[EMAIL] Failed to send events order notification:", emailErr);
  }

  return NextResponse.json({ data: { orderId: orderId as string }, error: null }, { status: 200 });
}
