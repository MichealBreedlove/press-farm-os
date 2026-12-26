import { describe, expect, it } from "vitest";
import {
  batchBySize,
  goesInReceiptEmail,
  needsReceipt,
  receiptFieldsFromBody,
  isLastDayOfMonth,
  receiptReminderKind,
  isReceiptPath,
  monthBounds,
  receiptAttachmentName,
  receiptStoragePath,
  receiptsEmail,
  withoutPrices,
  sanitizeReadReceipt,
} from "@/lib/receipts";

const row = (over = {}) => ({ id: "e1", date: "2026-12-03", vendor: "Home Depot", category: "Supplies", description: "Frost cloth", amount: 45.2, receipt_path: "2026-12/hd-1.pdf", ...over });

describe("receipt paths", () => {
  it("takes the ending from the media type, never the file name", () => {
    expect(receiptStoragePath("2026-12", "Home Depot Order.html", "application/pdf", 7)).toBe("2026-12/home-depot-order-7.pdf");
    expect(receiptStoragePath("2026-12", "IMG_0042.HEIC", "image/heic", 7)).toBe("2026-12/img-0042-7.heic");
    expect(receiptStoragePath("2026-12", "x.exe", "application/x-msdownload", 7)).toBeNull();
  });
  it("accepts only paths this site makes", () => {
    expect(isReceiptPath("2026-12/home-depot-order-7.pdf")).toBe(true);
    expect(isReceiptPath("../item-photos/a.jpg")).toBe(false);
    expect(isReceiptPath("2026-13/a.pdf")).toBe(false);
    expect(isReceiptPath("2026-12/a.html")).toBe(false);
  });
});

describe("a receipt given in person", () => {
  it("is neither emailed nor missing, with or without a file", () => {
    for (const receipt_path of [null, "2026-12/hd-1.pdf"]) {
      const e = row({ receipt_path, receipt_send: true, receipt_in_person: true });
      expect(goesInReceiptEmail(e)).toBe(false);
      expect(needsReceipt(e)).toBe(false);
    }
  });
  it("goes back to what it was when unticked", () => {
    expect(goesInReceiptEmail(row({ receipt_in_person: false }))).toBe(true);
    expect(goesInReceiptEmail(row({ receipt_send: false }))).toBe(false);
    expect(needsReceipt(row({ receipt_path: null, receipt_in_person: false }))).toBe(true);
  });
  it("saves only a true or false tick", () => {
    expect(receiptFieldsFromBody({ receipt_in_person: true })).toEqual({ values: { receipt_in_person: true }, error: null });
    expect(receiptFieldsFromBody({ receipt_in_person: "yes" }).error).toBeTruthy();
  });
});

describe("months", () => {
  it("knows a month's last day", () => {
    expect(monthBounds("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(isLastDayOfMonth("2026-12-31")).toBe(true);
    expect(isLastDayOfMonth("2026-12-30")).toBe(false);
    expect(receiptReminderKind("2026-12-29")).toBe("early");
    expect(receiptReminderKind("2026-12-31")).toBe("last");
    expect(receiptReminderKind("2026-12-30")).toBeNull();
    expect(receiptReminderKind("2027-02-26")).toBe("early");
  });
});

describe("the email", () => {
  it("names each file so the attachments read in list order", () => {
    expect(receiptAttachmentName(row(), 0)).toBe("01 2026-12-03 Home Depot.pdf");
    expect(receiptAttachmentName(row({ vendor: null, receipt_path: "2026-12/a.jpg" }), 11)).toBe("12 2026-12-03 receipt.jpg");
  });
  it("keeps every file and splits only when a batch would be too big", () => {
    const files = [{ bytes: 6 }, { bytes: 6 }, { bytes: 6 }, { bytes: 20 }, { bytes: 1 }];
    expect(batchBySize(files, 12).map((b) => b.map((f) => f.bytes))).toEqual([[6, 6], [6], [20], [1]]);
    expect(batchBySize([], 12)).toEqual([]);
  });
  it("says which month and escapes what was typed", () => {
    const mail = receiptsEmail({ month: "2026-12", rows: [row({ vendor: "A&B <Co>" })], monthCount: 1, part: 1, parts: 1 });
    expect(mail.subject).toBe("Press Farm receipts — December 2026");
    expect(mail.html).toContain("A&amp;B &lt;Co&gt;");
    const split = receiptsEmail({ month: "2026-12", rows: [row()], monthCount: 4, part: 2, parts: 2, test: true });
    expect(split.subject).toBe("[TEST] Press Farm receipts — December 2026 (2 of 2)");
    expect(split.text).toContain("1 of the 4 farm receipts");
  });
});

describe("the signature on the month's email", () => {
  it("closes both versions once, after the receipts", () => {
    const mail = receiptsEmail({ month: "2026-12", rows: [row()], monthCount: 1, part: 1, parts: 1 });
    expect(mail.text.endsWith("O 707-967-0550\nwww.pressnapavalley.com | @pressnapavalley")).toBe(true);
    expect(mail.text.match(/Micheal Breedlove/g)).toHaveLength(1);
    expect(mail.html.match(/MICHEAL BREEDLOVE/g)).toHaveLength(1);
    expect(mail.html).toMatch(/src="https?:\/\/[^"]+\/assets\/restaurants\/press\.png"/);
    expect(mail.html.indexOf("Culinary Farm Manager")).toBeGreaterThan(mail.html.indexOf("Home Depot"));
  });
});

describe("no prices in the month's email", () => {
  it("takes prices out of a description and keeps the rest", () => {
    expect(withoutPrices("2027 seeds and trays. Order 12: seeds $913.40, 20 domes $1,159.00, 4 cases of 24 trays $519.00, sales tax $123.33")).toBe("2027 seeds and trays. Order 12: seeds, 20 domes, 4 cases of 24 trays");
    expect(withoutPrices("4G backpack sprayer (after $6.00 military discount)")).toBe("4G backpack sprayer");
    expect(withoutPrices("Neem Max 8 oz, grass seed (2)")).toBe("Neem Max 8 oz, grass seed (2)");
    expect(withoutPrices(null)).toBe("");
  });
  it("shows no amount in the subject, either body or a file name", () => {
    const e = row({ description: "Frost cloth $45.20" });
    const mail = receiptsEmail({ month: "2026-12", rows: [e], monthCount: 1, part: 1, parts: 1 });
    for (const part of [mail.subject, mail.text, mail.html, receiptAttachmentName(e, 0)]) {
      expect(part).not.toMatch(/\$|45\.20|Total|Amount/);
    }
  });
});

describe("sanitizeReadReceipt", () => {
  const cats = ["Seeds", "Supplies", "Other"];
  it("keeps what is sound and empties what is not", () => {
    expect(sanitizeReadReceipt({ vendor: " Home Depot ", date: "2026-12-03", total: "45.199", category: "supplies", description: "Frost cloth" }, cats, "2026-12-07")).toEqual({
      vendor: "Home Depot", date: "2026-12-03", amount: 45.2, category: "Supplies", description: "Frost cloth",
    });
    expect(sanitizeReadReceipt({ date: "2027-01-01", total: -4, category: "Snacks" }, cats, "2026-12-07")).toEqual({
      vendor: null, date: null, amount: null, category: null, description: null,
    });
    expect(sanitizeReadReceipt(null, cats, "2026-12-07").amount).toBeNull();
  });
});
