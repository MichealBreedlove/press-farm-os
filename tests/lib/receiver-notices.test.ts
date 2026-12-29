import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendReceiverNotice } from "@/lib/receiver-notify";
import { POST } from "@/app/api/orders/send-to-receiver/route";
import { GET } from "@/app/api/cron/receiver-notify/route";

const { from, mail, insert, gt } = vi.hoisted(()=>({from:vi.fn(),mail:vi.fn(),insert:vi.fn(),gt:vi.fn()}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from})}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({})}));
vi.mock("@/lib/api-auth",()=>({requireCronSecret:()=>null,requireAdmin:()=>({ok:true,user:{id:"manager"}})}));
vi.mock("@/lib/materialize-deliveries",()=>({materializeDeliveryItems:()=>({created:1})}));
vi.mock("@/lib/resend/client",()=>({safeResendSend:mail}));
vi.mock("@/emails/receiver-daily",()=>({default:()=>null}));

const date = "2026-12-28";
const send = ()=>POST(new Request("http://localhost/api/orders/send-to-receiver",{method:"POST",body:JSON.stringify({date})}));
const scheduled = ()=>GET(new Request("http://localhost/api/cron/receiver-notify"));
let settings: {data:{value:string}|null;error?:string};
let badOrders = false;
beforeEach(()=>{
  vi.stubEnv("RESEND_API_KEY","mock");
  vi.clearAllMocks();
  badOrders=false;
  settings={data:{value:"Box@example.test, box@example.test"}};
  mail.mockResolvedValue({data:{id:"test-message"}});
  insert.mockResolvedValue({error:null});
  gt.mockResolvedValue({count:0});
  const item={id:"pea",name:"Peas",unit_type:"lg"};
  from.mockImplementation((table:string)=>{
    switch(table){
      case "receiver_notify_log": return {insert,select:()=>({eq:()=>({gt})})};
      case "delivery_dates": return {select:()=>({eq:()=>({maybeSingle:()=>({data:{date}})})})};
      case "profiles": return {select:()=>({eq(){return this;},limit(){return this;},maybeSingle:()=>({data:{id:"system"}})})};
      case "farm_settings": return {select:()=>({eq:()=>({maybeSingle:()=>settings})})};
      case "restaurants": return {select:()=>({not:()=>({order:()=>({data:[{id:"r",name:"PRESS"}]})})})};
      case "deliveries": return {select:()=>({eq:()=>({data:[]})})};
      case "orders": return {
        update:()=>({eq:()=>({eq:()=>({count:1})})}),
        select:()=>({eq:()=>badOrders ? {error:"offline"} : {data:[{
          restaurant_id:"r",status:"submitted",order_items:[{
            id:"line",availability_items:{items:item},quantity_requested:3,quantity_fulfilled:3,unit_type:"lg",
          }],
        }]}}),
      };
      default: throw new Error(table);
    }
  });
});
afterEach(()=>{vi.unstubAllEnvs();});

it("records a single successful manual send and skips the backup when already notified",async()=>{
  expect(await (await send()).json()).toMatchObject({ok:true,sent:1,bumped:1});
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({delivery_date:date,sent_by:"manager",
    recipients_count:1,succeeded_count:1,failed_count:0}));
  gt.mockResolvedValue({count:1});
  expect(await (await scheduled()).json()).toMatchObject({action:"skipped",reason:"already notified"});
  expect(gt).toHaveBeenCalledWith("succeeded_count",0);
  expect(mail).toHaveBeenCalledTimes(1);
});

it("reports failed delivery and allows a scheduled retry after zero successes",async()=>{
  mail.mockResolvedValueOnce({error:"offline"});
  expect((await send()).status).toBe(502);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({succeeded_count:0,failed_count:1}));
  expect(await (await scheduled()).json()).toMatchObject({action:"sent",succeeded:1});
  expect(mail.mock.calls[1][1].headers["Idempotency-Key"]).toMatch(/^receiving-/);
});

it("fails closed when notice history, the recipient list or the order read fails",async()=>{
  gt.mockResolvedValue({error:"offline"});
  expect((await scheduled()).status).toBe(503);
  settings={data:null,error:"offline"};
  expect((await send()).status).toBe(503);
  settings={data:{value:","}};
  expect((await send()).status).toBe(422);
  badOrders=true;
  expect((await send()).status).toBe(503);
  expect(mail).not.toHaveBeenCalled();
});

it("warns about missing audit data without claiming the accepted email failed",async()=>{
  insert.mockResolvedValue({error:"unavailable"});
  expect(await sendReceiverNotice(date,[],"manager")).toMatchObject({ok:true,succeeded:1,warning:expect.any(String)});
});
