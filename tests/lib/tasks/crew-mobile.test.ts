import { describe,expect,it } from "vitest";
import type { BoardTask } from "@/lib/tasks/board";
import { crewQueue, changeDraft, draftKey, parseDraft, crewRequest, NOTE_LIMIT } from "@/lib/tasks/crew-mobile";

const today="2027-03-11"; // Thursday
function row(id:string,patch:Partial<BoardTask>={}):BoardTask {
  return {id,title:id,title_es:null,description:null,description_es:null,type:"maintenance",
    due_date:today,due_time:null,priority:2,photo_urls:[],completed_at:null,completed_by_name:null,
    assignee_ids:["me"],assignee_names:["Alex"],location_place:"farm",location_quadrant:null,location_rows:null,
    stage_index:null,stage_count:null,is_microgreen:false,subject:null,...patch};
}
const rows=[
  row("month",{due_date:"2027-03-31",due_kind:"month"}),
  row("shared",{assignee_ids:[]}),
  row("late",{due_date:"2027-03-08",priority:4}),
  row("urgent",{assignee_ids:["you","me"],priority:1}),
  row("week",{due_date:"2027-03-17",due_kind:"week"}),
  row("tomorrow",{due_date:"2027-03-12"}),
  row("later",{due_date:"2027-03-13"}),
  row("others",{assignee_ids:["you"]}),
  row("owner",{is_microgreen:true}),
  row("closed",{completed_at:"2027-03-11T20:00:00Z"}),
];
const ids=(filter:Parameters<typeof crewQueue>[3])=>crewQueue(rows,"me",today,filter).map(t=>t.id);

describe("personal work shortcuts",()=>{
  it("retains the board priority, Thursday windows and shared assignments",()=>{
    expect(ids(null)).toEqual(["urgent","late","shared","week","month"]);
    expect(ids("assigned")).toEqual(["urgent","late","week","month"]);
    expect(ids("shared")).toEqual(["shared"]);
    expect(ids("next")).toEqual(["tomorrow"]);
    expect(rows[0].id).toBe("month");
  });
  it("can start with tomorrow but never fills an empty filter with another group",()=>{
    const future=rows.filter(t=>t.id==="tomorrow");
    expect(crewQueue(future,"me",today,null)).toEqual(future);
    expect(crewQueue(future,"me",today,"assigned")).toEqual([]);
    expect(crewQueue(future,"you",today,null)).toEqual([]);
  });
});

describe("field observations",()=>{
  const key=draftKey("actor","task");
  const saved=JSON.stringify({note:"Row 4 needs a coupling"});
  it("isolates account and task drafts and rejects malformed device data",()=>{
    expect(draftKey("other","task")).not.toBe(key);
    expect(draftKey("actor","next")).not.toBe(key);
    expect(draftKey("a:b","c")).not.toBe(draftKey("a","b:c"));
    expect(parseDraft(saved)).toBe("Row 4 needs a coupling");
    for(const raw of [null,"{","null","true",JSON.stringify({note:0}),JSON.stringify({note:"  "}),
      JSON.stringify({note:"x".repeat(NOTE_LIMIT+1)})]) expect(parseDraft(raw)).toBeNull();
  });
  it("retains another tab's changes across a delayed save or clear",()=>{
    const map=new Map<string,string>();
    const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
    expect(changeDraft(storage,key,null,saved)).toBe("saved");
    expect(changeDraft(storage,key,null,"stale")).toBe("changed");
    expect(changeDraft(storage,key,"stale",null)).toBe("changed");
    expect(map.get(key)).toBe(saved);
    expect(changeDraft({...storage,removeItem:()=>{throw new Error();}},key,saved,null)).toBe("unavailable");
    expect(changeDraft(storage,key,saved,null)).toBe("saved");
    expect(map.has(key)).toBe(false);
  });
  it("only attaches an explicit observation to completion and never to undo",()=>{
    expect(crewRequest("complete")).toEqual({method:"POST"});
    expect(crewRequest("complete","  ")).toEqual({method:"POST"});
    expect(crewRequest("reopen","ignored")).toEqual({method:"POST"});
    expect(crewRequest("complete","  Fuga en hilera 4  ")).toEqual({method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({completion_notes:"Fuga en hilera 4"})});
    expect(()=>crewRequest("complete","x".repeat(NOTE_LIMIT+1))).toThrow();
  });
});
