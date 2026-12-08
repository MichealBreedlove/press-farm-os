import Link from "next/link";
import { redirect } from "next/navigation";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { isMonth, monthName } from "@/lib/receipts";
import { loadReceiptMonth } from "@/lib/receipts-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
import { ReceiptsReview } from "./ReceiptsReview";

export const dynamic = "force-dynamic";

/**
 * /admin/expenses/receipts — the month's receipts, reviewed and then sent to
 * purchasing. Nothing leaves from here until the Send button is pressed and
 * confirmed; the month-end reminders only link to this page.
 */
export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/");

  const { month: monthParam } = await searchParams;
  const thisMonth = todayPacific().slice(0, 7);
  const month = isMonth(monthParam) ? monthParam : thisMonth;
  const data = await loadReceiptMonth(admin, month);

  const shift = (by: number) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + by, 15));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };

  return (
    <main className="pb-28">
      <EditorialHero eyebrow="Expenses" title="Receipts" subtitle={`${monthName(month)} · review, then send`} flower="chive-blossom" backHref={`/admin/expenses?month=${month}`} />
      <div className="px-4 pt-4 flex items-center justify-between text-sm">
        <Link href={`/admin/expenses/receipts?month=${shift(-1)}`} className="text-farm-green min-h-[44px] inline-flex items-center">← {monthName(shift(-1))}</Link>
        {month < thisMonth && (
          <Link href={`/admin/expenses/receipts?month=${shift(1)}`} className="text-farm-green min-h-[44px] inline-flex items-center">{monthName(shift(1))} →</Link>
        )}
      </div>
      <div className="px-4 py-4">
        <ReceiptsReview key={month} data={data} label={monthName(month)} />
      </div>
    </main>
  );
}
