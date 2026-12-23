// attach-receipt — puts ONE receipt file on ONE expense.
//
// Claude makes a ticket in `receipt_upload_tickets` (migration 125) and sends
// the file here with the ticket's token. The ticket fixes everything: the
// expense, where the file goes, its type, size and SHA-256. The caller
// chooses nothing. It never replaces a receipt, never touches `receipt_send`,
// never returns a file or a link, and sends no email.
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "receipts";
const MAX_BYTES = 15 * 1024 * 1024;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function sha256(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Read the body, giving up as soon as it passes `max` bytes. */
async function readUpTo(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body) {
    size += chunk.length;
    if (size > max) return null;
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "POST only." });
  const token = req.headers.get("x-receipt-ticket") ?? "";
  if (!/^[0-9a-f]{64}$/.test(token)) return reply(401, { error: "No valid ticket." });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Claimed in one statement, so a ticket cannot be used twice.
  const now = new Date().toISOString();
  const { data: ticket, error: claimError } = await admin
    .from("receipt_upload_tickets")
    .update({ used_at: now })
    .eq("token_hash", await sha256(new TextEncoder().encode(token)))
    .is("used_at", null)
    .gt("expires_at", now)
    .select("expense_id, receipt_path, receipt_name, receipt_type, bytes, sha256")
    .maybeSingle();
  if (claimError) {
    console.error("claim failed", claimError.message);
    return reply(500, { error: "The ticket could not be checked." });
  }
  if (!ticket) return reply(401, { error: "No valid ticket." });

  const file = await readUpTo(req, Math.min(ticket.bytes, MAX_BYTES));
  if (!file || file.length !== ticket.bytes || (await sha256(file)) !== ticket.sha256) {
    return reply(400, { error: "The file is not the one the ticket was made for." });
  }

  const { error: uploadError } = await admin.storage.from(BUCKET).upload(ticket.receipt_path, file, { contentType: ticket.receipt_type, upsert: false });
  if (uploadError) {
    console.error("upload failed", uploadError.message);
    return reply(500, { error: "The file could not be saved." });
  }

  // Only an expense with no receipt yet: a receipt is never replaced here.
  const { data: rows, error: saveError } = await admin
    .from("farm_expenses")
    .update({ receipt_path: ticket.receipt_path, receipt_name: ticket.receipt_name, receipt_type: ticket.receipt_type })
    .eq("id", ticket.expense_id)
    .is("receipt_path", null)
    .select("id");
  if (saveError || !rows?.length) {
    await admin.storage.from(BUCKET).remove([ticket.receipt_path]);
    if (saveError) console.error("save failed", saveError.message);
    return reply(saveError ? 500 : 409, { error: saveError ? "The expense could not be updated." : "That expense already has a receipt." });
  }
  return reply(200, { ok: true, expense_id: ticket.expense_id, bytes: file.length });
});
