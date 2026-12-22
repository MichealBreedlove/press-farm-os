import { costMonths, cropCosts, type CostData } from "../src/lib/operations/costs";

export function demoCosts(today: string): CostData {
  const [current, prior] = costMonths(today);
  return cropCosts(today, [{id:"basil",name:"Basil"}], [
    {id:"a",item_id:"basil",line_total:120,deliveries:{status:"logged",delivery_date:current + "-01"}},
    {id:"b",item_id:"basil",line_total:80,deliveries:{status:"finalized",delivery_date:prior + "-01"}},
  ], []);
}
