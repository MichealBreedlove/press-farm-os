import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { RECEIPT_BUCKET, isReceiptPath } from "@/lib/receipts";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/expenses/[id]/receipt — open an expense's receipt. Admin only:
 * the file is in a private bucket, and this answers with a link that works
 * for five minutes.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const admin = createAdminClient();
  const { data: expense } = await admin.from("farm_expenses").select("receipt_path").eq("id", id).maybeSingle();
  if (!expense || !isReceiptPath(expense.receipt_path)) return NextResponse.json({ error: "No receipt on this expense." }, { status: 404 });
  const { data, error } = await admin.storage.from(RECEIPT_BUCKET).createSignedUrl(expense.receipt_path, 300);
  if (error || !data) return NextResponse.json({ error: "The receipt could not be opened." }, { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
