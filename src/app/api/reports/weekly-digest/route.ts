import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { digestWindow, reportRows } from "@/lib/reports/complete";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_EMAIL } from "@/lib/constants";
import { getAnthropicClient, HAIKU_MODEL } from "@/lib/anthropic/client";
import WeeklyDigest from "@/emails/weekly-digest";
import { formatCurrency } from "@/lib/utils";
import { upsertFarmSetting } from "@/lib/weekly-update";
import { requireCronSecret } from "@/lib/api-auth";

// Three table reads + an Anthropic call + one Resend call per recipient.
// The plan-default budget (10 s on Hobby) is too tight; 60 s is allowed on
// every Vercel plan.
export const maxDuration = 60;

/** farm_settings key holding the window-end date of the last digest that went out. */
const SENT_STAMP_KEY = "weekly_digest_last_sent_week";

function formatDate(d: string) {
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric",
  });
}

/**
 * GET /api/reports/weekly-digest — Vercel Cron trigger. Requires
 *   `Authorization: Bearer ${CRON_SECRET}`; fail-closed in production (a
 *   deploy without the secret is not callable — before 2026-10-27 an unset
 *   secret let `Bearer undefined` through). The cron skips a window it
 *   already sent (farm_settings.weekly_digest_last_sent_week holds the
 *   window-end date), so a double fire or a manual send that morning can't
 *   mail the digest twice.
 * POST /api/reports/weekly-digest — Manual trigger from dashboard. Always
 *   sends; stamps the window on success so the cron then skips it.
 *
 * Summarizes: deliveries, revenue, expenses, labor for the past 7 days.
 */
export async function GET(request: Request) {
  const denied = requireCronSecret(request);
  if (denied) return denied;
  return sendDigest({ isCron: true });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;
  return sendDigest({ isCron: false });
}

async function sendDigest({ isCron }: { isCron: boolean }) {

  const admin = createAdminClient();

  // Date range: last 7 days
  const { start, end } = digestWindow();

  // Cron never re-sends a window that already went out (double fire, retry,
  // or a manual Send Now earlier the same day). Manual sends always go.
  if (isCron) {
    const { data: stamp, error } = await admin.from("farm_settings").select("value").eq("key", SENT_STAMP_KEY).maybeSingle();
    if (error) return NextResponse.json({ success: false, error: "Could not verify digest history." }, { status: 503 });
    if (stamp?.value === end) {
      const message = `Digest through ${end} already sent — skipping scheduled send.`;
      console.log(`[DIGEST] ${message}`);
      return NextResponse.json({ success: true, skipped: true, message });
    }
  }

  const input = await Promise.all([
    reportRows<any>((lo, hi) => admin.from("deliveries")
      .select("delivery_date, total_value, restaurants(name)")
      .gte("delivery_date", start).lte("delivery_date", end)
      .order("delivery_date").order("id").range(lo, hi)),
    reportRows<any>((lo, hi) => admin.from("farm_expenses")
      .select("amount, category, description").gte("date", start).lte("date", end)
      .order("id").range(lo, hi)),
    reportRows<any>((lo, hi) => admin.from("labor_entries")
      .select("worker_name, hours, hourly_rate").gte("date", start).lte("date", end)
      .order("id").range(lo, hi)),
  ]).catch(() => null);
  if (!input) return NextResponse.json({ success: false, error: "Unable to read the entire week. No digest sent." }, { status: 503 });
  const [{ data: deliveries }, { data: expenses }, { data: labor }] = input;

  // Calculate totals
  const totalRevenue = (deliveries ?? []).reduce((s: number, d: any) => s + (d.total_value ?? 0), 0);
  const totalExpenses = (expenses ?? []).reduce((s: number, e: any) => s + (e.amount ?? 0), 0);
  const totalLaborHours = (labor ?? []).reduce((s: number, l: any) => s + (l.hours ?? 0), 0);
  const totalLaborCost = (labor ?? []).reduce((s: number, l: any) => s + (l.hours * (l.hourly_rate ?? 0)), 0);
  const deliveryCount = (deliveries ?? []).length;
  const workers: string[] = Array.from(new Set((labor ?? []).map((l: any) => l.worker_name as string)));

  // Build email
  const deliveryLines = (deliveries ?? []).map((d: any) =>
    `  ${formatDate(d.delivery_date)} — ${d.restaurants?.name ?? "?"} — ${formatCurrency(d.total_value ?? 0)}`
  ).join("\n");

  const expenseLines = (expenses ?? []).map((e: any) =>
    `  ${e.category}: ${formatCurrency(e.amount)}${e.description ? ` (${e.description})` : ""}`
  ).join("\n");

  const laborLines = workers.map((w: string) => {
    const hrs = (labor ?? []).filter((l: any) => l.worker_name === w).reduce((s: number, l: any) => s + l.hours, 0);
    return `  ${w}: ${hrs}h`;
  }).join("\n");

  // AI-generated intro paragraph. Falls back to empty string on any
  // failure (missing key, API error, malformed response) so the digest
  // never breaks because of AI. Skipped when there's no activity at all
  // — nothing to summarize.
  let aiIntro = "";
  if (deliveryCount > 0 || (expenses ?? []).length > 0 || (labor ?? []).length > 0) {
    aiIntro = await draftDigestIntro({
      start,
      end,
      totalRevenue,
      totalExpenses,
      totalLaborHours,
      totalLaborCost,
      deliveryCount,
      deliveries: deliveries ?? [],
      expenses: expenses ?? [],
    });
  }

  const subject = `Press Farm Weekly — ${formatDate(start)} to ${formatDate(end)}`;

  // Plain-text fallback (Resend renders this alongside the React Email HTML so
  // clients that strip styling still get a readable email).
  const fallbackText = [
    `PRESS FARM — WEEKLY DIGEST`,
    `${formatDate(start)} — ${formatDate(end)}`,
    ``,
    ...(aiIntro ? [aiIntro, ``] : []),
    `=== SUMMARY ===`,
    `Revenue: ${formatCurrency(totalRevenue)} (${deliveryCount} deliveries)`,
    `Expenses: ${formatCurrency(totalExpenses)}`,
    `Labor: ${totalLaborHours.toFixed(1)}h (${formatCurrency(totalLaborCost)})`,
    `Net: ${formatCurrency(totalRevenue - totalExpenses - totalLaborCost)}`,
    ``,
    deliveryCount > 0 ? `=== DELIVERIES ===\n${deliveryLines}` : "No deliveries this week.",
    ``,
    (expenses ?? []).length > 0 ? `=== EXPENSES ===\n${expenseLines}` : "No expenses this week.",
    ``,
    workers.length > 0 ? `=== LABOR ===\n${laborLines}` : "No labor logged this week.",
    ``,
    `— Press Farm OS`,
  ].join("\n");

  // Send via Resend
  try {
    const { safeResendSend } = await import("@/lib/resend/client");

    // Recipient list is admin-managed in /admin/settings/emails and stored
    // comma-separated under weekly_digest_recipients. Falls back through the
    // configured admin email (email_admin is what the settings UI writes;
    // admin_email is the legacy key) to the hardcoded ADMIN_EMAIL.
    const { data: settingRows, error: settingsError } = await (admin as any)
      .from("farm_settings")
      .select("key, value")
      .in("key", ["weekly_digest_recipients", "email_admin", "admin_email"]);
    if (settingsError || !settingRows) return NextResponse.json({ success: false, error: "Could not verify digest recipients." }, { status: 503 });
    const settingsMap: Record<string, string> = {};
    for (const row of settingRows ?? []) settingsMap[row.key] = row.value ?? "";

    const recipients = (settingsMap.weekly_digest_recipients ?? "")
      .split(",")
      .map((s: string) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      recipients.push(settingsMap.email_admin || settingsMap.admin_email || ADMIN_EMAIL);
    }

    const { FROM_ADDRESSES } = await import("@/lib/constants");
    const reactEl = WeeklyDigest({
      startLabel: formatDate(start),
      endLabel: formatDate(end),
      aiIntro: aiIntro || undefined,
      totalRevenue: formatCurrency(totalRevenue),
      totalExpenses: formatCurrency(totalExpenses),
      totalLaborHours: `${totalLaborHours.toFixed(1)}h`,
      totalLaborCost: formatCurrency(totalLaborCost),
      netLabel: formatCurrency(totalRevenue - totalExpenses - totalLaborCost),
      deliveryCount,
      deliveries: (deliveries ?? []).map((d: any) => ({
        dateLabel: formatDate(d.delivery_date),
        restaurantName: d.restaurants?.name ?? "?",
        value: formatCurrency(d.total_value ?? 0),
      })),
      expenses: (expenses ?? []).map((e: any) => ({
        category: e.category ?? "Uncategorized",
        amount: formatCurrency(e.amount ?? 0),
        description: e.description ?? null,
      })),
      workers: workers.map((w: string) => {
        const hrs = (labor ?? [])
          .filter((l: any) => l.worker_name === w)
          .reduce((s: number, l: any) => s + (l.hours ?? 0), 0);
        return { name: w, hours: `${hrs}h` };
      }),
    }) as React.ReactElement;

    // One send per recipient so a single bad address can't sink the whole
    // batch, and recipients never see each other's emails.
    const sendResults = await Promise.allSettled(
      recipients.map((to: string) =>
        safeResendSend({
          from: FROM_ADDRESSES.digest,
          to,
          subject,
          text: fallbackText,
          react: reactEl,
        }).then((res) => {
          if (res.error) throw new Error(res.error.message);
        }),
      ),
    );

    const sent: string[] = [];
    const failed: Array<{ to: string; error: string }> = [];
    sendResults.forEach((r, i) => {
      if (r.status === "fulfilled") sent.push(recipients[i]);
      else failed.push({ to: recipients[i], error: String(r.reason) });
    });
    if (failed.length > 0) console.error("[DIGEST] Some sends failed:", failed);

    // Stamp the window once at least one recipient has it.
    if (sent.length > 0) {
      const saved = await upsertFarmSetting(admin, SENT_STAMP_KEY, end);
      if (!saved) return NextResponse.json({ success: false, accepted: true, to: sent,
        error: "Digest accepted, but status could not be saved. Check mail history before sending again." }, { status: 503 });
    }

    return NextResponse.json({
      success: sent.length > 0,
      subject,
      to: sent,
      ...(failed.length > 0 ? { failed, error: `${failed.length} of ${recipients.length} sends failed` } : {}),
    });
  } catch (err) {
    console.error("[DIGEST] Failed to send:", err);
    // Return the digest content even if email fails
    return NextResponse.json({ success: false, subject, body: fallbackText, error: String(err) });
  }
}

/**
 * Generate a 2-4 sentence intro paragraph for the weekly digest using
 * Claude Haiku (`HAIKU_MODEL`). Returns "" on any failure — missing API key,
 * network error, malformed response, a refusal — so the digest is never
 * blocked by AI. Cron runs weekly so cost is negligible.
 */
async function draftDigestIntro(input: {
  start: string;
  end: string;
  totalRevenue: number;
  totalExpenses: number;
  totalLaborHours: number;
  totalLaborCost: number;
  deliveryCount: number;
  deliveries: Array<{ delivery_date: string; total_value: number; restaurants?: { name: string } | null }>;
  expenses: Array<{ amount: number; category: string; description?: string | null }>;
}): Promise<string> {
  const client = getAnthropicClient();
  if (!client) return "";

  // Compact summary — Haiku doesn't need much context for a 2-4 sentence intro
  const deliverySummary = input.deliveries.map((d) => ({
    date: d.delivery_date,
    restaurant: d.restaurants?.name ?? "?",
    value: Math.round(Number(d.total_value ?? 0)),
  }));
  const expensesByCategory: Record<string, number> = {};
  for (const e of input.expenses) {
    const cat = (e.category || "Uncategorized").trim();
    expensesByCategory[cat] = (expensesByCategory[cat] ?? 0) + Number(e.amount ?? 0);
  }
  const summary = {
    week: { start: input.start, end: input.end },
    totals: {
      revenue: Math.round(input.totalRevenue),
      expenses: Math.round(input.totalExpenses),
      net: Math.round(input.totalRevenue - input.totalExpenses - input.totalLaborCost),
      delivery_count: input.deliveryCount,
      labor_hours: Math.round(input.totalLaborHours * 10) / 10,
      labor_cost: Math.round(input.totalLaborCost),
    },
    deliveries: deliverySummary,
    expenses_by_category: expensesByCategory,
  };

  const SYSTEM = `You are an editorial assistant for Press Farm, a small organic farm in Yountville, California supplying high-end Napa restaurants. You write the lead paragraph for the farm's weekly internal digest email — read by the farmer, not customers.

Write a single paragraph, 2 to 4 sentences. Restrained, factual, editorial tone — no superlatives, no "delightful", no marketing language. Mention specifics that stand out from the data (a strong day, an unusual expense category, a quiet stretch). If the week was unremarkable, say so plainly in one sentence. Do not include a greeting, signature, or "this week we..." preamble. Output only the paragraph text — nothing else.`;

  try {
    const response = await client.messages.create({
      model: HAIKU_MODEL,
      // Haiku 5.5 thinks by default and thinking counts against this cap, so
      // a 400-token limit could end before the paragraph starts. Low effort
      // keeps a short note quick; the limit is headroom, not a target.
      max_tokens: 2048,
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `Week's data:\n\n\`\`\`json\n${JSON.stringify(summary, null, 2)}\n\`\`\``,
        },
      ],
    });
    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") return "";
    return textBlock.text.trim();
  } catch (err) {
    console.error("[DIGEST] AI intro failed:", err);
    return "";
  }
}
