import {redirect} from "next/navigation";
import {requireAdmin} from "@/lib/api-auth";
import {createClient} from "@/lib/supabase/server";
import {todayPacific} from "@/lib/utils";
import {loadDashboard} from "@/lib/farm-plan/server";
import {previewOnly} from "@/lib/operations/preview";
import FarmPlan from "./FarmPlan";

export const dynamic="force-dynamic";
export default async function Page(){
  const auth=await requireAdmin(await createClient());
  if(!auth.ok) redirect(auth.response.status===401?"/login":"/order");
  const data=await loadDashboard(todayPacific()).catch(()=>null);
  if(!data) return <main className="p-6"><h1 className="page-title">Farm outlook</h1>
    <p role="alert">Could not verify the farm. Refresh before planning.</p></main>;
  return <FarmPlan data={data} simulate={previewOnly()}/>;
}
