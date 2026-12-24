import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { SignupForm } from "./SignupForm";

export const metadata: Metadata = {
  title: "Create a chef account",
  robots: { index: false, follow: false },
};

/**
 * /signup — Public chef self-signup. Mirrors the /login layout. Unlike the
 * admin Users picker (which hides Events because chefs there assign to a real
 * restaurant and events surface everywhere via is_event_item), Events is a
 * valid signup target — the Events team places their own orders for flowers,
 * branches, and other event items.
 */
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const admin = createAdminClient();
  const { data: restaurants } = await admin
    .from("restaurants")
    .select("id, name")
    .order("name");

  return <SignupForm preview={previewOnly()} restaurants={restaurants ?? []} />;
}
