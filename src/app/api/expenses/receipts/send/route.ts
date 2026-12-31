import { sendClaimed } from "@/lib/mail-claim";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { FROM_ADDRESSES } from "@/lib/constants";
import { RECEIPT_BUCKET, RECEIPT_EMAIL_BYTES, RECEIPTS_RECIPIENT_KEY, batchBySize, isMonth, receiptAttachmentName, receiptsEmail, receiptsSentKey } from "@/lib/receipts";
import { loadReceiptMonth, receiptsToSend } from "@/lib/receipts-server";
import { safeResendSend } from "@/lib/resend/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * POST /api/expenses/receipts/send — send a month's ticked receipts.
 * Body: `{ month, test?, again?, recipient? }`.
 *
 * This is the ONLY thing that sends them: there is no automatic send. It
 * runs when Micheal presses the button on the review page.
 *  - Save the purchasing address only with a confirmed live receipt.
 *  - `test: true` sends to the admin address only, with a [TEST] subject,
 *    and records nothing.
 *  - A month already sent is refused (409) unless `again: true`.
 * Every file must be read before anything is sent; if one cannot be, nothing
 * goes out. A month too large for one email goes as several numbered ones.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as { month?: unknown; test?: unknown; again?: unknown; previousSentAt?: unknown; recipient?: unknown } | null;
  if (!isMonth(body?.month)) return NextResponse.json({ error: "Pick a month." }, { status: 400 });
  const test = body?.test === true;
  const admin = createAdminClient();

  const month = await loadReceiptMonth(admin, body.month);
  const address = !test && typeof body?.recipient === "string" ? body.recipient.trim().toLowerCase() : "";
  const recipient = address || month.recipient;
  if (!test && (!recipient || !EMAIL_RE.test(recipient) || recipient.length > 200)) {
    return NextResponse.json({ error: "Enter a valid purchasing email." }, { status: 400 });
  }
  if (!test && month.sent && (body?.again !== true || body.previousSentAt !== month.sent.sentAt)) {
    return NextResponse.json({ error: "This month was already sent. Refresh before sending again.", alreadySent: month.sent }, { status: 409 });
  }
  const rows = receiptsToSend(month);
  if (rows.length === 0) return NextResponse.json({ error: "No ticked receipts in this month." }, { status: 400 });

  // Read every file first. One that cannot be read stops the send — a receipt is never left out quietly.
  const files: { row: (typeof rows)[number]; filename: string; content: Buffer; bytes: number }[] = [];
  for (const [i, row] of rows.entries()) {
    const { data, error } = await admin.storage.from(RECEIPT_BUCKET).download(row.receipt_path as string);
    if (error || !data) {
      return NextResponse.json({ error: `The receipt for ${row.vendor ?? "an expense"} on ${row.date} could not be opened. Nothing was sent.` }, { status: 500 });
    }
    const content = Buffer.from(await data.arrayBuffer());
    files.push({ row, filename: receiptAttachmentName(row, i), content, bytes: content.length });
  }

  const total = rows.reduce((n, r) => n + r.amount, 0);
  const batches = batchBySize(files, RECEIPT_EMAIL_BYTES);
  const to = test ? month.adminEmail : (recipient as string);
  const sentAt = new Date().toISOString();
  // Refuse to credit an earlier batch if the selection or files changed.
  const manifest = JSON.stringify(files.map(({ row, bytes }) => [row.id, row.receipt_path, row.amount, bytes]));
  let sentEmails = 0;
  for (const [i, batch] of batches.entries()) {
    const mail = receiptsEmail({ month: month.month, rows: batch.map((f) => f.row), monthCount: rows.length, part: i + 1, parts: batches.length, test });
    try {
      const send = (key?: string) => safeResendSend({
        from: FROM_ADDRESSES.receipts,
        to,
        ...(test ? {} : { cc: month.adminEmail }),
        replyTo: month.adminEmail,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        attachments: batch.map((f) => ({ filename: f.filename, content: f.content })),
      }, key ? { idempotencyKey: key } : undefined);
      if (test) {
        const res = await send();
        if (res.error || !res.data?.id) throw new Error("Test email not confirmed.");
      } else {
        await sendClaimed(admin, `receipts-${month.month}-${month.sent?.sentAt ?? "initial"}-${i}`,
          [to, month.adminEmail], send, manifest);
      }
      sentEmails += 1;
    } catch (err) {
      console.error("[RECEIPTS] send failed", err);
      return NextResponse.json(
        {
          error:
            sentEmails > 0
              ? `Email ${i + 1} of ${batches.length} failed after ${sentEmails} went out. The month is NOT marked as sent — check with ${to} before sending again.`
              : "Could not confirm the email. Check mail history before retrying.",
        },
        { status: 502 },
      );
    }
  }

  if (!test) {
    const { data: farm } = await admin.from("farms").select("id").limit(1).single();
    const summary = { sentAt, to, count: rows.length, total: Math.round(total * 100) / 100 };
    const saved = farm && await admin.from("farm_settings").upsert([
      { farm_id: farm.id, key: receiptsSentKey(month.month), value: JSON.stringify(summary) },
      { farm_id: farm.id, key: RECEIPTS_RECIPIENT_KEY, value: to },
    ], { onConflict: "farm_id,key" });
    if (!saved || saved.error) return NextResponse.json({
      error: "Purchasing mail was accepted. Its status did not save. Retry the same batch to restore its receipt.",
      accepted: true,
    }, { status: 503 });
  }
  return NextResponse.json({ ok: true, test, to, sentAt, emails: sentEmails, count: rows.length, total: Math.round(total * 100) / 100 });
}
