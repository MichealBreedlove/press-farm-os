import { NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/api-auth";
import { APP_URL, FROM_ADDRESSES } from "@/lib/constants";
import { monthName, needsReceipt, receiptReminderKind } from "@/lib/receipts";
import { loadReceiptMonth, receiptsToSend } from "@/lib/receipts-server";
import { safeResendSend } from "@/lib/resend/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";

/**
 * GET /api/cron/receipts-reminder — runs every afternoon on the 26th–31st
 * (vercel.json) and emails Micheal twice a month: two days before the
 * month's last day, and on the last day. It only reminds. The receipts are
 * sent from /admin/expenses/receipts when he presses the button. A month
 * already sent gets no reminder.
 */
export async function GET(request: Request) {
  const denied = requireCronSecret(request);
  if (denied) return denied;

  const today = todayPacific();
  const kind = receiptReminderKind(today);
  if (!kind) return NextResponse.json({ ok: true, reminded: false, reason: "not a reminder day" });

  const admin = createAdminClient();
  const month = await loadReceiptMonth(admin, today.slice(0, 7));
  if (month.sent) return NextResponse.json({ ok: true, reminded: false, reason: "already sent" });

  const ready = receiptsToSend(month);
  const noReceipt = month.expenses.filter(needsReceipt).length;
  const inPerson = month.expenses.filter((e) => e.receipt_in_person).length;
  const total = ready.reduce((n, r) => n + r.amount, 0);
  const label = monthName(month.month);
  const subject = kind === "last" ? `Receipts for ${label}: last day — review and send` : `Receipts for ${label}: month ends in 2 days`;
  const text = [
    kind === "last" ? `Today is the last day of ${label}.` : `${label} ends in two days.`,
    ``,
    `${ready.length} receipt${ready.length === 1 ? "" : "s"} ticked to send, $${total.toFixed(2)}.`,
    noReceipt > 0 ? `${noReceipt} expense${noReceipt === 1 ? " has" : "s have"} no receipt attached yet.` : `No receipts are missing.`,
    ...(inPerson > 0 ? [`${inPerson} given in person (not in the email).`] : []),
    month.recipient ? `They go to ${month.recipient} when you press Send.` : `No one is set to receive them yet.`,
    ``,
    `Review and send: ${APP_URL}/admin/expenses/receipts?month=${month.month}`,
    ``,
    `Nothing is sent until you press the button.`,
    `— Press Farm`,
  ].join("\n");

  try {
    const res = await safeResendSend({ from: FROM_ADDRESSES.digest, to: month.adminEmail, subject, text });
    if (res.error) throw new Error(res.error.message);
  } catch (err) {
    console.error("[RECEIPTS-REMINDER] failed", err);
    return NextResponse.json({ ok: false, reminded: false, error: String(err) }, { status: 500 });
  }
  return NextResponse.json({ ok: true, reminded: true, kind, ready: ready.length });
}
