import { describe, expect, it } from "vitest";
import { isReceiptPath } from "@/lib/receipts";
import { receiptKind, ticketSql } from "../../scripts/attach-receipt.mjs";

const pdf = Buffer.from("%PDF-1.4 test");
const base = { data: pdf, name: "Order 1's receipt.pdf", expenseId: "0d6fad0e-5572-4ca7-99ac-826147613932", month: "2026-12", token: "ab".repeat(32), stamp: 1782000000000 };

describe("attach-receipt tickets", () => {
  it("makes a path the site accepts and escapes the name", () => {
    const sql: string = ticketSql(base);
    const path = sql.match(/'(2026-12\/[^']+)'/)?.[1];
    expect(isReceiptPath(path)).toBe(true);
    expect(sql).toContain("'Order 1''s receipt.pdf'");
  });
  it("never puts the token in the SQL", () => {
    expect(ticketSql(base)).not.toContain(base.token);
  });
  it("reads the type from the bytes and refuses anything else", () => {
    expect(receiptKind(pdf)).toEqual({ type: "application/pdf", ext: "pdf" });
    expect(receiptKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.type).toBe("image/jpeg");
    expect(() => ticketSql({ ...base, data: Buffer.from("<html>") })).toThrow();
    expect(() => ticketSql({ ...base, expenseId: "x' or 1=1" })).toThrow();
    expect(() => ticketSql({ ...base, month: "2026-13" })).toThrow();
  });
});
