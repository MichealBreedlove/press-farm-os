import Morning from "@/app/admin/dashboard/Morning";
import {morning} from "@/lib/briefing/morning";
import {sampleFieldGuide} from "@/lib/operations/field-guide";

const field=sampleFieldGuide();
field.setting={value:JSON.stringify({quadrants:{1:{rows:3,rowFeet:20},3:{rows:4,rowFeet:25}}})};
const {today}=field;
const due={type:"sow",assignee_ids:[],priority:2,due_date:today};
const plan=morning({today,days:[{date:today,pending:["PRESS","Understudy"],receiving:[]}],
  lines:[{key:"replies",text:"2 chef replies to read",href:"/admin/inbox",tone:"normal"}],
  due:[due,{...due,type:"maintenance",due_date:"2027-01-14"}],upcoming:[],unchecked:3,incomplete:false},
  {field,weather:["Yountville","St. Helena"].map(town=>({town,days:[{day:today,low:45,high:60,rain:0.35,gust:7}]})),
    risks:{skipped:0,alerts:[{id:"risk/basil",day:today,area:"Harvest",title:"Basil · PRESS",check:true,label:"Possible shortage",
      action:"Review demand",href:"/admin/planning",detail:"Estimated gap of 6 BU. Check stock before cutting."}]}});

export default function MorningSample(){return <Morning plan={plan} practice/>;}
