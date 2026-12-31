import type { createAdminClient } from "@/lib/supabase/admin";
import { ADMIN_EMAIL } from "@/lib/constants";
import { reportRows } from "@/lib/reports/complete";
import { RECEIPTS_RECIPIENT_KEY, goesInReceiptEmail, isReceiptPath, monthBounds, receiptsSentKey, type ReceiptExpense } from "@/lib/receipts";

type AdminClient = ReturnType<typeof createAdminClient>;

export interface ReceiptMonth {
  month: string;
  /** Every expense of the month, oldest first. */
  expenses: (ReceiptExpense & { receipt_name: string | null })[];
  /** Who the receipts go to; null until it is set. */
  recipient: string | null;
  /** Who is copied and gets the reminders. */
  adminEmail: string;
  /** When the month was sent, and what went; null = not sent yet. */
  sent: { sentAt: string; to: string; count: number; total: number } | null;
}

/** A month's expenses with their receipts, who they go to, and whether the month was already sent. */
export async function loadReceiptMonth(admin: AdminClient, month: string): Promise<ReceiptMonth> {
  const { start, end } = monthBounds(month);
  const [expensesRes, settingsRes] = await Promise.all([
    reportRows((lo, hi) => admin.from("farm_expenses")
      .select("id, date, vendor, category, description, amount, receipt_path, receipt_name, receipt_type, receipt_send, receipt_in_person")
      .gte("date", start)
      .lte("date", end)
      .order("date", { ascending: true })
      .order("created_at", { ascending: true }).order("id").range(lo, hi)),
    admin.from("farm_settings").select("key, value").in("key", [RECEIPTS_RECIPIENT_KEY, receiptsSentKey(month), "email_admin"]),
  ]);
  if (settingsRes.error || !settingsRes.data) throw new Error("Could not verify prior receipt mail.");
  const setting = (key: string) => settingsRes.data?.find((r) => r.key === key)?.value?.trim() || null;
  let sent: ReceiptMonth["sent"] = null;
  try {
    const raw = setting(receiptsSentKey(month));
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (parsed && typeof parsed.sentAt === "string") {
      sent = { sentAt: parsed.sentAt, to: String(parsed.to ?? ""), count: Number(parsed.count) || 0, total: Number(parsed.total) || 0 };
    }
  } catch {
    throw new Error("Could not verify the previous receipt email.");
  }
  return {
    month,
    expenses: (expensesRes.data ?? []).map((e) => ({ ...e, amount: Number(e.amount) || 0, receipt_path: isReceiptPath(e.receipt_path) ? e.receipt_path : null })),
    recipient: setting(RECEIPTS_RECIPIENT_KEY),
    adminEmail: setting("email_admin") ?? ADMIN_EMAIL,
    sent,
  };
}

/** The receipts that go in the month's email: a file is attached, the tick is on, and it was not handed over in person. */
export function receiptsToSend(month: ReceiptMonth) {
  return month.expenses.filter(goesInReceiptEmail);
}
