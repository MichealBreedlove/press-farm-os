/**
 * Receipts on expenses, and the month's receipts sent to purchasing.
 *
 * A receipt is a photo or a downloaded file kept with its expense in the
 * PRIVATE `receipts` bucket. Once a month the receipts are gathered into an
 * email that is sent only when Micheal presses the button. Pure; tested in
 * tests/lib/receipts.test.ts.
 */

import { SIGNATURE_HTML, SIGNATURE_TEXT } from "@/lib/email-signature";

export const RECEIPT_BUCKET = "receipts";
export const RECEIPT_MAX_BYTES = 15 * 1024 * 1024;
/** Attachments per email, before encoding. Resend's ceiling is 40 MB after encoding (about 29 MB of files). */
export const RECEIPT_EMAIL_BYTES = 18 * 1024 * 1024;
export const RECEIPTS_RECIPIENT_KEY = "receipts_recipient";

/** Media type → file ending. Anything else is refused. */
export const RECEIPT_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heic",
  "application/pdf": "pdf",
};

/** Types the reader can look at (an iPhone HEIC it cannot). */
export const READABLE_RECEIPT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export const isMonth = (m: unknown): m is string => typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** First and last day of a month. */
export function monthBounds(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

/** "December 2026". */
export function monthName(month: string): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** True on the last day of its month. */
export function isLastDayOfMonth(date: string): boolean {
  return monthBounds(date.slice(0, 7)).end === date;
}

/** Days before the month's last day that the first reminder goes out. */
export const RECEIPT_EARLY_REMINDER_DAYS = 2;

/**
 * Which reminder a day calls for: "early" two days before the month's last
 * day, "last" on the last day, none otherwise.
 */
export function receiptReminderKind(date: string): "early" | "last" | null {
  const end = monthBounds(date.slice(0, 7)).end;
  if (date === end) return "last";
  const gap = Number(end.slice(8)) - Number(date.slice(8));
  return gap === RECEIPT_EARLY_REMINDER_DAYS ? "early" : null;
}

/** The setting that records a month as sent. */
export const receiptsSentKey = (month: string) => `receipts_sent:${month}`;

const clean = (s: string, max: number) =>
  s
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max);

/**
 * Where a new receipt is stored: "<month>/<name>-<stamp>.<ending>". The
 * ending comes from the media type, never from the file's own name. Null for
 * a type that is not a receipt.
 */
export function receiptStoragePath(month: string, name: string, type: string, stamp: number): string | null {
  const ext = RECEIPT_TYPES[type];
  if (!ext || !isMonth(month)) return null;
  return `${month}/${clean(name, 50) || "receipt"}-${stamp}.${ext}`;
}

/** A path this site made — the only kind an expense may point at. */
export function isReceiptPath(path: unknown): path is string {
  return typeof path === "string" && /^\d{4}-(0[1-9]|1[0-2])\/[a-z0-9-]{1,70}\.(jpg|png|webp|heic|pdf)$/.test(path);
}

export interface ReceiptExpense {
  id: string;
  date: string;
  vendor: string | null;
  category: string;
  description: string | null;
  amount: number;
  receipt_path: string | null;
  receipt_type?: string | null;
  /** Ticked = goes in the month's email. */
  receipt_send?: boolean | null;
  /** Ticked = purchasing was handed the receipt: not emailed, not missing. */
  receipt_in_person?: boolean | null;
}

type ReceiptState = Pick<ReceiptExpense, "receipt_path" | "receipt_send" | "receipt_in_person">;

/** Goes in the month's email: a file is attached, the tick is on, and it was not handed over in person. */
export const goesInReceiptEmail = (e: ReceiptState): boolean => Boolean(e.receipt_path) && e.receipt_send !== false && !e.receipt_in_person;

/** Still needs a receipt: no file, and it was not handed over in person. */
export const needsReceipt = (e: ReceiptState): boolean => !e.receipt_path && !e.receipt_in_person;

/** "01 2026-12-03 Home Depot.pdf" — numbered so the files read in the order of the list. */
export function receiptAttachmentName(e: ReceiptExpense, index: number): string {
  const ext = (e.receipt_path ?? "").split(".").pop() || "pdf";
  const vendor = (e.vendor ?? "receipt").replace(/[^A-Za-z0-9 &'-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "receipt";
  return `${String(index + 1).padStart(2, "0")} ${e.date} ${vendor}.${ext}`;
}

/** Split into groups whose sizes stay under `maxBytes`. One oversized file is a group by itself. Order is kept. */
export function batchBySize<T extends { bytes: number }>(items: T[], maxBytes: number): T[][] {
  const out: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const item of items) {
    if (current.length > 0 && size + item.bytes > maxBytes) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += item.bytes;
  }
  if (current.length > 0) out.push(current);
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const shortDay = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * A description with its prices taken out: "seeds $159.00, 20 domes $31.90,
 * sales tax $8.62" reads "seeds, 20 domes". A bracket that holds a price goes
 * with it.
 */
export function withoutPrices(text: string | null): string {
  return (text ?? "")
    .replace(/\s*\([^()]*\$\s*\d[^()]*\)/g, "")
    .replace(/[,;]?\s*(?:and\s+)?(?:sales\s+)?\btax:?\s*\$\s*\d[\d,]*(?:\.\d+)?/gi, "")
    .replace(/\s*-?\$\s*\d(?:[\d,]*\d)?(?:\.\d+)?/g, "")
    .replace(/\s+([,;.])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s,;:]+$/, "")
    .trim();
}

/**
 * One email of the month's receipts. `rows` are the receipts attached to
 * THIS email; `monthCount` is the whole send. No prices anywhere in it
 * (Micheal 2026-12-26): the attached receipts carry them.
 */
export function receiptsEmail(p: {
  month: string;
  rows: ReceiptExpense[];
  monthCount: number;
  part: number;
  parts: number;
  test?: boolean;
}): { subject: string; text: string; html: string } {
  const label = monthName(p.month);
  const partNote = p.parts > 1 ? ` (${p.part} of ${p.parts})` : "";
  const subject = `${p.test ? "[TEST] " : ""}Press Farm receipts — ${label}${partNote}`;
  const intro =
    p.parts > 1
      ? `Attached are ${p.rows.length} of the ${p.monthCount} farm receipts for ${label} (email ${p.part} of ${p.parts}).`
      : `Attached are the ${p.monthCount} farm receipt${p.monthCount === 1 ? "" : "s"} for ${label}.`;
  const rows = p.rows.map((r) => ({ ...r, about: withoutPrices(r.description) }));
  const lines = rows.map((r) => `${shortDay(r.date)}  ${r.vendor ?? "—"}  ${r.category}${r.about ? `  (${r.about})` : ""}`);
  const text = ["Hi Melissa,", "", intro, "", ...lines, "", "Thank you,", "", SIGNATURE_TEXT].join("\n");
  const cell = 'style="padding:6px 10px;border-bottom:1px solid #e5e0d5;font-size:14px;text-align:left"';
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2a24;max-width:640px">',
    "<p>Hi Melissa,</p>",
    `<p>${esc(intro)}</p>`,
    '<table style="border-collapse:collapse;width:100%">',
    `<tr><th ${cell}>Date</th><th ${cell}>Vendor</th><th ${cell}>Category</th></tr>`,
    ...rows.map(
      (r) =>
        `<tr><td ${cell}><span style="white-space:nowrap">${esc(shortDay(r.date))}</span></td><td ${cell}>${esc(r.vendor ?? "—")}${r.about ? `<br><span style="color:#6b6f68;font-size:12px">${esc(r.about)}</span>` : ""}</td><td ${cell}>${esc(r.category)}</td></tr>`,
    ),
    "</table>",
    "<p>Thank you,</p>",
    SIGNATURE_HTML,
    "</div>",
  ].join("");
  return { subject, text, html };
}

export interface ReadReceipt {
  vendor: string | null;
  date: string | null;
  amount: number | null;
  category: string | null;
  description: string | null;
}

/**
 * Clean what the reader returned before it reaches the form: a real date
 * that is not in the future, an amount above zero, a category the site
 * uses. Anything doubtful becomes empty — the form is checked by hand
 * either way.
 */
export function sanitizeReadReceipt(raw: unknown, categories: readonly string[], today: string): ReadReceipt {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !Number.isNaN(Date.parse(r.date + "T12:00:00Z")) && r.date <= today ? r.date : null;
  const n = typeof r.total === "number" ? r.total : Number(r.total);
  const amount = Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
  const wanted = typeof r.category === "string" ? r.category.trim().toLowerCase() : "";
  const category = categories.find((c) => c.toLowerCase() === wanted) ?? null;
  return { vendor: text(r.vendor, 80), date, amount, category, description: text(r.description, 160) };
}

export interface ReceiptFields {
  receipt_path?: string | null;
  receipt_name?: string | null;
  receipt_type?: string | null;
  receipt_send?: boolean;
  receipt_in_person?: boolean;
}

/**
 * The receipt fields of an expense body, cleaned. Only the keys sent are
 * returned. A path must be one this site made (or null, to take the receipt
 * off); taking it off clears its name and type too.
 */
export function receiptFieldsFromBody(body: Record<string, unknown>): { values: ReceiptFields; error: string | null } {
  const values: ReceiptFields = {};
  if ("receipt_path" in body) {
    if (body.receipt_path === null || body.receipt_path === "") {
      values.receipt_path = null;
      values.receipt_name = null;
      values.receipt_type = null;
    } else if (isReceiptPath(body.receipt_path)) {
      values.receipt_path = body.receipt_path;
      values.receipt_name = typeof body.receipt_name === "string" && body.receipt_name.trim() ? body.receipt_name.trim().slice(0, 200) : null;
      values.receipt_type = typeof body.receipt_type === "string" && RECEIPT_TYPES[body.receipt_type] ? body.receipt_type : null;
    } else {
      return { values: {}, error: "That is not a saved receipt." };
    }
  }
  if ("receipt_send" in body) {
    if (typeof body.receipt_send !== "boolean") return { values: {}, error: "receipt_send must be true or false." };
    values.receipt_send = body.receipt_send;
  }
  if ("receipt_in_person" in body) {
    if (typeof body.receipt_in_person !== "boolean") return { values: {}, error: "receipt_in_person must be true or false." };
    values.receipt_in_person = body.receipt_in_person;
  }
  return { values, error: null };
}
