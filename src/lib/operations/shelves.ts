import { addDaysISO } from "@/lib/utils";
import { greenhouseDay, rackSpaces, type GreenhouseBatch, type GreenhouseRack, type TraySpaces } from "@/lib/planting-calendar/greenhouse";

type Stage="Lit"|"Sprouting"|"Holding"|"Equipment";
type Shelf = {rack:number; tier:number; stage:Stage; capacity:number; free:number; items:{label:string; count:number}[]};

export function shelfPlan(racks:GreenhouseRack[], batches:GreenhouseBatch[], micros:TraySpaces|null, date:string) {
  const day=greenhouseDay(batches,date);
  const room=rackSpaces(racks);
  const shelves:Shelf[]=[];
  racks.forEach((r,i)=>{
    for(let j=1;j<=r.shelves;j++){
      const stage:Stage=r.use==="holding"?"Holding":r.use==="spare"?"Equipment":j<=r.dark?"Sprouting":"Lit";
      shelves.push({rack:i+1,tier:j,stage,capacity:r.trays,free:r.trays,items:[]});
    }
  });
  const lit=shelves.filter(s=>s.stage==="Lit");
  const dark=shelves.filter(s=>s.stage==="Sprouting");
  const holding=shelves.filter(s=>s.stage==="Holding");
  const place=(targets:Shelf[],label:string,n:number)=>{
    for(const s of targets) {
      if (!n) break;
      if (!s.free) continue;
      const count=Math.min(s.free,n);
      s.items.push({label,count});
      s.free-=count;
      n-=count;
    }
    return n;
  };
  const pending:{label:string;count:number;stage:Stage}[]=[];
  const allocate=(stage:Stage,label:string,count:number)=>{
    const targets=stage==="Lit"?lit:stage==="Holding"?holding:dark;
    let left=place(targets,label,count);
    if (stage==="Sprouting" && left) left=place(lit,label+" (sprouting)",left);
    if (left) pending.push({label,count:left,stage});
  };
  // Growing trays need lights. Reserve their spaces before allowing overflow.
  allocate("Lit","Microgreens",micros?.lit??0);
  for (const group of day.loads) if (group.lit) allocate("Lit",group.label,group.qty);
  allocate("Sprouting","Microgreens",micros?.dark??0);
  for (const group of day.loads) if (!group.lit) allocate("Sprouting",group.label,group.qty);
  allocate("Holding","Microgreens ready to harvest",micros?.holding??0);
  const remaining=(a:Shelf[])=>a.reduce((n,s)=>n+s.free,0);
  return {shelves, room, pending, unknown:day.unknown, potsOutside:day.outside,
    free:{lit:remaining(lit),dark:remaining(dark),holding:remaining(holding)},
    needs:{lit:day.lit+(micros?.lit??0),dark:day.dark+(micros?.dark??0),holding:micros?.holding??null}};
}

/** Today's microgreens remain reserved in the projection, even if calendar
 * filters hide a crop. Future micros need their own reservations checked. */
export function shelfOutlook(racks:GreenhouseRack[],batches:GreenhouseBatch[],micros:TraySpaces|null,today:string) {
  const room=rackSpaces(racks);
  return Array.from({length:42},(_,offset)=>{
    const date=addDaysISO(today,offset);
    const day=greenhouseDay(batches,date);
    const lit=day.lit+(micros?.lit??0);
    const dark=day.dark+(micros?.dark??0);
    const over=Math.max(0,lit+Math.max(0,dark-room.dark)-room.lit);
    return {date,over,unknown:day.unknown.length};
  });
}
