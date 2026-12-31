import type { createAdminClient } from "@/lib/supabase/admin";

type Result = { data?: { id?: string } | null; error?: { message: string } | null };

/**
 * The unique insert happens before contacting the provider. Never release an
 * uncertain result automatically. A retry can repair a failed settings write
 * from a confirmed receipt without contacting the provider a second time.
 */
export async function sendClaimed(
  admin: ReturnType<typeof createAdminClient>,
  occurrence: string,
  recipients: string[],
  send: (idempotencyKey: string) => Promise<Result>,
  manifest: string | null = null,
): Promise<string> {
  const claims = () => (admin as any).from("farm_mail_claims");
  const { error } = await claims().insert({ occurrence, recipients, manifest });
  if (error) {
    if (error.code !== "23505") throw new Error("Cannot reserve the email. No new message sent.");
    const { data, error: lookup } = await claims().select("recipients, provider_id, manifest")
      .eq("occurrence", occurrence).maybeSingle();
    if (!lookup && data?.provider_id && (data.manifest ?? null) === manifest && JSON.stringify(data.recipients) === JSON.stringify(recipients)) {
      return data.provider_id;
    }
    throw new Error("A send is pending or its recipients changed. Check mail history before retrying.");
  }
  const result = await send(occurrence);
  if (result.error) {
    // A rejection is safe to retry. A thrown network error is ambiguous.
    await claims().delete().eq("occurrence", occurrence).is("provider_id", null);
    throw new Error(result.error.message);
  }
  if (!result.data?.id) throw new Error("Mail acceptance is unknown. Check mail history.");
  const { data: receipt, error: write } = await claims()
    .update({ provider_id: result.data.id, accepted_at: new Date().toISOString() })
    .eq("occurrence", occurrence).select("provider_id").single();
  if (write || receipt?.provider_id !== result.data.id) {
    throw new Error("Provider accepted mail but the receipt could not be saved. Check mail history.");
  }
  return result.data.id;
}
