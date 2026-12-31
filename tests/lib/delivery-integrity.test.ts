import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { GET as download } from "@/app/api/deliveries/export/route";
import { POST as upload } from "@/app/api/import/deliveries-csv/route";
import { parseDeliveryRows } from "@/lib/delivery-csv";
import { validDeliveryAmount } from "@/lib/delivery-amount";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from, rpc }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/api-auth", () => ({ requireAdmin: () => ({ ok: true }) }));

const kitchens = [{ id: "p", name: "PRESS" }, { id: "u", name: "Understudy" }];
const crops = [{ id: "k", name: "Kale" }];
const base = { Date: "2026-12-21", Restaurant: "PRESS", Item: "Kale", Quantity: "2", Unit: "bu", Price: "0" };
const parse = (rows: Record<string,unknown>[]) => parseDeliveryRows(rows, kitchens, crops, false);

describe("delivery import", () => {
  it.each(["Prezz", "", "Under"])("rejects kitchen %s regardless of lookup order", name => {
    for (const list of [kitchens, [...kitchens].reverse()]) {
      expect(() => parseDeliveryRows([{...base,Restaurant:name}],list,crops,false)).toThrow(/restaurant/);
    }
  });
  it("rejects unknown, ambiguous and mixed rows and invalid amounts before any save", () => {
    expect(() => parse([base,{ ...base, Item:"Unknown" }])).toThrow(/Crop/);
    expect(() => parseDeliveryRows([base],kitchens,[...crops,{ id:"k2", name:"Kale" }],false)).toThrow(/Crop/);
    for (const bad of [{ Price:"" }, { Quantity:"1oops" }, { Date:"2026-02-30" }, { Unit:"piles" },
        { Quantity:"0" }, { "Line Total":"10" }]) expect(() => parse([base,{...base,...bad}])).toThrow();
    expect(parse([base])[0].lines[0]).toMatchObject({ unit_price: 0, item_id:"k" });
    expect(validDeliveryAmount("",true)).toBe(false);
    expect(validDeliveryAmount(0,true)).toBe(true);
    expect(validDeliveryAmount(0,false)).toBe(false);
  });
  it("requires a matching preview before committing any rows", async () => {
    from.mockImplementation(table => ({ select: () => ({ order: () => ({
      range: () => ({ data: table === "restaurants" ? kitchens : crops, error:null }),
    }) }) }));
    rpc.mockImplementation((_name, args) => ({
      data: { actions:["Create"], deliveries: args.p_preview ? [] : [{ id:"log" }], lines:1 },
    }));
    const send = (preview: boolean, kitchen: string, token = "", qty = 2) => {
      const body = new FormData();
      body.set("file",new Blob([`Date,Restaurant,Item,Quantity,Unit,Price\r\n2026-12-21,${kitchen},Kale,${qty},bu,0`]), "deliveries.csv");
      body.set("token", token);
      return upload(new Request("https://example.invalid/?preview=" + preview, { method:"POST",body }));
    };
    expect((await send(true, "Prezz")).status).toBe(422);
    expect(rpc).not.toHaveBeenCalled();
    const response = await send(true, "PRESS");
    const preview = await response.json();
    expect(preview.sample).toEqual([{ key: "2026-12-21::PRESS", count:1, action:"Create", status:"logged" }]);
    expect((await send(false,"PRESS")).status).toBe(409);
    expect((await send(false,"PRESS",preview.token,3)).status).toBe(409);
    expect(rpc.mock.calls.every(([,args]) => args.p_preview)).toBe(true);
    const saved = await send(false,"PRESS",preview.token);
    expect(await saved.json()).toMatchObject({ importedDeliveries:1, importedLines:1 });
    expect(rpc.mock.calls.filter(([,args]) => !args.p_preview)).toHaveLength(1);
  });
});

it("exports 1,001 rows with a bonus at the page boundary and fails closed on incomplete reads", async () => {
  const delivery = { id:"d",restaurant_id:"p",restaurants:kitchens[0],delivery_date:base.Date,
    updated_at:"2026-12-20T15:00:00.000123Z",status:"logged",total_value:2000,notes:"Carry gently, please" };
  const rows = Array.from({ length:1001 },(_,i) => ({
    id:"line-"+i, item_id:"k", items:crops[0], quantity:1, unit:"bu", size_label:i===1000 ? "Large" : "Small",
    unit_price:i===1000 ? 0 : 2, line_total:i===1000 ? 0 : 2, is_bonus:i===1000, bonus_note:i===1000 ? "Gift" : null, delivery,
  }));
  let fail = false;
  from.mockImplementation(() => {
    const q = { select: () => q, order: () => q, range: (first:number,last:number) => fail && first > 0
      ? {data:null,error:{message:"read failed"},count:null}
      : {data:rows.slice(first,last+1),error:null,count:rows.length} };
    return q;
  });
  const request = () => download(new Request("https://example.invalid/"));
  const result = await request();
  expect(result.status).toBe(200);
  const book = XLSX.read(await result.arrayBuffer(), { type:"array", raw:true });
  const data = XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[book.SheetNames[0]],{ defval:"", raw:true });
  const [group] = parse(data);
  expect(group.lines).toHaveLength(1001);
  expect(group).toMatchObject({ id:"d", updated_at:delivery.updated_at, notes:delivery.notes });
  expect(group.lines[1000]).toMatchObject({ id:"line-1000", is_bonus:true, size_label:"Large", bonus_note:"Gift", unit_price:0 });
  expect(() => parse(data.slice(0,1000))).toThrow(/Incomplete delivery/);
  expect(() => parse([data[0], ...data])).toThrow(/Duplicate line ID/);
  fail = true;
  expect((await request()).status).toBe(503);
});
