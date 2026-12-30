import type {createAdminClient} from "@/lib/supabase/admin";
import {loadWeather} from "@/lib/operations/weather-server";
import {loadFieldGuide} from "@/lib/operations/field-guide-server";
import {loadPlanning} from "@/lib/planning/server";
import {harvestDesk} from "@/lib/briefing/harvest";
import {morning,type MorningInput} from "@/lib/briefing/morning";
import {addDaysISO} from "@/lib/utils";
import Morning from "./Morning";

// Stream this section separately. Skip supply calculations when no kitchen
// needs a handoff over the next seven days.
export default async function MorningLoader({db,input}:{db:ReturnType<typeof createAdminClient>;input:MorningInput}){
  const {today,days}=input;
  const check=days?.some(d=>d.pending.length&&d.date>=today&&d.date<=addDaysISO(today,6));
  const [field,weather,risks]=await Promise.all([
    loadFieldGuide(db).then(r=>r.initial).catch(()=>null),
    loadWeather(today).catch(()=>[]),
    check?loadPlanning(today,"openWeek").then(harvestDesk).catch(()=>null):days?{alerts:[],skipped:0}:null,
  ]);
  return <Morning plan={morning(input,{field,weather,risks})}/>;
}
