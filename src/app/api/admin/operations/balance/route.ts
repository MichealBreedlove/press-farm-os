import {NextResponse} from "next/server";
import {requireAdmin} from "@/lib/api-auth";
import {createClient} from "@/lib/supabase/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {previewOnly} from "@/lib/operations/preview";
import {todayPacific} from "@/lib/utils";
import {loadCrewWork} from "@/lib/farm-plan/server";
import {balanceCrew,reviewAssignment} from "@/lib/farm-plan/staffing";

const fail=(error:string,status:number)=>NextResponse.json({error},{status});
const stale=()=>fail("Work, dates or staffing changed. Refresh before assigning this task.",409);

export async function POST(request:Request) {
  const auth=await requireAdmin(await createClient());
  if(!auth.ok) return auth.response;
  if(previewOnly()) return fail("Preview assignments are simulations.",403);
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json") return fail("Send JSON.",415);
  const body=await request.json().catch(()=>null);
  const today=todayPacific();
  if(body?.confirmed!==true || body.today!==today || !body.model || !body.limits ||
     typeof body.review!=="string" || !body.review || body.review.length>5000) return fail("Review the current assignment.",400);
  try {
    const db=createAdminClient(auth.user.id);
    const farm=await db.from("farms").select("id").single();
    if(farm.error || !farm.data?.id) return fail("Could not verify the farm.",503);
    const work=await loadCrewWork(db,farm.data.id,today);
    if(!work.people.some(p=>p.owner && p.id===auth.user.id)) return fail("Active manager required.",403);
    const plan=balanceCrew(today,work,body.model,body.limits);
    const choice=plan?.pending.find(c=>c.person && reviewAssignment(c)===body.review);
    if (!choice?.person || !choice.slot.revision) return stale();
    // Optimistic, single-row assignment. No due date, task status, notes,
    // existing assignment, staged work or generated work can change here.
    const person=choice.person.id;
    const {data,error}=await (db as any).from("farm_tasks")
      .update({assigned_to:person,assignee_ids:[person]})
      .eq("id",choice.slot.id).eq("farm_id",farm.data.id).eq("status","open").eq("source","manual")
      .eq("updated_at",choice.slot.revision).eq("assignee_ids","{}").is("assigned_to",null)
      .is("microgreen_batch_id",null).is("microgreen_crop_id",null).is("planting_id",null)
      .is("stage_group_id",null).is("due_time",null).select("id,assigned_to").maybeSingle();
    if(error) return fail("Could not verify the assignment. Check Tasks before retrying.",503);
    if(!data || data.id!==choice.slot.id || data.assigned_to!==person) return stale();
    return NextResponse.json({id:data.id,person});
  } catch {
    return fail("Could not verify crew work. Check Tasks before retrying.",503);
  }
}
