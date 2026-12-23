import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Practice } from "./Practice";

export const dynamic = "force-dynamic";
export const metadata = { title: "Practice · Práctica", robots: { index: false } };

export default async function PracticePage({ searchParams }: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?next=/practice");
  const { data: profile }: { data: { is_active: boolean; must_change_password: boolean } | null } = await db.from("profiles")
    .select("is_active, must_change_password").eq("id", user.id).single();
  if (!profile?.is_active) redirect("/");
  if (profile.must_change_password) redirect("/set-password");
  // Do not forward the profile, access tokens, or any farm data.
  return <Practice initialLang={(await searchParams).lang === "es" ? "es" : "en"} />;
}
