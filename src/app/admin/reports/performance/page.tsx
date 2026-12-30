import Link from "next/link";
import {redirect} from "next/navigation";
import {requireAdmin} from "@/lib/api-auth";
import {createClient} from "@/lib/supabase/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {todayPacific} from "@/lib/utils";
import {readPerformance} from "@/lib/reports/performance-server";
import Performance from "./Performance";

export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{days?:string}>}){
  const auth=await requireAdmin(await createClient());
  if(!auth.ok)redirect(auth.response.status===401?"/login":"/order");
  const days=(await searchParams).days==="7"?"7":"28";
  const report=await readPerformance(createAdminClient(),todayPacific(),days).catch(()=>null);
  return <main id="main" className="mx-auto max-w-3xl space-y-3 px-4 pb-28 pt-3">
    <Link className="inline-flex min-h-11 items-center underline" href="/admin/reports" prefetch={false}>Back to reports</Link>
    {report?<Performance report={report}/>:<p role="alert">The full comparison could not load. Refresh to verify harvest, shift, task and waste records.</p>}
  </main>;
}
