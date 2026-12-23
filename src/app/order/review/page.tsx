import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { OrderReview } from "./OrderReview";

export default async function OrderReviewPage() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  return <OrderReview actorId={user.id} />;
}
