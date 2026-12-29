export const topics=["harvest","sowing","shortages","yield","restock","staff","expansion"] as const;
export type Topic=typeof topics[number];
export const examples:Record<Topic,string>={
  harvest:"What needs harvesting tomorrow?",sowing:"What should I sow this week?",
  shortages:"Which crops may run short?",yield:"Which crops are below their expected yield?",
  restock:"What seeds and supplies are low?",staff:"How many workers do I need in the next four weeks?",
  expansion:"What could I produce on five acres?",
};
export type Query={topic:Topic; horizon:"today"|"tomorrow"|"week"|"all"; crop:string};
export function parseIntent(value:unknown,question:string):Query|null {
  if(!value || typeof value!=="object") return null;
  const {topic,horizon,crop}=value as Partial<Query>;
  if (!topic || !topics.includes(topic) || !horizon || !["today","tomorrow","week","all"].includes(horizon) ||
    typeof crop!=="string" || crop.length>64 || !question.toLowerCase().includes(crop.toLowerCase())) return null;
  return {topic,horizon,crop:crop.trim()};
}

export function understand(question:string):Query|null {
  const q=question.trim().toLowerCase();
  const topic:Topic|null=/acre|expand|expansion/.test(q) ? "expansion" :
    /staff|employ|people|labor|crew|worker|hours|help(er)?s? needed/.test(q) ? "staff" :
    /order more|reorder|restock|suppl(y|ies)|purchase|\bbuy\b|\bseeds?\b.*low|how (many|much) seeds?\b/.test(q) ? "restock" :
    /underperform|yield|productiv/.test(q) ? "yield" :
    /sow|\bplant(ing|s)?\b|succession/.test(q) ? "sowing" :
    /short|not enough|deficit|gap/.test(q) ? "shortages" :
    /pick|harvest|cut|deliver/.test(q) ? "harvest" : null;
  if (!topic) return null;
  return {topic,horizon:/tomorrow/.test(q)?"tomorrow":/today/.test(q)?"today":/this week/.test(q)?"week":"all",crop:""};
}
