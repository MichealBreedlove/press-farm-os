"use client";

import Link from "next/link";
import { useState } from "react";
import { atSite, crewSummary, reviewKey, type CrewData, type CrewSuggestion, type CrewWork } from "@/lib/operations/crew";
import { formatLocation } from "@/lib/tasks/location";
import { addDaysISO, formatDateShort } from "@/lib/utils";

type Props = {
  data: CrewData;
  site: string;
  preview: boolean;
  onChange: (data: CrewData) => void;
};

const place = (task: CrewWork | CrewSuggestion) => formatLocation(task) || "Location not set";

export default function CrewPanel({ data: crew, site, preview, onChange }: Props) {
  const [reviewing, setReviewing] = useState("");
  const [personId, setPersonId] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const { today, people } = crew;
  const summary = crewSummary(crew,site);
  const work = atSite(crew.work,site);
  const suggestions = atSite(crew.suggestions,site);
  const names = new Map(people.map(p => [p.id,p.name]));
  const active = work.filter(t => !t.done);
  const done = work.filter(t => t.done);
  const who = (t: CrewWork) => t.done
    ? (t.completedBy ? names.get(t.completedBy) ?? "Former crew member" : "Finisher not recorded")
    : t.assignees.length ? t.assignees.map(id => names.get(id) ?? "Check assignment").join(", ")
      : t.ownerOnly ? "Owner only" : "Anyone";

  async function assign(task: CrewSuggestion) {
    const person = people.find(p => p.id === personId);
    if (!person || saving) return;
    setSaving(true);
    setFailure("");
    setNotice("");
    try {
      let id = "practice:" + task.generator_key;
      if (!preview) {
        const result = await fetch("/api/admin/operations/crew", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({review:reviewKey(task), personId:person.id}),
        });
        const response = await result.json();
        if (!result.ok || !response.id) {
          setFailure(response.error || "Assignment failed. Check Tasks before trying again.");
          return;
        }
        id = response.id;
      }
      const added: CrewWork = { id, title:task.title, due:task.due_date,
        location_place:task.location_place, location_quadrant:task.location_quadrant, location_rows:task.location_rows,
        assignees:[person.id], ownerOnly:false, done:false, completedBy:null };
      const next = { ...crew, suggestions:crew.suggestions.filter(s => s.generator_key !== task.generator_key),
        work:[...crew.work,added].sort((a,b) => a.due.localeCompare(b.due)) };
      onChange(next);
      setReviewing("");
      setNotice((preview ? "Practice only. " : "Task added. ") + person.name + " · " + task.title + " · " + formatDateShort(task.due_date));
    } catch {
      setFailure("Could not verify the save. Check Tasks before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="space-y-4 text-sm text-stone-900 [overflow-wrap:anywhere]" aria-label="Crew assignments">
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Crew workload</h2>
        <Link href="/admin/tasks" className="inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline">Open Tasks</Link>
      </div>
      <p>{summary.overdue} overdue · {summary.due} due today · {summary.completed} finished today</p>
      <ul className="divide-y divide-stone-200">
        {people.map(p => {
          const mine = active.filter(t => t.assignees.includes(p.id));
          return <li key={p.id} className="flex flex-wrap justify-between gap-x-3 py-2">
            <strong>{p.name}</strong>
            <span>{mine.filter(t => t.due <= today).length} due or late · {mine.filter(t => t.due > today).length} upcoming · {done.filter(t => t.completedBy === p.id).length} finished</span>
          </li>;
        })}
      </ul>
      {!people.length && <p>No active crew members available for assignments.</p>}
      <p className="text-stone-600">Shared work counts for each person, once in totals. Completed work is credited to the person who checked it off.</p>
      {[
        {label:"Due now and overdue", rows:active.filter(t => t.due <= today)},
        {label:"Next seven days", rows:active.filter(t => t.due > today)},
        {label:"Finished today", rows:done},
      ].map(group => <details key={group.label} className="border-t border-stone-100">
        <summary className="min-h-11 cursor-pointer pt-3 font-semibold">{group.label} · {group.rows.length}</summary>
        {!group.rows.length && <p>No tasks in this group.</p>}
        {group.rows.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-x-2 border-t border-stone-100 py-2">
          <div><strong>{t.title}</strong>
            <p>{!t.done && <span className={t.due < today ? "font-semibold text-red-800" : ""}>{t.due < today ? "Overdue · " : ""}{t.window ?? formatDateShort(t.due)} · </span>}{place(t)}</p>
            <p>{who(t)}{t.ownerOnly && " · Owner only"}</p>
          </div>
          {!preview && !t.done && <Link href={"/admin/tasks/" + t.id + "/edit"} className="inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline">
            {t.ownerOnly ? "Review task" : "Edit assignment"}<span className="sr-only"> for {t.title}</span></Link>}
        </div>)}
      </details>)}
    </div>
    <section aria-label="Suggested work" className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
      <h2 className="text-xl font-semibold">Suggested work</h2>
      <p className="mt-2 text-stone-600">Today through {formatDateShort(addDaysISO(today,7))}. Check the planting and choose who should do the work. Tray jobs stay on the owner’s list.</p>
      {preview && <p className="my-2 rounded-xl bg-amber-50 p-3 text-amber-950">Practice assignments stay in this preview. Nobody is notified.</p>}
      {notice && <p role="status" className="my-3 rounded-lg bg-farm-green-light p-3 text-farm-green-dark">{notice}</p>}
      {failure && <p role="alert" className="my-3 rounded-lg bg-red-50 p-3 text-red-900">{failure}</p>}
      {!suggestions.length && <p className="mt-4">No additional planting jobs to review here.</p>}
      {suggestions.map(s => <article key={s.generator_key} className="mt-3 border-t border-stone-200 pt-3">
        <h3 className="text-base font-semibold">{s.title}</h3>
        <p className="mt-1">{s.due_date === today ? "Today" : formatDateShort(s.due_date)} · {place(s)}</p>
        {s.description && <p className="mt-1 text-stone-600">{s.description}</p>}
        {reviewing === reviewKey(s) ? <div className="mt-3 rounded-xl bg-stone-50 p-3">
          <label className="block font-semibold">Assign to
            <select className="mt-1 block min-h-11 w-full rounded-lg border border-stone-300 bg-white px-2 text-base font-normal"
              value={personId} disabled={saving} onChange={e => setPersonId(e.target.value)}>
              <option value="">Choose a crew member</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <p className="mt-2">Adds one task for {formatDateShort(s.due_date)}. {s.type === "sow" || s.type === "transplant"
            ? "Completing it updates the planting calendar." : "No order quantities will change."}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={saving || !personId} onClick={() => assign(s)} className="btn-primary min-h-11 disabled:opacity-50">
              {saving ? "Adding…" : preview ? "Try assignment" : "Approve and assign"}</button>
            <button type="button" disabled={saving} className="min-h-11 px-3 font-semibold" onClick={() => setReviewing("")}>Cancel</button>
          </div>
        </div> : <button type="button" className="min-h-11 font-semibold text-farm-green-dark underline" disabled={saving || !people.length}
          onClick={() => {setReviewing(reviewKey(s)); setPersonId(""); setFailure(""); setNotice("");}}>
          Review assignment<span className="sr-only"> for {s.title}</span></button>}
      </article>)}
    </section>
  </section>;
}
