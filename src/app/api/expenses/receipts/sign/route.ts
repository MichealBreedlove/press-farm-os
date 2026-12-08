import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES, RECEIPT_TYPES, isMonth, receiptStoragePath } from "@/lib/receipts";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";

/**
 * POST /api/expenses/receipts/sign — a signed upload URL for ONE receipt
 * (a phone photo or a downloaded PDF / image), in the private `receipts`
 * bucket. The browser sends the file straight to storage, so Vercel's 4.5 MB
 * body cap does not apply. Admin only.
 *
 * Body: { name, type, size, month? }  →  { path, token, name, type }
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as { name?: unknown; type?: unknown; size?: unknown; month?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name : "";
  const type = typeof body?.type === "string" ? body.type : "";
  const size = typeof body?.size === "number" ? body.size : NaN;
  if (!RECEIPT_TYPES[type]) return NextResponse.json({ error: "A receipt must be a photo (JPEG, PNG, HEIC, WebP) or a PDF." }, { status: 400 });
  if (!Number.isFinite(size) || size <= 0 || size > RECEIPT_MAX_BYTES) return NextResponse.json({ error: "That file is too large (15 MB at most)." }, { status: 400 });

  const month = isMonth(body?.month) ? body.month : todayPacific().slice(0, 7);
  const path = receiptStoragePath(month, name, type, Date.now());
  if (!path) return NextResponse.json({ error: "That file cannot be saved as a receipt." }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(RECEIPT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Could not start the upload." }, { status: 500 });
  return NextResponse.json({ path, token: data.token, name: name.slice(0, 200), type });
}
