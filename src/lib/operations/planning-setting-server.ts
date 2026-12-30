import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

/** Update one verified manager setting only if the previously displayed
 * value matches. The updated_at predicate covers reads racing another save.
 * No upsert may overwrite the other manager's first insert. */
export async function savePlanningSetting(db:Db, farmId:string, key:string, before:unknown, next:unknown) {
  const current=await db.from("farm_settings").select("value,updated_at")
    .eq("farm_id",farmId).eq("key",key).maybeSingle();
  if (current.error) throw new Error("Cannot read previous setting");
  const saved=current.data?.value ? JSON.parse(current.data.value) : key==="greenhouse_racks" ? [] : null;
  if (JSON.stringify(saved)!==JSON.stringify(before)) return false;
  const value=JSON.stringify(next);
  if (current.data && !current.data.updated_at) return false;
  const write=current.data ?
    db.from("farm_settings").update({value}).eq("farm_id",farmId).eq("key",key).eq("updated_at",current.data.updated_at!) :
    db.from("farm_settings").insert({farm_id:farmId,key,value});
  const result=await write.select("key").maybeSingle();
  if (result.error?.code==="23505" || (!result.error && !result.data)) return false;
  if (result.error) throw new Error("Cannot confirm save");
  return true;
}
