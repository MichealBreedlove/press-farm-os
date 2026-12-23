import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { rateLimit } from "@/lib/ratelimit";

/**
 * POST /api/auth/signup — Public chef self-signup.
 *
 * Body: { email, password, full_name, restaurant_id }
 *
 * Creates an INDIVIDUAL chef account (role 'chef', is_active true) and links it
 * to the chosen restaurant via restaurant_users. Email is auto-confirmed so the
 * chef can sign in immediately. Events is a valid target — the Events team
 * places orders for flowers/branches and other event items.
 */
export async function POST(request: Request) {
  if (previewOnly()) {
    return NextResponse.json({ error: "Account creation is disabled in previews." }, { status: 403 });
  }
  // Public endpoint — cap account-creation bursts per IP (10 per hour, enough
  // for a kitchen onboarding staff from one address, but not a bot flood).
  // Inert until the UPSTASH_* env vars are set; fail-open if the limiter errors.
  const rl = await rateLimit(request, { name: "signup", limit: 10, windowSeconds: 3600 });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Too many sign-up attempts — please wait a while and try again." },
      { status: 429 },
    );
  }

  let body: { email?: string; password?: string; full_name?: string; restaurant_id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body || typeof body.email !== "string" || typeof body.full_name !== "string" ||
    typeof body.password !== "string" || typeof body.restaurant_id !== "string") {
    return NextResponse.json({ error: "Enter your name, email, password and kitchen." }, { status: 400 });
  }

  const email = body.email.trim().toLowerCase();
  const full_name = body.full_name?.trim();
  const password = body.password ?? "";
  const restaurant_id = body.restaurant_id?.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "A valid email is required" }, { status: 400 });
  }
  if (!full_name) {
    return NextResponse.json({ error: "Full name is required" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
  }
  if (!restaurant_id) {
    return NextResponse.json({ error: "Please choose a restaurant" }, { status: 400 });
  }

  const admin = createAdminClient();

  const { data: restaurant, error: restErr } = await admin
    .from("restaurants")
    .select("id, name")
    .eq("id", restaurant_id)
    .single();

  if (restErr || !restaurant) {
    return NextResponse.json({ error: "Restaurant not found" }, { status: 400 });
  }

  const { data: createData, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name },
  });

  if (createErr) {
    const msg = createErr.message ?? "Could not create account";
    const status = /already|registered|exists/i.test(msg) ? 409 : 500;
    return NextResponse.json({ error: msg }, { status });
  }

  const newUserId = createData.user.id;

  // handle_new_user trigger inserts a profiles row with default role 'chef'.
  // Upsert to set full_name + is_active explicitly.
  const { error: profileErr } = await admin
    .from("profiles")
    .upsert(
      { id: newUserId, full_name, role: "chef", is_active: true },
      { onConflict: "id" }
    );

  if (profileErr) {
    // Roll back the auth user so the chef can retry cleanly.
    await admin.auth.admin.deleteUser(newUserId);
    console.error("[signup] profile write failed:", profileErr);
    return NextResponse.json({ error: "Could not finish creating your account" }, { status: 500 });
  }

  const { error: linkErr } = await admin
    .from("restaurant_users")
    .upsert(
      { user_id: newUserId, restaurant_id },
      { onConflict: "user_id,restaurant_id" }
    );

  if (linkErr) {
    await admin.auth.admin.deleteUser(newUserId);
    console.error("[signup] restaurant link failed:", linkErr);
    return NextResponse.json({ error: "Could not finish creating your account" }, { status: 500 });
  }

  return NextResponse.json(
    { userId: newUserId, email, restaurant: restaurant.name },
    { status: 201 }
  );
}
