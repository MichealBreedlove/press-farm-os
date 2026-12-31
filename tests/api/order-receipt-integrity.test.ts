import { it, expect, vi } from "vitest";
import { POST } from "@/app/api/orders/route";
import { submissionRequest } from "@/lib/order/submission-request";

const db = vi.hoisted(() => ({from:vi.fn(),rpc:vi.fn(),mail:vi.fn()}));
vi.mock("@/lib/supabase/server", () => ({createClient: () => db}));
vi.mock("@/lib/api-auth", () => ({requireUser: async () => ({ok:true,user:{id:"chef"}}),requireAdmin:vi.fn()}));
vi.mock("@/lib/email", () => ({sendOrderSubmittedEmail:db.mail,sendOrderConfirmationEmail:db.mail}));

it("accepts only the original cart on a lost-response retry, even after fulfillment", async () => {
  const date = "2026-12-21";
  const line = {availability_item_id:"mint", quantity:2,unit_type:"ea",color_key:"red",notes:"small"};
  const rows: Record<string,unknown> = {
    restaurant_users:{id:"member"},
    orders:{id:"order-1",status:"fulfilled",last_submission_token:"key",last_edited_by:"chef"},
    order_submission_receipts:{order_id:"order-1",request_payload:submissionRequest({restaurant:"press",date,lines:[line]})},
  };
  db.from.mockImplementation((table:string) => {
    const read = async () => ({data:rows[table],error:null});
    return {
      select() { return this; }, eq() { return this; }, is() { return this; },
      single:read, maybeSingle:read,
    };
  });
  const retry = (change:Partial<typeof line>)=> POST(new Request("https://example.invalid/api/orders",{
    method:"POST",body:JSON.stringify({
      restaurant_id:"press",delivery_date:date,idempotency_key:"key",items:[{...line,...change}],
    }),
  }));
  const original = await retry({});
  expect(original.status).toBe(200);
  expect(await original.json()).toMatchObject({data:{orderId:"order-1"}});
  for (const changed of [{quantity:3},{color_key:"yellow"},{notes:"large"},{unit_type:"lbs"}]) {
    const result=await retry(changed);
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({savedOrderId:"order-1"});
  }
  expect(db.rpc).not.toHaveBeenCalled();
  expect(db.mail).not.toHaveBeenCalled();
});
