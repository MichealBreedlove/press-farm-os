import type { BoardTask } from "./board";
import { isForPerson } from "./assign";
import { dueStart } from "./due";
import { groupWorkday } from "./workday";
import { addDaysISO } from "@/lib/utils";

export type CrewFilter = "assigned" | "shared" | "next";

/** A shortcut to an existing card only. Never grant access to another task or
 * mix upcoming assignments into today's queue. Honor the farm's due windows. */
export function crewQueue(rows:BoardTask[], me:string, today:string, filter:CrewFilter|null) {
  const tomorrow=addDaysISO(today,1);
  const mine=rows.filter(t=>!t.completed_at && !t.is_microgreen && isForPerson(t.assignee_ids,me));
  const due=mine.filter(t=>dueStart(t)<=today);
  if (filter==="next" || (!filter && !due.length)) {
    return mine.filter(t=>dueStart(t)===tomorrow)
      .sort((a,b)=>a.priority-b.priority || a.due_date.localeCompare(b.due_date));
  }
  const grouped=groupWorkday(due,today);
  return [...grouped.urgent,...grouped.overdue,...grouped.due,...grouped.week,...grouped.month]
    .filter(t=>!filter || (filter==="assigned" ? t.assignee_ids.length>0 : t.assignee_ids.length===0));
}

export const NOTE_LIMIT=1000;
export const draftKey=(actor:string,id:string)=>
  "pressfarm:task-note:1:"+encodeURIComponent(actor)+":"+encodeURIComponent(id);

export function parseDraft(raw:string|null):string|null {
  if (!raw) return null;
  try {
    const draft=JSON.parse(raw);
    if (typeof draft?.note==="string" && draft.note.trim() && draft.note.length<=NOTE_LIMIT) return draft.note;
  } catch { /* Invalid device data is never submitted. */ }
  return null;
}

/** Do not overwrite a newer draft from a different tab, including when a
 * completion request finishes after that tab has edited the note. */
export function changeDraft(storage:Pick<Storage,"getItem"|"setItem"|"removeItem">, key:string,
  expected:string|null, next:string|null):"saved"|"changed"|"unavailable" {
  try {
    if (storage.getItem(key)!==expected) return "changed";
    if (next===null) storage.removeItem(key);
    else storage.setItem(key,next);
    return "saved";
  } catch { return "unavailable"; }
}

/** Keep requests for ordinary completion and undo exactly as they were. */
export function crewRequest(action:"complete"|"reopen",note?:string):RequestInit {
  const text=action==="complete" ? note?.trim() : "";
  if (!text) return {method:"POST"};
  if (text.length>NOTE_LIMIT) throw new Error("Observation too long");
  return {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({completion_notes:text})};
}
