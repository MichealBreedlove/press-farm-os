import { sendClaimed } from "@/lib/mail-claim";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildWeeklyUpdateData,
  parseWeeklyUpdateDraft,
  buildWeeklyTaskLines,
  reconcileTaskLines,
  recordWeeklyUpdateAttempt,
  sanitizeWeeklyUpdateData,
  upcomingMondayISO,
  upsertFarmSetting,
  type WeeklyUpdateData,
} from "@/lib/weekly-update";
import WeeklyUpdate from "@/emails/weekly-update";
import { activeDelay, isDefaultSlotFire, slotTimeLabel, weeklyUpdateCronDecision } from "@/lib/weekly-update-schedule";
import { requireCronSecret } from "@/lib/api-auth";

// A Resend call on top of a possible live build; the plan-default budget
// (10 s on Hobby) is too tight. 60 s is allowed on every Vercel plan.
export const maxDuration = 60;

/** Resend's per-message recipient cap. */
const MAX_RECIPIENTS_PER_EMAIL = 50;

/**
 * Chef-facing "Press Farm – Weekly Update" email.
 *
 *   GET  — Vercel Cron trigger. Requires `Authorization: Bearer
 *          ${CRON_SECRET}`; fail-closed in production. One check per UTC hour
 *          from Mon 23:00 through Tue 07:00 covers both Pacific offsets.
 *          Only the selected hour can send. The default window opens at
 *          4 PM Pacific. An admin can delay it for the current week. Sends the saved draft when one
 *          exists for this week (so admin edits go out verbatim), otherwise
 *          builds from live data. Skips entirely if this week's update was
 *          already sent manually.
 *   POST — Manual admin trigger from /admin/weekly-update. An optional
 *          `data` body sends exactly that (edited) content; without it the
 *          same draft-then-live resolution as the cron applies.
 *
 * Recipients: ONLY the addresses stored comma-separated in
 * farm_settings.weekly_update_recipients — chosen per-person on
 * /admin/weekly-update (chefs are offered as a picker but are not
 * auto-included). They all go on the To line of ONE email, so everyone is
 * on the same thread and can see who else received it.
 */
export async function GET(request: Request) {
  const denied = requireCronSecret(request);
  if (denied) return denied;
  return sendWeeklyUpdate({ isCron: true });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  const edited = sanitizeWeeklyUpdateData(body?.data);
  // `testTo` sends this week's update to that one address only, marked [TEST].
  // It never touches the real recipient list, the sent-week stamp or the log,
  // so Monday's automatic send still goes out as normal.
  const testTo =
    typeof body?.testTo === "string" && /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(body.testTo.trim())
      ? body.testTo.trim().toLowerCase()
      : null;
  if (body?.testTo && !testTo) {
    return NextResponse.json({ success: false, error: "Enter a valid email address for the test." }, { status: 400 });
  }
  return sendWeeklyUpdate({ isCron: false, edited, testTo });
}

async function sendWeeklyUpdate({
  isCron,
  edited,
  testTo = null,
}: {
  isCron: boolean;
  edited?: WeeklyUpdateData | null;
  testTo?: string | null;
}) {
  const admin = createAdminClient();
  const weekAnchor = upcomingMondayISO();

  // ---- Settings: recipients + saved draft + last-sent guard --------------
  const { data: settingRows, error: settingsError } = await (admin as any)
    .from("farm_settings")
    .select("key, value")
    .in("key", [
      "weekly_update_recipients",
      "weekly_update_draft",
      "weekly_update_last_sent_week",
      "weekly_update_postponed_week",
      "weekly_update_send_after",
    ]);
  if (settingsError || !settingRows) return NextResponse.json({ success: false, error: "Could not read mail settings." }, { status: 503 });
  const settingsMap: Record<string, string> = {};
  for (const row of settingRows ?? []) settingsMap[row.key] = row.value ?? "";

  const triggeredBy = isCron ? "cron" : "manual";

  // The cron fires hourly across the whole evening window; only the fire that
  // lands on this week's slot (4 PM Pacific, or the admin's later pick)
  // sends. Checked before logging so an ordinary Monday doesn't write a row
  // per idle fire.
  const nowMs = Date.now();
  const isDefaultSlot = isCron && isDefaultSlotFire(nowMs, weekAnchor);
  if (isCron) {
    const sendAfter = settingsMap.weekly_update_send_after || null;
    const decision = weeklyUpdateCronDecision({
      nowMs,
      mondayISO: weekAnchor,
      sendAfter,
    });
    if (decision === "idle") {
      return NextResponse.json({ success: true, skipped: true, message: "Not this week's send time." });
    }
    if (decision === "wait") {
      const delay = activeDelay(sendAfter, weekAnchor);
      const message = delay
        ? `Delayed by admin. The send window opens at ${slotTimeLabel(delay)}.`
        : "Before this week's send time.";
      // One log row for the default-slot fire is enough; the other waits are silent.
      if (isDefaultSlot) {
        await recordWeeklyUpdateAttempt(admin, {
          weekOf: weekAnchor,
          triggeredBy,
          status: "skipped",
          error: message,
        });
      }
      return NextResponse.json({ success: true, skipped: true, message });
    }
  }

  // Cron never double-sends a week the admin already sent manually.
  if (isCron && settingsMap.weekly_update_last_sent_week === weekAnchor) {
    const message = `Already sent for week of ${weekAnchor} — skipping scheduled send.`;
    await recordWeeklyUpdateAttempt(admin, {
      weekOf: weekAnchor,
      triggeredBy,
      status: "skipped",
      error: message,
    });
    return NextResponse.json({ success: true, skipped: true, message });
  }

  // Admin hit "Postpone" on /admin/weekly-update for this week. Only the
  // automatic send honors it — Send Now still goes out whenever they're ready.
  if (isCron && settingsMap.weekly_update_postponed_week === weekAnchor) {
    const message = `Postponed by admin for week of ${weekAnchor} — skipping scheduled send.`;
    await recordWeeklyUpdateAttempt(admin, {
      weekOf: weekAnchor,
      triggeredBy,
      status: "skipped",
      error: message,
    });
    return NextResponse.json({ success: true, skipped: true, message });
  }

  // ---- Recipients: exactly the saved list, nobody else -------------------
  const recipients = new Set<string>();
  if (testTo) {
    recipients.add(testTo);
  } else {
    for (const entry of (settingsMap.weekly_update_recipients ?? "").split(",")) {
      const email = entry.trim().toLowerCase();
      if (email) recipients.add(email);
    }
  }
  if (recipients.size === 0) {
    const error =
      "No recipients configured — pick who gets the update on the Weekly Update page.";
    await recordWeeklyUpdateAttempt(admin, {
      weekOf: weekAnchor,
      triggeredBy,
      status: "skipped",
      error,
    });
    return NextResponse.json({ success: false, skipped: true, error });
  }

  // ---- Content: explicit edit > this week's saved draft > live build -----
  let data = edited ?? null;
  let source: "edited" | "draft" | "live" = "edited";
  if (!data) {
    const draft = parseWeeklyUpdateDraft(settingsMap.weekly_update_draft);
    if (draft && draft.weekOf === weekAnchor) {
      data = draft.data;
      source = "draft";
      // The draft may have been saved days ago: tasks finished since then
      // move from "on the list" to "done". Best-effort — a failed lookup
      // sends the draft as saved rather than blocking the update.
      try {
        data = reconcileTaskLines(draft.data, await buildWeeklyTaskLines(admin));
      } catch (err) {
        console.error("[WEEKLY-UPDATE] task status refresh failed", err);
      }
    } else {
      // A live build touches availability and the forecast —
      // any of which can throw. Without this catch the run dies here and
      // leaves no trace at all, which is the failure mode this logging
      // exists to close.
      try {
        data = await buildWeeklyUpdateData(admin);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await recordWeeklyUpdateAttempt(admin, {
          weekOf: weekAnchor,
          triggeredBy,
          status: "failed",
          source: "live",
          recipientsCount: recipients.size,
          error: `Live build failed: ${message}`,
        });
        console.error("[WEEKLY-UPDATE] Live build failed:", err);
        return NextResponse.json(
          { success: false, error: `Could not build this week's update: ${message}` },
          { status: 500 },
        );
      }
      source = "live";
    }
  }

  const subject = `${testTo ? "[TEST] " : ""}Press Farm Weekly Update — Week of ${data.weekOfLabel}`;

  const fallbackText = [
    `PRESS FARM — WEEKLY UPDATE`,
    `Week of ${data.weekOfLabel}`,
    ``,
    ...(data.generalNote ? [`GENERAL:`, data.generalNote, ``] : []),
    ...(data.tasksCompleted.length > 0 || data.tasksUpcoming.length > 0
      ? [
          `=== AROUND THE FARM ===`,
          ...(data.tasksCompleted.length > 0
            ? [`Done this week:`, ...data.tasksCompleted.map((t) => `  ✓ ${t}`)]
            : []),
          ...(data.tasksUpcoming.length > 0
            ? [`On the list this week:`, ...data.tasksUpcoming.map((t) => `  - ${t}`)]
            : []),
          ``,
        ]
      : []),
    `=== ITEMS INCOMING ===`,
    ...data.incoming.map((g) => `  ${g.label}: ${g.items.length > 0 ? g.items.join(", ") : "—"}`),
    ``,
    `Order at ${process.env.NEXT_PUBLIC_APP_URL ?? "https://pressfarm.io"}/order`,
    `— Press Farm · Yountville, California`,
  ].join("\n");

  const { safeResendSend } = await import("@/lib/resend/client");
  const { FROM_ADDRESSES } = await import("@/lib/constants");
  const reactEl = WeeklyUpdate({
    weekOfLabel: data.weekOfLabel,
    generalNote: data.generalNote || null,
    incoming: data.incoming,
    tasksCompleted: data.tasksCompleted,
    tasksUpcoming: data.tasksUpcoming,
  }) as React.ReactElement;

  const list = Array.from(recipients);

  // Scheduled groups have stable membership and a durable receipt per week.
  // Manual sends intentionally start a new conversation on request.
  if (isCron) list.sort();

  // ONE email addressed to everyone (all recipients on the To line), so the
  // chefs share a single thread and a reply-all reaches the whole group.
  // Before 2026-11-16 this was one separate email per recipient. Resend caps
  // a message at 50 recipients, so a longer list goes out in groups of 50.
  const groups: string[][] = [];
  for (let i = 0; i < list.length; i += MAX_RECIPIENTS_PER_EMAIL) {
    groups.push(list.slice(i, i + MAX_RECIPIENTS_PER_EMAIL));
  }
  const sendResults = await Promise.allSettled(
    groups.map(async (to, index) => {
      const send = (key?: string) => safeResendSend({
        from: FROM_ADDRESSES.forecast,
        to,
        subject,
        text: fallbackText,
        react: reactEl,
      }, key ? { idempotencyKey: key } : undefined);
      if (isCron) return sendClaimed(admin, `weekly-${weekAnchor}-${index}`, to, send);
      const result = await send();
      if (result.error || !result.data?.id) throw new Error(result.error?.message || "Missing mail receipt.");
      return result.data.id;
    }),
  );

  const sent: string[] = [];
  const failed: Array<{ to: string; error: string }> = [];
  sendResults.forEach((r, i) => {
    if (r.status === "fulfilled") sent.push(...groups[i]);
    else for (const to of groups[i]) failed.push({ to, error: String(r.reason) });
  });
  if (failed.length > 0) console.error("[WEEKLY-UPDATE] Some sends failed:", failed);

  // A test send is not this week's update: no log row, no sent-week stamp.
  if (testTo) {
    return NextResponse.json({
      success: sent.length > 0,
      test: true,
      subject,
      source,
      to: sent,
      ...(failed.length > 0 ? { error: failed[0].error } : {}),
    });
  }

  // Durable record of the outcome. A console.error alone is invisible the
  // moment the Vercel log ages out — this row is what the watchdog and the
  // admin UI read to answer "did Monday's update go out?".
  await recordWeeklyUpdateAttempt(admin, {
    weekOf: weekAnchor,
    triggeredBy,
    status: sent.length === 0 ? "failed" : failed.length > 0 ? "partial" : "sent",
    source,
    recipientsCount: list.length,
    succeededCount: sent.length,
    failedCount: failed.length,
    error:
      failed.length > 0
        ? failed.map((f) => `${f.to}: ${f.error}`).join(" | ")
        : null,
  });

  // A partial automatic attempt can be retried using the saved group receipts.
  // A manual send keeps its previous behavior and suppresses the scheduled run.
  if (sent.length && (!isCron || !failed.length)) {
    const saved = await upsertFarmSetting(admin, "weekly_update_last_sent_week", weekAnchor);
    if (!saved) return NextResponse.json({
      success: false, to: sent, accepted: true,
      error: "The provider accepted the update, but the weekly status could not be saved. Check the send log before resending.",
    }, { status: 503 });
  }

  return NextResponse.json({
    success: sent.length > 0,
    subject,
    source,
    to: sent,
    ...(failed.length > 0
      ? { failed, error: `${failed.length} of ${list.length} sends failed` }
      : {}),
  });
}
