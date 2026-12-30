import { csvCell } from "@/lib/planting-calendar/view";
import { expansion,type Scenario } from "./capacity";

export type Dimensions = {width:number;headland:number;lane:number;group:number};
export const trialDimensions:Dimensions={width:330,headland:12,lane:8,group:20};
export type Block = {id:string; x:number; y:number; rows:number; width:number; length:number};
export type MappedPlan = {
  width:number; depth:number; blocks:Block[]; rows:number; feet:number; hours:number;
  pitch:number; rowLimit:number; across:number; deep:number; usable:number;
};
const whole=(n:number)=>Math.floor(n+1e-9);

/** The percentage is a ceiling across the gross parcel. Physical limits
 * (turning room at each end and lanes in both directions) are independent.
 * Do not subtract a second general percentage from the usable rectangle. */
export function blockPlan(s:Scenario,d:Dimensions):{error:string;plan:null}|{error:null;plan:MappedPlan} {
  const estimate=expansion({...s,rate:null});
  const {width,headland,lane,group}=d;
  if (!estimate || ![width,headland,lane,group].every(Number.isFinite) || width<1 || width>10000 ||
    headland<0 || lane<0 || headland>10000 || lane>10000 || !Number.isInteger(group) || group<1 || group>60)
    return {error:"Use a width of 1–10,000 feet, clearances of 0–10,000 feet and 1–60 whole rows per block.",plan:null};
  const depth=s.acres*43560/width;
  const span=s.pitch*group+lane;
  const full=whole((width+lane)/span);
  // A partial last block also needs a full access lane before it.
  const tail=whole(Math.max(0,width-full*span)/s.pitch);
  const across=full*group+tail;
  const deep=whole((depth-2*headland+lane)/(s.length+lane));
  const rowLimit=estimate.after.rows;
  const rows=Math.min(rowLimit,across*deep);
  if (rows<1) return {error:"No complete row fits. Check the area, width, row length and clearances.",plan:null};
  const blocks:Block[]=[];
  let left=rows;
  for(let band=0;band<deep && left>0;band++) {
    for(let column=0;column<full+(tail>0?1:0) && left>0;column++) {
      if (blocks.length===400) return {error:"More than 400 blocks. Increase rows per block or model a smaller parcel.",plan:null};
      const n=Math.min(left,column<full?group:tail);
      blocks.push({id:"B"+(blocks.length+1),x:column*span,y:headland+band*(s.length+lane),
        rows:n,width:n*s.pitch,length:s.length});
      left-=n;
    }
  }
  const feet=rows*s.length;
  return {error:null,plan:{width,depth,blocks,rows,feet,hours:feet/100*s.hoursPer100,pitch:s.pitch,
    rowLimit,across,deep,usable:feet*s.pitch/(width*depth)*100}};
}

export function blocksCsv(plan:MappedPlan,notes:Record<string,string>) {
  const header=["Trial block","Rows","Length per row (ft)","Bed + path (ft)","Total row ft",
    "Left edge (ft)","Top edge (ft)","Block width (ft)","Trial crop or note"];
  const rows=plan.blocks.map(b=>[b.id,b.rows,b.length,plan.pitch,b.length*b.rows,b.x,b.y,b.width,
    (notes[b.id]??"").trim()]);
  return [header,...rows].map(row=>row.map(cell=>csvCell(typeof cell==="number" ?
    Number(cell.toFixed(4)) : cell)).join(",")).join("\r\n");
}
