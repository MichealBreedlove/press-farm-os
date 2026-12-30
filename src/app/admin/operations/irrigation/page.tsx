import Link from "next/link";
import {redirect} from "next/navigation";
import {requireAdmin} from "@/lib/api-auth";
import {createClient} from "@/lib/supabase/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {loadWeather} from "@/lib/operations/weather-server";
import {zoneKey,zones,type Zone} from "@/lib/operations/irrigation";
import {todayPacific} from "@/lib/utils";
import {previewOnly} from "@/lib/operations/preview";
import WaterPlan from "./WaterPlan";

export const dynamic="force-dynamic";
async function loadZones():Promise<Zone[]|null|undefined>{
  try{
    const db=createAdminClient();
    const farm=await db.from("farms").select("id").single();
    if(!farm.data || farm.error)return;
    const result=await db.from("farm_settings").select("value")
      .eq("farm_id",farm.data.id).eq("key",zoneKey).maybeSingle();
    if(result.error)return;
    if(!result.data)return null;
    return zones(JSON.parse(result.data.value??"null"))??undefined;
  }catch{return;}
}

export default async function IrrigationPage(){
  const auth=await requireAdmin(await createClient());
  if(!auth.ok)redirect(auth.response.status===401?"/login":"/order");
  const today=todayPacific();
  const [weather,initial]=await Promise.all([loadWeather(today),loadZones()]);
  return <main id="main" className="mx-auto max-w-4xl space-y-4 px-4 pb-24 pt-4 text-farm-dark">
    <Link className="inline-flex min-h-11 items-center font-semibold underline" href="/admin/farm-plan" prefetch={false}>Back to Farm outlook</Link>
    {initial===undefined?<p role="alert">Unable to verify zone settings. Reload before planning water.</p>:
      <WaterPlan today={today} weather={weather} initial={initial} practice={previewOnly()}/>}
  </main>;
}
