import { redirect } from "next/navigation";
import { exploreQuery } from "@/lib/admin-order-links";

/**
 * /admin/orders/explorer — folded into /admin/orders?view=explore.
 * Kept as a redirect so bookmarks and old links keep working.
 */
export default async function OrderExplorerRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect("/admin/orders?" + exploreQuery(await searchParams));
}
