import { fetchAllRows } from "@/lib/fetch-all";
import type { createAdminClient } from "@/lib/supabase/admin";
import { packetKey, packetTerms, type VendorBook } from "./seed-purchases";
import { savePlanningSetting } from "./planning-setting-server";

type Db=ReturnType<typeof createAdminClient>;
const prefix="seed-packet-v1:";

export async function loadPacketTerms(db:Db,farm:string) {
  const {data,error}=await fetchAllRows<{key:string;value:string|null}>((lo,hi)=>
    db.from("farm_settings").select("key,value").eq("farm_id",farm)
      .like("key",prefix+"%").order("key").range(lo,hi));
  if(error) throw new Error("Cannot read packet specifications");
  const book:VendorBook={};
  for(const row of data){
    const key=row.key.slice(prefix.length);
    const terms=packetTerms(JSON.parse(row.value??"null"));
    if(!terms || !key.startsWith("[")) throw new Error("Check packet settings");
    book[key]=terms;
  }
  return book;
}

export async function savePacketTerms(db:Db,input:unknown) {
  const v=input as {itemId:string;variety:string|null;previous:unknown;terms:unknown};
  const next=packetTerms(v?.terms);
  const before=packetTerms(v?.previous);
  if(!next || (v?.previous!==null && !before) || typeof v?.itemId!=="string" ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v.itemId) ||
      (v.variety!==null && (typeof v.variety!=="string" || v.variety.length>120 || /[\r\n]/.test(v.variety))))
    return {status:400,body:{error:"Check supplier, seeds per packet, delivery days and cost."}};
  const farm=await db.from("farms").select("id").single();
  if (farm.error || !farm.data?.id) throw new Error("Farm unavailable");
  const item=await db.from("items").select("id").eq("id",v.itemId).eq("farm_id",farm.data.id)
    .eq("is_archived",false).maybeSingle();
  if(item.error || !item.data?.id) return {status:409,body:{error:"Check the crop and reload."}};
  const key=prefix+packetKey(item.data.id,v.variety);
  const ok=await savePlanningSetting(db,farm.data.id,key,before,next);
  return ok ? {status:200,body:{terms:next}} :
    {status:409,body:{error:"Packet details changed. Reload and check the latest values."}};
}
