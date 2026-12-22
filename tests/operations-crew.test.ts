import { describe,expect,it } from "vitest";
import { buildCrew, crewSummary, reviewKey, type CrewItem, type CrewTask } from "@/lib/operations/crew";
import { loadCrew } from "@/lib/operations/crew-server";
import { demoCrew, demoPlant, demoTask } from "./operations-crew-fixture";

const day = "2026-03-08";
const { people } = demoCrew(day);
const plant = demoPlant(day);
const task = demoTask(day);
const item: CrewItem = {id:"item1",category:"roots",standard_tasks:[{id:"job1",title:"Weed",day:61,from:"sow"}]};
const suggest = (patch = {}, existing:CrewTask[] = [], items:CrewItem[] = []) =>
  buildCrew(day, people, existing, [{...plant,...patch}],items).suggestions;

describe("manager-reviewed crew work", () => {
  it("counts a shared assignment once and respects the site and blocked stages", () => {
    const data = buildCrew(day,people,[
      {...task,assignee_ids:["alex","admin"]},
      {...task,id:"late",due_date:"2026-03-07",location_place:null},
      {...task,id:"s",stage_group_id:"group",stage_index:1,status:"snoozed",due_date:"2026-04-01"},
      {...task,id:"t",stage_group_id:"group",stage_index:2},
      {...task,id:"done",location_place:"understudy",status:"completed",completed_at:"2026-03-09T06:59:00Z",completed_by:"alex"},
      {...task,id:"old",status:"completed",completed_at:"2026-03-08T07:59:00Z"},
    ], [plant],[]);
    expect(crewSummary(data,"all")).toEqual({overdue:1,due:1,completed:1,suggested:1});
    expect(crewSummary(data,"farm")).toEqual({overdue:0,due:1,completed:0,suggested:1});
    expect(crewSummary(data,"unplaced").overdue).toBe(1);
    expect(crewSummary(data,"understudy").completed).toBe(1);
    expect(data.work.find(w => w.done)?.completedBy).toBe("alex");
    expect(data.work.find(w => w.id==="task1")?.assignees).toEqual(["alex","admin"]);
  });
  it("offers only the next planting step, using the greenhouse before transplanting", () => {
    const planned = {status:"planned",sow_date:day,transplant_date:"2026-03-10",harvest_start:"2026-03-20",tasks_on:false};
    expect(suggest(planned)).toMatchObject([{type:"sow",source:"manual",location_place:"greenhouse",generator_key:"crew:planting:p1:sow"}]);
    expect(suggest({...planned,tasks_on:true})).toMatchObject([{source:"planting", generator_key:"planting:p1:sow"}]);
    expect(suggest({...planned,tasks_on:true},[{...task,planting_id:"p1",planting_step:"sow"}])).toEqual([]);
    expect(suggest({...planned,status:"planted"})).toMatchObject([{type:"transplant",location_place:"farm",due_date:"2026-03-10"}]);
    expect(suggest({...planned,sow_date:"2026-03-16"})).toEqual([]);
    expect(suggest({status:"cancelled"})).toEqual([]);
    expect(suggest({status:"terminated"})).toEqual([]);
  });
  it("uses real care deadlines, separate readiness checks and bilingual task copy", () => {
    const jobs = suggest({},[],[item]);
    expect(jobs).toMatchObject([
      {type:"harvest",planting_step:null,due_date:day,title_es:expect.stringContaining("Revisar")},
      {type:"maintenance",planting_step:"care",due_date:"2026-03-09",title_es:expect.stringContaining("Deshierbar")},
    ]);
    expect(suggest({termination_date:day},[],[item])).toHaveLength(1);
    expect(suggest({tasks_on:false},[],[item])).toHaveLength(1);
    expect(reviewKey(jobs[0])).not.toBe(reviewKey({...jobs[0], location_rows:"2"}));
  });
  it("keeps tray work owner-only, including a manually linked batch", () => {
    expect(suggest({category:"microgreens"})).toEqual([]);
    expect(suggest({},[],[{...item,category:"micros_leaves"}])).toEqual([]);
    const data = buildCrew(day,people,[{...task,microgreen_batch_id:"batch"}],[],[]);
    expect(data.work[0]).toMatchObject({ownerOnly:true,assignees:["admin"]});
  });
  it("checks all pages, keeps explicit field jobs for dual-use crops and fails closed on partial reads", async () => {
    const rows: Record<string,unknown[]> = {
      farm_tasks: [...Array.from({length:1000}, (_,i) => ({...task,id:String(i),status:"cancelled"})),
        {...task, generator_key:"crew:harvest:p1"}],
      plantings:[plant,
        {...plant,id:"p2",item_id:"tray",location_place:"greenhouse"},
        {...plant,id:"p3",item_id:"tray",location_place:null},
        {...plant,id:"p4",item_id:"tray",quantity_unit:"trays"},
        {...plant,id:"p5",item_id:"tray",status:"planned",sow_date:day,transplant_date:"2026-03-10"},
        {...plant,id:"p6",item_id:"tray"},
      ],
      microgreen_crops:[{item_id:"tray"}],
    };
    let fail = false;
    const db = { from(table:string) {
      return {
        select() { return this; },
        eq(key:string,value:string|boolean) {
          expect([key,value]).toEqual(table === "profiles" ? ["is_active",true] : ["farm_id","farm"]);
          return this;
        },
        in(key:string,values:string[]) {
          if (key === "role") expect(values).toEqual(["admin","head_farmhand","harvester"]);
          return this;
        },
        order(key:string) { expect(key).toBe("id"); return this; },
        async range(lo:number,hi:number) {
          return {data:(rows[table] ?? []).slice(lo,hi+1),error:fail && lo > 0 ? "offline" : null};
        },
      };
    }} as unknown as Parameters<typeof loadCrew>[0];
    const result = await loadCrew(db,"farm",day);
    expect(result.suggestions).toMatchObject([{planting_id:"p6",type:"harvest",location_place:"farm"}]);
    expect(result.work).toHaveLength(1);
    fail = true;
    await expect(loadCrew(db,"farm",day)).rejects.toThrow("Crew records unavailable");
  });
  it("deduplicates generated, explicitly dismissed, manually entered and completed jobs", () => {
    for (const status of ["open","completed","cancelled","snoozed"]) {
      expect(suggest({},[{...task,status,generator_key:"crew:harvest:p1",due_date:"2026-03-01"}])).toEqual([]);
    }
    const same = {...task,item_id:"item1",type:"harvest"};
    expect(suggest({},[same])).toEqual([]);
    expect(suggest({},[{...same,planting_id:"other"}])).toHaveLength(1);
    expect(suggest({},[{...same,location_place:"press"}])).toHaveLength(1);
    expect(suggest({},[{...task,title:"Check harvest readiness · Carrots"}])).toEqual([]);
  });
});
