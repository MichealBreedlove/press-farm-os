"use client";

import { createClient } from "@/lib/supabase/client";
import { maybeResize } from "@/lib/photo-upload";
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES, RECEIPT_TYPES, type ReadReceipt } from "@/lib/receipts";

export interface UploadedReceipt {
  path: string;
  name: string;
  type: string;
}

/**
 * Save one receipt — a phone photo or a downloaded PDF / image — to the
 * private receipts bucket, straight from the browser. A large photo is
 * scaled down first (which also turns an iPhone HEIC the browser can open
 * into a JPEG). Throws with a message that can be shown as it is.
 */
export async function uploadReceipt(original: File, month?: string): Promise<UploadedReceipt> {
  const file = original.type.startsWith("image/") ? await maybeResize(original, { thresholdBytes: 1.5 * 1024 * 1024, maxDim: 2000 }) : original;
  if (!RECEIPT_TYPES[file.type]) throw new Error("A receipt must be a photo or a PDF.");
  if (file.size > RECEIPT_MAX_BYTES) throw new Error("That file is too large (15 MB at most).");

  const res = await fetch("/api/expenses/receipts/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: original.name, type: file.type, size: file.size, month }),
  });
  const signed = (await res.json().catch(() => ({}))) as { path?: string; token?: string; error?: string };
  if (!res.ok || !signed.path || !signed.token) throw new Error(signed.error ?? "The upload could not start.");

  const { error } = await createClient().storage.from(RECEIPT_BUCKET).uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message || "The upload failed. Try again.");
  return { path: signed.path, name: original.name.slice(0, 200), type: file.type };
}

/** Ask the site to read a saved receipt. Never throws: no fields and a note when it cannot. */
export async function readReceipt(receipt: UploadedReceipt): Promise<{ fields: ReadReceipt | null; notice: string | null }> {
  try {
    const res = await fetch("/api/expenses/receipts/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: receipt.path, type: receipt.type }),
    });
    const json = (await res.json().catch(() => ({}))) as { fields?: ReadReceipt | null; notice?: string | null };
    if (!res.ok) return { fields: null, notice: "Saved. The receipt could not be read — fill in the details below." };
    return { fields: json.fields ?? null, notice: json.notice ?? null };
  } catch {
    return { fields: null, notice: "Saved. The receipt could not be read — fill in the details below." };
  }
}
