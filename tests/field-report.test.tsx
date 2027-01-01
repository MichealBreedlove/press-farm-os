import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import FieldReportPage from "@/app/admin/reports/operations/View";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { fieldMoney, margins, production, reportPeriod, shortages, losses,
  type Ordered, type Portion } from "@/lib/reports/field";
import { activity, changes, stockPrefix, type Change } from "@/lib/reports/field-activity";
import { loadActivity, loadField } from "@/lib/reports/field-server";
import { MEASURED_PICK } from "@/lib/yield-capture/measurement";
import { applyChange } from "@/lib/operations/inventory";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireAdmin: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (to:string) => { throw Error(to); } }));

const month = reportPeriod("2026-12-22");
const stamp = "2026-12-03T02:13:00Z";
const tray = { microgreen_batches: { microgreen_crops: { name:"Peas",variety:null } } };
const pack: Portion = {
  id:"1", item_id:"f", items:{ id:"f",name:"Fennel" }, quantity:4, unit:"lg", is_bonus:false, line_total:35,
  deliveries:{delivery_date:"2026-12-10",status:"logged"},
};
const order: Ordered = {
  id:"a", is_shorted:true, quantity_requested:5, quantity_fulfilled:3, unit_type:"lg",
  size_label:null, color_key:null, variety_key:null, menu_section:"regular",
  replacement_label:"Dill",replacement_quantity:1,replacement_item_id:"dill",replacement_unit:"sm",
  orders:{delivery_date:"2026-12-12",event_date:null,restaurants:{name:"PRESS"}},
  availability_items:{items:{name:"Fennel",unit_type:"ea"}},
};
const audit: Change = {
  entity:"order_items",record_key:"a",actor_id:"p",action:"update",occurred_at:stamp,
  changes:{ quantity_requested:{before:5,after:8}, pick_credit:{before:0,after:5},
    notes:{before:"secret",after:"private"}, assigned_to:{before:null,after:"p"} },
};
const profiles = [{id:"p",full_name:"Jordan"}];

describe("operations report", () => {
  it("uses Pacific midnights on each side of daylight-saving transitions and accepts leap months", () => {
    expect(reportPeriod("2026-03-10","7")).toMatchObject({
      start:"2026-03-04",end:"2026-03-10",from:"2026-03-04T08:00:00Z",until:"2026-03-11T07:00:00Z",
    });
    expect(reportPeriod("2026-11-02","28")).toMatchObject({from:"2026-10-06T07:00:00Z",until:"2026-11-03T08:00:00Z"});
    expect(reportPeriod("2026-12-22","2024-02").end).toBe("2024-02-29");
    expect(reportPeriod("2026-12-22","2027-01")).toEqual(month);
    expect(reportPeriod("2026-12-22","2026-00")).toEqual(month);
  });

  it("keeps extras, measured quantities, check marks, trays and unlike units separate", () => {
    const p = { plantings:{crop_name:"Fennel",variety:null},unit:"lg",quantity:5,source:"pick",notes:null };
    const report = production([p,{...p,quantity:3,notes:MEASURED_PICK},{...p,source:"manual",quantity:1.5},
      {...p,source:"manual",unit:"sm"}], [{microgreen_trays:tray,unit:"oz",yield_oz:1.2}],
      [pack,{...pack,id:"2",quantity:1,is_bonus:true}]);
    expect(report.planting).toMatchObject([{unit:"LG",first:4.5,second:5},{unit:"SM",first:5,second:0}]);
    expect(report.trays).toMatchObject([{name:"Peas",unit:"OZ",first:1.2}]);
    expect(report.delivered).toMatchObject([{name:"Fennel",unit:"LG",first:4,second:1}]);
  });
  it("counts one day across kitchens and preserves the original shortage alongside substitutes", () => {
    const other = { ...order, id:"b",orders:{...order.orders,restaurants:{name:"Understudy"}},quantity_fulfilled:null };
    const result = shortages([order,other,{...order,id:"c",is_shorted:false,quantity_fulfilled:null}]);
    expect(result).toMatchObject({ days:1,affected:1,lines:[
      {kitchen:"PRESS",unit:"LG",short:2,replacement:"1 SM Dill"},{kitchen:"Understudy",short:5},
    ]});
    expect(shortages(null)).toBeNull();
    expect(losses([{...tray,lost_reason:"Heat"},{...tray,lost_reason:"Heat"}])).toEqual({
      count:2,groups:[{name:"Peas",reason:"Heat",count:2}],
    });
    expect(losses(null)).toBeNull();
  });
  it("separates a shared catalog name across categories and pack sizes", () => {
    const herb = {...pack,items:{id:"f",name:"Fennel",category:"herbs_leaves"}};
    const micro = {...pack,id:"2",item_id:"other",items:{id:"other",name:"Fennel",category:"micros_leaves"}};
    const rows = production([],[],[herb,micro,{...herb,id:"3",size_label:"Baby"}]).delivered;
    expect(rows).toHaveLength(3);
    expect(rows?.map(r => r.name)).toContain("Fennel · Microgreens");
  });
  it("subtracts the expense ledger once even with priced shifts, preserving unknowns", () => {
    const delivered = [{delivery_date:"2026-12-10",total_value:100.10},{delivery_date:"2026-12-10",total_value:20.20}];
    const cost = [{category:"Labor",amount:33.30}];
    expect(fieldMoney(delivered,cost,[{hours:1.5,hourly_rate:22.2}])).toMatchObject({
      value:120.3,cost:33.3,balance:87,hours:1.5,wages:33.3,laborExpense:33.3,deliveryDays:1,
    });
    expect(fieldMoney(delivered,[],[{hours:2,hourly_rate:null}])).toMatchObject({
      balance:null,cost:null,hours:2,wages:null,missingRates:1,
    });
    expect(fieldMoney([],cost,null)).toMatchObject({value:null,balance:null,hours:null});
    expect(fieldMoney(delivered,[{category:"Other",amount:0}],[]).balance).toBe(120.3);
  });
  it("reports direct margins only for crops with both value and monthly allocations", () => {
    const setting = {key:"ops_cost_2026-12_f",value:JSON.stringify({labor:12,other:3,area:null}),updated_at:stamp};
    expect(margins(month.end,[pack],[])).toMatchObject({priced:[],total:1});
    expect(margins(month.end,[pack,{...pack,id:"2",is_bonus:true,line_total:5}],[setting]))
      .toMatchObject({priced:[{id:"f",margin:25,direct:15,value:40}],total:1});
    expect(margins(month.end,[{...pack,line_total:null}],[setting])?.priced).toEqual([]);
    expect(margins(month.end,[pack],[{...setting,value:"broken"}])).toBeNull();
  });
});

describe("manager accountability", () => {
  it("credits named people only, respects local dates and isolates broken stock", () => {
    const id = "11111111-2222-3333-4444-555555555555";
    const stock = applyChange(null,{id,action:"create",revision:0,unit:"bags",name:"Mix",site:"farm",
      category:"Supply",amount:5,threshold:1},"Sam",month.from);
    const next = applyChange(stock,{id,action:"receive",revision:1,amount:1},"Later",month.until);
    const timeline = activity(month, {
      profiles, orders:[{created_at:stamp,actor_id:"p",actor_name:"Original",action:"edited",delivery_date:null,restaurants:{name:"Events"}}],
      deliveries:[{closed_at:stamp,closed_by_name:"Receiver",delivery_date:"2026-12-02",restaurants:{name:"PRESS"}}],
      entries:[{created_by:"p",created_at:stamp,harvested_on:"2026-12-02",plantings:{crop_name:"Fennel"}}],
      tasks:[{completed_by:null,completed_at:stamp,title:"Water"}],
      supplies:[{key:stockPrefix + id,value:JSON.stringify(next)},{key:stockPrefix + "bad",value:"broken"}],
    });
    expect(timeline.invalid).toBe(1);
    expect(timeline.rows.map(r => r.actor)).toEqual(["Original","Receiver","Jordan",null,"Sam"]);
    expect(timeline.rows.at(-1)?.details).toEqual(["0 → 5 bags"]);
  });
  it("keeps references and notes private, resolves names, and never invents actors", () => {
    const rows = changes([audit],profiles,new Map([["order_items/a","PRESS · Fennel"]]));
    expect(rows?.[0]).toMatchObject({actor:"Jordan",title:"Order line updated · PRESS · Fennel",
      details:["Requested · 5 → 8","Already harvested · 0 → 5","Assigned · Unassigned → Jordan"]});
    expect(changes([audit],[])?.[0].actor).toBeNull();
    expect(changes(null,profiles)).toBeNull();
  });
});

const manager = vi.mocked(createAdminClient);
const auth = vi.mocked(requireAdmin);
beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({ok:true,user:{}} as Awaited<ReturnType<typeof requireAdmin>>);
});
const view = (name:string) => FieldReportPage({searchParams:Promise.resolve({period:month.key,view:name})});

function database(fail?: string) {
  const ranges: [string,number,number][] = [];
  const filters: [string,string,string][] = [];
  const from = vi.fn((table: string) => {
    const q = {
      select:() => q, like:() => q, order:() => q, in:() => q,
      eq:(key:string,v:string) => { filters.push([table,key,v]); return q; },
      gte:(key:string,v:string) => { filters.push([table,key,v]); return q; },
      lt:(key:string,v:string) => { filters.push([table,key,v]); return q; }, lte:() => q,
      single:() => ({data:fail === "farms" ? null : {id:"farm"}}),
      range:async(lo:number,hi:number) => {
        ranges.push([table,lo,hi]);
        if (table === fail && (table !== "order_items" || lo > 0)) return {error:"private database message",data:[]};
        if (table === "order_items") return {data:Array.from({length:lo === 0 ? 1000 : 1},(_,i) => ({...order,id:String(i+lo)}))};
        if (table === "profiles") return {data:profiles};
        if (table === "field_activity") return {data:Array.from({length:41},() => audit)};
        if (table === "microgreen_trays") return {data:[{...tray,lost_reason:"Heat"}]};
        return {data:[]};
      },
    };
    return q;
  });
  const db = {from} as unknown as ReturnType<typeof createAdminClient>;
  manager.mockReturnValue(db);
  return {ranges,filters,from,db};
}

describe("operations report access and completeness", () => {
  it.each([[401,"/login"],[403,"/order"]] as const)("denies %i before privileged reads",async (status,destination) => {
    auth.mockResolvedValue({ok:false,response:{status}} as Awaited<ReturnType<typeof requireAdmin>>);
    await expect(view("changes")).rejects.toThrow(destination);
    expect(manager).not.toHaveBeenCalled();
  });
  it("requires a single farm", async () => {
    const {from} = database("farms");
    expect(renderToStaticMarkup(await view("summary"))).toContain("Could not verify the farm");
    expect(from).toHaveBeenCalledTimes(1);
  });
  it("reads all pages and scopes explicit lost trays to the Pacific reporting period", async () => {
    const {ranges,filters,db} = database();
    const report = await loadField(db,"farm",month);
    expect(report.shortages?.lines).toHaveLength(1001);
    expect(ranges).toContainEqual(["order_items",1000,1999]);
    expect(filters).toContainEqual(["microgreen_trays","status","lost"]);
    expect(filters).toContainEqual(["microgreen_trays","terminated_at",month.until]);
    expect(filters).toContainEqual(["order_items","orders.restaurants.farm_id","farm"]);
  });
  it("does not show partial counts or raw errors while other sections remain available", async () => {
    database("order_items");
    const html = renderToStaticMarkup(await view("summary"));
    expect(html).toContain("Orders could not load");
    expect(html).toContain("Heat");
    expect(html).not.toContain("private database message");
    expect(html).not.toContain("Fennel");
  });
  it("keeps the existing timeline available when the new log is absent", async () => {
    database("field_activity");
    const html = renderToStaticMarkup(await view("changes"));
    expect(html).toContain("Detailed changes are unavailable");
    expect(html).toContain("view=activity");
    expect(html).toContain("/admin/reports?section=operations&amp;period=");
    expect(html).toContain('name="section" value="operations"');
    expect(html).not.toContain("private database message");
  });
  it("pages database changes without sending raw records to the browser", async () => {
    const {ranges,db} = database();
    const data = await loadActivity(db,"farm",month,2,true);
    expect(ranges).toContainEqual(["field_activity",40,80]);
    expect(data.next).toBe(true);
    expect(data.rows).toHaveLength(40);
    expect(JSON.stringify(data.rows)).not.toContain("secret");
  });
});
