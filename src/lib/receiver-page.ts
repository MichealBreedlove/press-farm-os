import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types";

/** Gate for the receiver's task pages: an active receiver, or an admin peeking. */
export async function requireReceiverPage(): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data } = await supabase
    .from("profiles").select("role, is_active").eq("id", user.id).single();
  const profile = data as Pick<Profile, "role" | "is_active"> | null;
  if (!profile) redirect("/login");
  if (profile.role !== "admin" && !(profile.role === "receiver" && profile.is_active !== false)) {
    redirect("/");
  }
}
