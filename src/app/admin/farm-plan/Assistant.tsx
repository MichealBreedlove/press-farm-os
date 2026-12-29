import {useState} from "react";
import {examples,topics,parseIntent,understand,type Query} from "@/lib/farm-plan/questions";
import {answer,type Dashboard} from "@/lib/farm-plan/answers";
import type {Outlook} from "@/lib/farm-plan/outlook";
import type {expansion,workload} from "@/lib/farm-plan/capacity";
import {card,button,control} from "./style";

export default function Assistant({data,plan,practice,crew,scale,unit,assumption}:{
  data:Dashboard;plan:Outlook|null;practice:boolean;crew:ReturnType<typeof workload>;
  scale:ReturnType<typeof expansion>;unit:string;assumption:string;
}){
  const [q,setQ]=useState("");
  const [intent,setIntent]=useState<Query|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [limit,setLimit]=useState(12);
  function local(text:string){
    setQ(text);setLimit(12);
    const suggestion=understand(text);
    if(suggestion&&plan){
      const names=[...plan.gaps,...plan.rotations,...(plan.picks??[]),...plan.rates].map(p=>p.name.split(" · ")[0]);
      for (const line of [...data.low??[],...data.recommendations??[],...plan.below]) names.push(line.split(" · ")[0]);
      suggestion.crop=names.sort((a,b)=>b.length-a.length).find(name=>text.toLowerCase().includes(name.toLowerCase()))??"";
    }
    setIntent(suggestion);setError(suggestion?"":"Try one of the example questions below.");
  }
  async function ask(){
    if(!data.ai || practice || busy || !q.trim()) return;
    setBusy(true);setError("");setIntent(null);setLimit(12);
    try{
      const r=await fetch("/api/ai/farm-question",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({question:q}),signal:AbortSignal.timeout(25000)});
      if(!r.ok || r.redirected) throw new Error();
      const next=parseIntent((await r.json()).intent,q);
      if(!next) throw new Error();
      setIntent(next);
    } catch {setError("AI is unavailable for this question. Use the local guide or choose an example.");}
    finally {setBusy(false);}
  }
  const lines=intent?answer(intent,data,plan,crew,scale,unit,assumption):[];
  return <section className={card}>
    <h2 className="font-display text-xl">Ask the farm</h2>
    <p>Answers use the current farm records and your trial settings. Nothing is saved or scheduled.</p>
    <form className="space-y-3" onSubmit={e=>{e.preventDefault();local(q);}}>
      <label className="block">Your question
        <input value={q} maxLength={280} placeholder="What should I sow this week?" disabled={busy} className={control}
          onChange={e=>{setQ(e.target.value);setIntent(null);setError("");}}/></label>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy||!q.trim()} className={button}>Check farm records</button>
        {!practice&&data.ai&&<button disabled={busy||!q.trim()} type="button" className="min-h-11 rounded-xl border border-farm-green px-4 font-semibold text-farm-green-dark"
          onClick={()=>void ask()}>{busy?"Interpreting…":"Interpret with Claude"}</button>}
      </div>
      <p className="text-xs text-stone-600">{practice||!data.ai?"Local guide only. No AI requests.":
        "Optional AI sends only your question to Claude to identify the topic and crop. Keep personal details out. Figures come from this page."}</p>
    </form>
    {error&&<p role="alert">{error}</p>}
    {intent&&<div role="status" className="space-y-2 rounded-xl bg-farm-green-light p-4">
      <h3 className="font-semibold capitalize">{intent.topic} · {intent.crop||"All crops"} · {data.today}</h3>
      {lines.slice(0,limit).map((line,i)=><p key={i}>{line}</p>)}
      {lines.length>limit&&<button className={button} onClick={()=>setLimit(limit+20)}>More results</button>}
    </div>}
    <div className="divide-y divide-stone-100">{topics.map(k=><button disabled={busy} type="button" key={k} onClick={()=>local(examples[k])}
      className="block min-h-11 w-full py-3 text-left font-medium text-farm-green-dark">{examples[k]}</button>)}</div>
  </section>;
}
