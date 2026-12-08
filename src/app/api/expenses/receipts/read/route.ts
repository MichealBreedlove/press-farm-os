import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { HAIKU_MODEL } from "@/lib/anthropic/models";
import { requireAdmin } from "@/lib/api-auth";
import { EXPENSE_CATEGORIES } from "@/lib/constants";
import { READABLE_RECEIPT_TYPES, RECEIPT_BUCKET, isReceiptPath, sanitizeReadReceipt } from "@/lib/receipts";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";

export const maxDuration = 60;

/**
 * POST /api/expenses/receipts/read — read a receipt that was just uploaded
 * and suggest the expense's fields: `{ path, type }` → `{ fields, notice }`.
 *
 * It only fills the form. Nothing is saved here, and Micheal checks every
 * field before saving. When the file cannot be read (no API key, an iPhone
 * HEIC, a failed call) `fields` is null and `notice` says why — the receipt
 * is still attached and the form is filled in by hand.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as { path?: unknown; type?: unknown } | null;
  if (!isReceiptPath(body?.path)) return NextResponse.json({ error: "That is not a saved receipt." }, { status: 400 });
  const type = typeof body?.type === "string" ? body.type : "";
  if (!READABLE_RECEIPT_TYPES.has(type)) {
    return NextResponse.json({ fields: null, notice: "Saved. This kind of photo cannot be read automatically — fill in the details below." });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ fields: null, notice: "Saved. Automatic reading is not set up — fill in the details below." });
  }

  const admin = createAdminClient();
  const { data: file, error } = await admin.storage.from(RECEIPT_BUCKET).download(body.path);
  if (error || !file) return NextResponse.json({ error: "The receipt could not be opened. Try uploading it again." }, { status: 404 });
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");

  const source =
    type === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data } } as const)
      : ({ type: "image", source: { type: "base64", media_type: type as "image/jpeg" | "image/png" | "image/webp", data } } as const);

  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const response = await client.messages.create({
      model: HAIKU_MODEL,
      max_tokens: 1024,
      system:
        "You read a purchase receipt or an online order confirmation for a small culinary farm and record what it says. " +
        "Record only what is printed. If a field is not legible or not present, leave it null. Never guess a total.",
      tools: [
        {
          name: "record_receipt",
          description: "Record the fields read from the receipt.",
          input_schema: {
            type: "object",
            properties: {
              vendor: { type: ["string", "null"], description: "The store or seller, as a short name (e.g. 'Home Depot')." },
              date: { type: ["string", "null"], description: "The purchase date as YYYY-MM-DD." },
              total: { type: ["number", "null"], description: "The final total paid, tax included, in dollars." },
              category: { type: ["string", "null"], description: `The best fit of: ${EXPENSE_CATEGORIES.join(", ")}.` },
              description: { type: ["string", "null"], description: "A few words on what was bought (e.g. 'Frost cloth, drip tape')." },
            },
            required: ["vendor", "date", "total", "category", "description"],
          },
        },
      ],
      tool_choice: { type: "tool", name: "record_receipt" },
      messages: [{ role: "user", content: [source, { type: "text", text: "Read this receipt." }] }],
    });
    const block = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (!block) return NextResponse.json({ fields: null, notice: "Saved. The receipt could not be read — fill in the details below." });
    return NextResponse.json({ fields: sanitizeReadReceipt(block.input, EXPENSE_CATEGORIES, todayPacific()), notice: null });
  } catch (err) {
    console.error("[RECEIPT] read failed", err);
    return NextResponse.json({ fields: null, notice: "Saved. The receipt could not be read — fill in the details below." });
  }
}
