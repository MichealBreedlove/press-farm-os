"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { clearConfirmedDraft, parseDraft, readDraftText } from "@/lib/order/chef-draft";
import { useDraftReady } from "@/components/order/useDraftReady";
import { useRouter } from "next/navigation";
import { UNIT_LABELS } from "@/lib/constants";
import { formatSizeLabel } from "@/lib/leaf-sizes";
import { flowerImageForName } from "@/lib/flower-images";
import { DeliveryWeatherBanner } from "@/components/shared/DeliveryWeatherBanner";
import type { UnitType } from "@/types";

/**
 * /order/review — Order review before submit (Client Component)
 *
 * Reads order data from sessionStorage, shows summary,
 * and submits to POST /api/orders on confirm.
 */
export function OrderReview({ actorId }: { actorId: string }) {
  const ready = useDraftReady();
  if (!ready) return <main role="status" className="p-6 text-farm-muted">Loading order…</main>;
  return <ReviewSnapshot key={actorId} actorId={actorId} />;
}

function ReviewSnapshot({ actorId }: { actorId: string }) {
  const router = useRouter();
  const [raw] = useState(readDraftText);
  const [orderData] = useState(() => parseDraft(raw, actorId));
  const sending = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedOrderId, setSavedOrderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!orderData || !raw) {
    return (
      <main className="min-h-screen bg-farm-cream flex items-center justify-center px-6">
        <div className="text-center max-w-sm">
          <p className="section-eyebrow text-farm-muted mb-2">Order session expired</p>
          <h1 className="font-display text-2xl text-farm-dark mb-3">Nothing to review yet</h1>
          <p className="text-sm text-farm-muted mb-6 leading-relaxed">
            Your order wasn&apos;t carried over — this can happen after a reload or
            in a new tab. Head back and add your items again.
          </p>
          <button onClick={() => router.replace("/order")} className="btn-primary px-6 py-3 text-sm">
            Back to order form
          </button>
        </div>
      </main>
    );
  }

  const { items, freeformNotes, deliveryDateFormatted, restaurantId, deliveryDate, editingOrderId, addingToOrderId, idempotencyKey } = orderData;
  const isEditing = !!editingOrderId;
  // The route merges a non-edit submit into the date's existing order; the
  // form already said so, and the button here should match.
  const isAdding = !isEditing && !!addingToOrderId;
  // Back keeps the chef on the date they chose. Without ?date= the form
  // falls to the next open date, the draft (keyed by date) doesn't restore,
  // and a Saturday order looks like it vanished.
  const backHref = isEditing
    ? "/order?edit=" + encodeURIComponent(editingOrderId!)
    : "/order?date=" + deliveryDate + (orderData.reorderId ? "&reorder=" + encodeURIComponent(orderData.reorderId) : "");

  async function handleSubmit() {
    if (sending.current || !orderData || !raw) return;
    if (readDraftText() !== raw) {
      setError("The review changed or expired. Go back and check the current order before sending.");
      return;
    }
    sending.current = true;
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          draft_actor_id: actorId,
          restaurant_id: restaurantId,
          delivery_date: deliveryDate,
          items: items.map((item) => ({
            availability_item_id: item.availabilityItemId,
            quantity: item.quantity,
            unit_price: item.unitPrice,
            unit_type: item.unitType,
            size_label: item.sizeLabel,
            color_key: item.colorKey,
            variety_key: item.varietyKey,
            menu_section: item.menuSection,
            // Older sessionStorage payloads predate chefNote — send nothing.
            notes: item.chefNote || undefined,
          })),
          freeform_notes: freeformNotes || undefined,
          // Tells the API "this is an explicit edit — replace items".
          // Without it, a second submission for an existing date MERGES
          // (sums qty for matching lines, appends new ones) instead of
          // wiping the prior order.
          editing_order_id: editingOrderId ?? null,
          editing_order_revision: orderData.editingOrderRevision ?? null,
          // Same token across retries of THIS submission — makes a lost-
          // response retry a no-op instead of doubling the order.
          idempotency_key: idempotencyKey ?? null,
        }),
      });

      const json = await res.json();

      if (!res.ok || json?.error) {
        setSavedOrderId(typeof json?.savedOrderId === "string" ? json.savedOrderId : null);
        setError(typeof json?.error === "string" ? json.error : "Could not confirm submission. Retry this review.");
        sending.current = false;
        setIsSubmitting(false);
        return;
      }

      // Only clear the draft after the server acknowledges a specific order.
      const placedId = json?.data?.orderId;
      if (res.redirected || typeof placedId !== "string" || !placedId) throw new Error();
      clearConfirmedDraft(raw, deliveryDateFormatted);
      router.push("/history/" + encodeURIComponent(placedId) + "?placed=1");
    } catch {
      sending.current = false;
      setError("Could not confirm submission. Check your connection and retry this review.");
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-farm-cream pb-32">
      <header className="page-header flex items-center gap-3">
        <button
          onClick={() => router.push(backHref)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-white/70 hover:text-white -ml-2"
          disabled={isSubmitting}
          aria-label="Go back"
        >
          ‹
        </button>
        <div>
          <h1 className="page-title">{isEditing ? "Review Changes" : "Review Order"}</h1>
          <p className="text-sm text-white/80">{orderData.restaurantName} · {deliveryDateFormatted}</p>
        </div>
      </header>

      <div className="px-4 py-5 space-y-4">
        <DeliveryWeatherBanner
          deliveryDate={deliveryDate}
          deliveryDateFormatted={deliveryDateFormatted}
        />

        {/* Order items */}
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-50">
            <p className="section-eyebrow with-flower text-farm-muted">Items · {items.length}</p>
          </div>
          <ul className="divide-y divide-gray-50">
            {items.map((item, idx) => {
              const flowerSrc = flowerImageForName(item.itemName);
              // Composite React key — chefs can order multiple sizes/colors of
              // the same availability_item_id; bare id alone collides.
              const liKey = `${item.availabilityItemId}__${item.unitType}__${item.sizeLabel ?? ""}__${item.colorKey ?? ""}__${item.varietyKey ?? ""}__${idx}`;
              return (
                <li key={liKey} className="px-4 py-3">
                  <div className="flex items-start gap-3">
                    {flowerSrc && (
                      <div className="w-12 h-12 rounded-lg bg-farm-cream border border-farm-dark/5 flex items-center justify-center flex-shrink-0">
                        <Image src={flowerSrc} width={36} height={36} alt="" aria-hidden="true" className="w-9 h-9 object-contain" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-farm-dark truncate">{item.itemName}</p>
                      <p className="text-xs text-farm-muted mt-0.5">
                        {UNIT_LABELS[item.unitType as UnitType] ?? item.unitType} container
                        {item.sizeLabel ? ` · ${formatSizeLabel(item.sizeLabel, item.category)}` : ""}
                      </p>
                      {item.varietyKey && (
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                          {item.varietyKey.split(",").map((v) => v.trim()).filter(Boolean).map((v) => (
                            <span key={v} className="text-[10px] bg-pf-master-blue/[0.08] text-pf-master-blue px-2 py-0.5 rounded-full">
                              {v}
                            </span>
                          ))}
                        </div>
                      )}
                      {item.colorKey && (
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                          {item.colorKey.split(",").map((c) => c.trim()).filter(Boolean).map((c) => (
                            <span key={c} className="text-[10px] bg-pf-master-violet/[0.08] text-pf-master-violet px-2 py-0.5 rounded-full">
                              {c}
                            </span>
                          ))}
                        </div>
                      )}
                      {item.chefNote && (
                        <p className="text-xs text-farm-dark/80 italic mt-1 whitespace-pre-wrap break-words">
                          &ldquo;{item.chefNote}&rdquo;
                        </p>
                      )}
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-semibold text-farm-dark">
                        &times; {item.quantity}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="px-4 py-3 border-t border-gray-100 flex justify-between items-center bg-farm-cream/40">
            <span className="text-sm font-semibold text-farm-dark">Total Items</span>
            <span className="text-base font-bold text-farm-dark">{items.length}</span>
          </div>
        </div>

        {isAdding && (
          <p className="text-xs text-pf-master-blue leading-snug px-1">
            These lines will be added to the order you already have for this date.
          </p>
        )}

        {/* Notes */}
        {freeformNotes && (
          <div className="card px-4 py-4">
            <p className="section-eyebrow with-flower text-farm-muted mb-1.5">Notes for Press Farm</p>
            <p className="text-sm text-farm-dark whitespace-pre-wrap leading-relaxed">{freeformNotes}</p>
          </div>
        )}

        {/* Error message */}
        {error && (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            <p className="text-sm text-red-700">{error}</p>
            {savedOrderId && <button type="button" className="underline py-2"
              onClick={() => router.push(`/history/${encodeURIComponent(savedOrderId)}`)}>View saved order</button>}
          </div>
        )}
      </div>

      {/* Sticky action buttons */}
      <div className="fixed bottom-nav-safe inset-x-0 bg-white shadow-nav px-4 py-3 z-40">
        <div className="flex gap-3 max-w-2xl mx-auto">
          <button
            onClick={() => router.push(backHref)}
            disabled={isSubmitting}
            className="btn-ghost flex-1 bg-white border border-farm-dark/10 text-sm py-3"
          >
            Back
          </button>
          <button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="btn-primary flex-[2] text-sm py-3"
          >
            {isSubmitting
              ? (isEditing ? "Updating..." : isAdding ? "Adding..." : "Submitting...")
              : (isEditing ? "Update Order" : isAdding ? "Add to Order" : "Submit Order")}
          </button>
        </div>
      </div>
    </main>
  );
}
