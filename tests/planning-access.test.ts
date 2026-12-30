import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import FieldGuidePage from "@/app/admin/field-guide/page";
import FarmPlanPage from "@/app/admin/farm-plan/page";
import SuppliesPage from "@/app/admin/supplies/page";
import ReconciliationPage from "@/app/admin/reconciliation/page";
import PlanningPage from "@/app/admin/planning/page";
import { loadPlanning } from "@/lib/planning/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { basil, today } from "./qa/planning-fixture";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireAdmin: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (destination:string) => { throw Error(destination); } }));

const admin = vi.mocked(createAdminClient);
const auth = vi.mocked(requireAdmin);
beforeEach(() => { vi.resetAllMocks(); });

function database(failure?: string) {
  const ranges: [string, number, number][] = [];
  const from = vi.fn((table: string) => {
    const q = {
      select: () => q, in: () => q, eq: () => q, not: () => q, is: () => q, or: () => q,
      gte: () => q, lte: () => q, lt: () => q,
      single: () => ({ data: failure === "farms" ? null : { id: "farm" } }),
      maybeSingle: () => ({ data: null }),
      order: (column:string) => {
        expect(column).toBe("id");
        return q;
      },
      range: async (lo:number, hi:number) => {
        ranges.push([table,lo,hi]);
        if (table === failure) return { error: { message:"private database detail" }, data:[] };
        if (table === "restaurants") return { data: [{id:"r",slug:"press",name:"Press"}] };
        if (table === "items") return { data: [basil] };
        if (table === "order_items") return {
          data: Array.from({length:lo === 0 ? 1000 : 1}, (_,i) => ({
            id:String(lo+i),quantity_requested:1,unit_type:"sm",availability_items:{item_id:"basil"},
            orders:{status:"submitted",delivery_date:today,restaurant_id:"r",event_date:null},
          })),
        };
        return { data: [] };
      },
    };
    return q;
  });
  admin.mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>);
  return { ranges, from };
}

describe("manager-only planning", () => {
  it.each([[401,"/login"],[403,"/order"]] as const)("blocks a %i before service access", async (status,path) => {
    auth.mockResolvedValue({ok:false,response:{status}} as Awaited<ReturnType<typeof requireAdmin>>);
    await expect(PlanningPage({})).rejects.toThrow(path);
    await expect(SuppliesPage({})).rejects.toThrow(path);
    await expect(SuppliesPage({searchParams:Promise.resolve({view:"sowings"})})).rejects.toThrow(path);
    for (const page of [FieldGuidePage,FarmPlanPage,ReconciliationPage]) {
      await expect(page()).rejects.toThrow(path);
    }
    expect(admin).not.toHaveBeenCalled();
  });
  it("fails closed if the installation cannot identify a single farm", async () => {
    const {from} = database("farms");
    await expect(loadPlanning(today)).rejects.toThrow(/single farm/);
    expect(from).toHaveBeenCalledTimes(1);
  });
  it("uses all pages and never drops bookings when the financial report fails", async () => {
    const {ranges} = database("farm_expenses");
    const data = await loadPlanning(today);
    expect(ranges).toContainEqual(["order_items",1000,1999]);
    expect(data.forecast).toMatchObject([{booked:1001}]);
    expect(data.value).toBeNull();
  });
  it("keeps succession and demand available without reading any financial report", async () => {
    const {from} = database();
    const data = await loadPlanning(today,"outlook");
    expect(data.forecast).toMatchObject([{booked:1001}]);
    expect(data.succession).toBeDefined();
    expect(data.value).toBeNull();
    expect(from).not.toHaveBeenCalledWith("farm_expenses");
    expect(data.openBookings).toHaveLength(1001);
    expect(from).toHaveBeenCalledWith("deliveries");
  });
  it("never substitutes a zero forecast or reveals a database error for a failed read", async () => {
    auth.mockResolvedValue({ok:true,user:{}} as Awaited<ReturnType<typeof requireAdmin>>);
    database("order_items");
    const html = renderToStaticMarkup(await PlanningPage({}));
    expect(html).toContain("Some records could not load");
    expect(html).not.toContain("private database detail");
  });
});
