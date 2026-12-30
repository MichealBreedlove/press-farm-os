import {createAdminClient} from "@/lib/supabase/admin";
import {lowSeed} from "@/lib/operations/inventory";
import {loadInventory} from "@/lib/operations/inventory-server";
import {loadReorderPlan} from "@/lib/operations/reorder-server";
import {reorderList} from "@/lib/operations/reorder";
import {SEEDS_ENABLED} from "@/lib/constants";
import {loadPlanning} from "@/lib/planning/server";
import {previewOnly} from "@/lib/operations/preview";
import {fetchAllRows} from "@/lib/fetch-all";
import {staffWork,type StaffJob} from "./staffing";
import type {Dashboard} from "./answers";
import {outlook} from "./outlook";

type Db=ReturnType<typeof createAdminClient>;
export async function loadCrewWork(db:Db,farmId:string,today:string){
  const [roster,tasks]=await Promise.all([
    fetchAllRows<{id:string;full_name:string|null;role:string}>((lo,hi)=>db.from("profiles")
      .select("id,full_name,role").eq("is_active",true).in("role",["admin","head_farmhand","harvester"])
      .order("id").range(lo,hi)),
    fetchAllRows<StaffJob>((lo,hi)=>(db as any).from("farm_tasks")
      .select("id,title,updated_at,status,type,due_date,due_time,starts_on,source,planting_id,assigned_to,assignee_ids,stage_group_id,stage_index,microgreen_crop_id,microgreen_batch_id")
      .eq("farm_id",farmId).in("status",["open","snoozed"]).order("id").range(lo,hi)),
  ]);
  if(roster.error || tasks.error) throw new Error("Incomplete crew data");
  const people=roster.data.map(p=>({id:p.id,name:p.full_name?.trim()|| (p.role==="admin"?"Farm owner":"Farm hand"),owner:p.role==="admin"}))
    .sort((a,b)=>Number(b.owner)-Number(a.owner)||a.name.localeCompare(b.name));
  return staffWork(today,people,tasks.data);
}

export async function loadDashboard(today:string):Promise<Dashboard>{
  const db=createAdminClient();
  const farm=await db.from("farms").select("id").single();
  if(farm.error||!farm.data?.id) throw new Error("Cannot identify a single farm");
  const id=farm.data.id;
  const [planned,work,counts]=await Promise.all([
    loadPlanning(today,"outlook").then(p=>({confirmed:outlook(p),estimated:outlook(p,true)})).catch(()=>null),
    loadCrewWork(db,id,today).catch(()=>null),
    loadInventory(db,id).then(async inventory=>{
      const supplyPlan=SEEDS_ENABLED && !inventory.seedIssue
        ? await loadReorderPlan(db,id,today,inventory.seeds).catch(()=>null) : null;
      return {inventory,orders:reorderList(inventory,supplyPlan),incomplete:SEEDS_ENABLED&&!supplyPlan};
    }).catch(()=>null),
  ]);
  const inventory=counts?.inventory;
  return {today,confirmed:planned?.confirmed??null,estimated:planned?.estimated??null,work,
    ai:!previewOnly() && !!process.env.ANTHROPIC_API_KEY,seedIssue:!!inventory?.seedIssue,
    recommendations:counts?[...counts.orders.supplies,...counts.orders.seeds].map(r=>
      r.label+" · "+r.context+" · "+(r.amount===null?"Check quantity":"Order "+r.amount+" "+r.unit)+" · "+r.explanation+(r.lotChecks?.map(l=>" · "+l.reason+" · "+l.label).join("")??"")):[],
    incompleteSeeds:!!counts?.incomplete,
    low:inventory ? [
      ...inventory.stock.filter(s=>s.quantity<=s.threshold).map(s=>s.name+" · "+s.quantity+" "+s.unit+" remaining · reorder at "+s.threshold),
      ...inventory.seeds.filter(lowSeed).map(s=>s.name+" · "+(s.checkDelivery?"verify delivery":s.quantity==null?"check seed count":s.quantity+" "+s.unit+" remaining")),
    ]:null};
}
