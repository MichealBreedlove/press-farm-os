import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { UsersClient } from "./UsersClient";

export default async function AdminUsersPage() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const { user } = auth;

  const admin = createAdminClient();

  const [{ data: profiles }, { data: authData }, { data: restaurantsRaw }] = await Promise.all([
    admin
      .from("profiles")
      .select("id, full_name, role, is_active, created_at, restaurant_users(restaurant_id, restaurants(name))")
      .order("created_at", { ascending: true }),
    admin.auth.admin.listUsers(),
    // Events is now a real ordering restaurant with its own team (Briget,
    // Camber) — surface it in the invite picker like any other restaurant.
    admin
      .from("restaurants")
      .select("id, name")
      .order("name"),
  ]);

  const emailMap: Record<string, string> = {};
  for (const u of authData?.users ?? []) {
    emailMap[u.id] = u.email ?? "";
  }

  const users = (profiles ?? []).map((p: any) => ({
    id: p.id,
    full_name: p.full_name,
    email: emailMap[p.id] ?? "",
    role: p.role,
    is_active: p.is_active,
    restaurants: (p.restaurant_users ?? [])
      .map((ru: any) => ru.restaurants?.name)
      .filter((n: string | undefined) => Boolean(n)),
  }));

  return (
    <main className="mx-auto max-w-3xl pb-24">
      <div className="px-4 py-6">
        <UsersClient
          users={users}
          restaurants={restaurantsRaw ?? []}
          currentUserId={user.id}
        />
      </div>
    </main>
  );
}
