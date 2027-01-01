import { describe, expect, it, vi } from "vitest";
import { clearConfirmedDraft, formIdentity, parseDraft, placeChefLines, restoreChefDraft } from "@/lib/order/chef-draft";
import type { OrderFormData } from "@/components/order/OrderForm";
import type { AvailabilityItemWithItem } from "@/types";
import { EVENT_MENU_KEY_PREFIX } from "@/lib/constants";

const scope = { actorId: "chef-1", restaurantId: "press", deliveryDate: "2026-12-28" };
const edit = { ...scope, editingOrderId: "order-1", editingOrderRevision: "revision-1" };
const line: OrderFormData["items"][number] = {
  availabilityItemId: "mint", itemName: "Mint", quantity: 3, sizeLabel: null, unitType: "ea",
  colorKey: null, varietyKey: null, chefNote: "", itemNote: "", menuSection: "regular", unitPrice: null,
};
const saved: OrderFormData = {
  ...edit, restaurantName: "PRESS", deliveryDateFormatted: "December 28", items: [line],
  freeformNotes: "", idempotencyKey: "same-retry",
};
const offered = [{ id: "mint", status: "available", item: {
  id: "crop", name: "Mint", unit_type: "ea", is_event_item: true,
} }] as unknown as AvailabilityItemWithItem[];

describe("chef drafts on a shared device", () => {
  it("flags separate colors or varieties that would collapse into one quantity cell", () => {
    const red = { ...line, quantity: 2, colorKey: "red", chefNote: "for garnish" };
    const yellow = { ...line, colorKey: "yellow", varietyKey: "Lemon", chefNote: "for dessert" };
    for (const items of [[red, yellow], [yellow, red]]) {
      expect(placeChefLines(items, offered).conflicts).toEqual(["Mint"]);
      expect(restoreChefDraft({ ...saved, items }, edit, offered)).toEqual({warning:expect.stringContaining("Mint")});
    }
  });
  it("restores the whole draft with separate event notes, including deliberate empty selections", () => {
    const data = { ...saved, items: [line, { ...line, menuSection: "events", chefNote: "small", quantity: 2 }] };
    const parsed = parseDraft(JSON.stringify(data), scope.actorId);
    const result = restoreChefDraft(parsed, edit, offered);
    const eventKey = EVENT_MENU_KEY_PREFIX + "mint";
    expect(result).toMatchObject({ initial: {
      quantities: { mint: 3, [eventKey]: 2 }, splitOpen: { mint: true }, itemNotes: { [eventKey]: "small" },
      itemColors: {}, itemVarieties: {}, freeformNotes: "", token: saved.idempotencyKey,
    } });
  });

  it("keeps additions, reorder sources, dates, kitchens, accounts and edit targets apart", () => {
    for (const target of [scope, { ...scope, reorderId: "past" }, { ...edit, actorId: "chef-2" },
      { ...edit, restaurantId: "understudy" }, { ...edit, deliveryDate: "2026-12-29" },
      { ...edit, editingOrderId: "order-2" }]) {
      expect(formIdentity(target)).not.toBe(formIdentity(edit));
      expect(restoreChefDraft(saved, target, offered)).toBeNull();
    }
    expect(parseDraft(JSON.stringify(saved), "chef-2")).toBeNull();
  });

  it("never stamps an old edit with the latest revision", () => {
    const fresh = { ...edit, editingOrderRevision: "revision-2" };
    expect(restoreChefDraft(saved, fresh, offered)).toEqual({ warning: expect.stringContaining("changed") });
  });

  it("does not turn each into a different single unit or restore only part of an edit", () => {
    const old = { ...saved, items: [line, { ...line, unitType: "lg" }] };
    expect(restoreChefDraft(old, edit, offered)).toEqual({ warning: expect.stringContaining("Mint") });
  });

  it("does not combine a retired unit with the single unit still on the menu", () => {
    const oldLine = { ...line, itemName: "Mint (large)", unitType: "lg", quantity: 7 };
    const current = placeChefLines([oldLine, line], offered);
    expect(current.quantities).toEqual({mint:3});
    expect(current.missing).toEqual(["Mint (large)"]);
    const previous = placeChefLines([{ ...line, unitType:null, menuSection:null }], offered);
    expect(previous.quantities).toEqual({mint:3});
  });

  it("keeps regular and event amounts separate when sizes and units are available", () => {
    const catalog = [{...offered[0], item:{...offered[0].item, unit_type:"sm,lg", size:"Quarter,Palm"}}] as unknown as AvailabilityItemWithItem[];
    const main = { ...line, unitType:"sm", sizeLabel:"Quarter" };
    const event = { ...line, menuSection:"events", unitType:"lg", sizeLabel:"Palm", quantity:5, chefNote:"Reserve" };
    const restored = placeChefLines([main, event], catalog);
    expect(restored.missing).toEqual([]);
    expect(restored.quantities).toEqual({
      "mint__unit:sm__Quarter": 3,
      [EVENT_MENU_KEY_PREFIX + "mint__unit:lg__Palm"]: 5,
    });
    expect(restored.itemNotes[EVENT_MENU_KEY_PREFIX + "mint"]).toBe("Reserve");
  });

  it("rejects incomplete, ownerless and unreadable review data", () => {
    for (const text of [null, "{", "null", "{}", ...[{ actorId: undefined }, { idempotencyKey: "" },
      { items: [] }, { items: [null] }, { items: [{ ...line, quantity: -1 }] }, { editingOrderRevision: null },
    ].map(patch => JSON.stringify({ ...saved, ...patch }))]) {
      expect(parseDraft(text, scope.actorId)).toBeNull();
    }
  });

  it("does not remove another draft or report an accepted order as failed on a storage error", () => {
    const removeItem = vi.fn();
    const fail = () => { throw new Error("storage unavailable"); };
    vi.stubGlobal("sessionStorage", { getItem: () => "newer", removeItem, setItem: fail });
    try {
      clearConfirmedDraft("earlier", "December 28");
      expect(removeItem).not.toHaveBeenCalled();
      removeItem.mockImplementation(fail);
      expect(() => clearConfirmedDraft("newer", "December 28")).not.toThrow();
      expect(removeItem).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
