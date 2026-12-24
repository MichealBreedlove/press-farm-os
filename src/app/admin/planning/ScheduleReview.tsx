import { useState } from "react";
import Link from "next/link";
import type { Balance, PlanningData } from "@/lib/planning/plan";
import type { ScheduleReview, SowInput } from "@/lib/planning/scheduling";
import { control, day, qty } from "./format";

type Props = {
  row: Balance; trays: boolean; example?: PlanningData;
  draft: Omit<SowInput, "method" | "size" | "indoorWeeks" | "variety">;
};
const primary = "min-h-11 rounded-xl bg-farm-green-dark px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary = "min-h-11 font-semibold underline disabled:opacity-50";
const date = (d: string) => day(d) + ", " + d.slice(0, 4);
const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");

export default function ReviewSowing({ row, trays, example, draft }: Props) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState(trays ? "trays" : row.item.sow_method ?? "");
  const [indoor, setIndoor] = useState(String(row.item.indoor_start_weeks ?? ""));
  const baby = row.demand.filter(d => /\bsize baby\b/i.test(d.variant)).length;
  const [size, setSize] = useState(trays ? "full" : baby ? baby === row.demand.length ? "baby" : "" : "full");
  const [variety, setVariety] = useState("");
  const [review, setReview] = useState<ScheduleReview | null>(null);
  const [person, setPerson] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  function reset(show: boolean) {
    setReview(null); setError(""); setConfirmed(false); setPerson(""); setOpen(show);
  }
  async function submit() {
    if (busy) return;
    const plan = { ...draft, method, size, variety, indoorWeeks: method === "transplant" ? Number(indoor) : 0 };
    const action = !review ? "review" : review.preview ? "simulate" : "approve";
    setBusy(true);
    setError("");
    try {
      if (example) {
        const { rehearseSowing } = await import("@/lib/planning/scheduling");
        const sample = rehearseSowing(plan, row, example);
        if (!review) setReview(sample);
        else if (confirmed && sample.people.some(p => p.id === person)) {
          const name = sample.people.find(p => p.id === person)?.name;
          setDone("Simulation complete. " + (trays ? "" : count(sample.plantings, "planting") + " and ") +
            count(sample.jobs.length, "task") + " for " + name + ". No records changed.");
        }
        return;
      }
      const res = await fetch("/api/planning/sowing", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, plan, person, confirmed, revision: review?.revision }),
      });
      const result = await res.json();
      if (!res.ok) {
        reset(true);
        setError(result.error || "Could not verify this schedule. Check the calendar and tasks before retrying.");
      } else if (!review && result.revision && typeof result.preview === "boolean") {
        setReview(result);
      } else if (review && review.preview === result.simulated && result.tasks === review.jobs.length &&
        result.plantings === review.plantings) {
        const total = (trays ? "" : count(result.plantings, "planting") + " and ") + count(result.tasks, "task");
        const name = review.people.find(p => p.id === person)?.name;
        setDone(result.simulated ? "Simulation complete. " + total + " for " + name + ". No records changed." :
          "Saved " + total + " for " + name + ". Refresh the plan to see updated space.");
      } else throw new Error("Unexpected response");
    } catch (e) {
      reset(true);
      if (example && e instanceof Error) { setError(e.message); return; }
      setError("Could not verify the result. Check the calendar and tasks before retrying.");
    } finally {
      setBusy(false);
    }
  }

  if (done && review) {
    const assigned = review.people.find(p => p.id === person)?.name;
    return <section aria-label="Approved work" className="space-y-3 rounded-xl border border-farm-green/30 bg-white p-3">
      <p role="status" className="rounded-lg bg-farm-green-light p-3 font-bold text-farm-green-dark">{done}</p>
      {!trays && <>
        <h4 className="font-bold">{review.preview ? "Sample calendar" : "Added to the calendar"} · {review.crop}</h4>
        <ul className="divide-y divide-stone-200">
          {review.runs.map(run => <li key={run.sow} className="py-2">
            <strong>{run.rows}</strong>
            <p>Sow {date(run.sow)} · First harvest {date(run.harvest)}</p>
          </li>)}
        </ul>
      </>}
      <h4 className="font-bold">{review.preview ? "Sample tasks" : "Assigned tasks"} · {assigned}</h4>
      <ol className="max-h-80 divide-y divide-stone-200 overflow-auto">
        {review.jobs.map((job, i) => <li key={i} className="py-2">
          <b>{date(job.date)} · {job.title}</b><p>{job.location}</p>
        </li>)}
      </ol>
      {review.preview
        ? <button type="button" className={secondary} onClick={() => { setDone(""); reset(true); }}>Practice again</button>
        : <div className="flex flex-wrap gap-x-5">
          {!trays && <Link href="/admin/crop-plan" prefetch={false} className="inline-flex min-h-11 items-center font-semibold underline">Open calendar</Link>}
          <Link href="/admin/tasks" prefetch={false} className="inline-flex min-h-11 items-center font-semibold underline">Open tasks</Link>
        </div>}
    </section>;
  }
  if (!open) return <div className="space-y-2 border-t border-stone-200 pt-3">
    <p>Ready to assign work? Review the dates and team first. You can still change or dismiss this plan.</p>
    <button type="button" className={primary} onClick={() => setOpen(true)}>Review {trays ? "tray tasks" : "calendar and tasks"}</button>
  </div>;
  const valid = trays || (size && (method === "direct_seed" || (method === "transplant" && Number(indoor) > 0)));
  return <section aria-label="Manager review" className="min-w-0 space-y-3 rounded-xl bg-stone-50 p-3 text-stone-900">
    <h4 className="font-bold">Manager review · {review?.crop ?? row.item.name}</h4>
    <p>{row.supply == null ? "Harvest amount unknown" :
        "Week of " + day(row.start) + " · " + qty(row.need) + " needed · " + qty(row.supply) +
        " projected · " + qty(Math.max(0, row.need - row.supply)) + " " + draft.unit.toUpperCase() + " short"}</p>
    {draft.first > row.by && <p className="font-semibold text-amber-900">
      The first harvest is after {date(row.by)}. This plan cannot cover the original need on that date.
    </p>}
    <p>Planting target · {draft.target} {draft.unit.toUpperCase()} per week for {count(draft.weeks, "week")} · {draft.estimates ? "Includes estimates" : "Confirmed orders view"}
      {draft.trial && " · Includes a trial harvest amount"}</p>
    {!review ? <>
      <p>Change the amount, yield or harvest dates above to revise the plan. Check the space and dates with your team.</p>
      {!trays && <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label>How will you start the crop?
          <select value={method} className={control} onChange={e => setMethod(e.target.value)}>
            <option value="">Choose how to sow</option>
            <option value="direct_seed">Sow in the field</option>
            <option value="transplant">Start in trays, transplant later</option>
          </select>
        </label>
        {method === "transplant" && <label>Weeks in trays before transplanting
          <input type="number" min={1} max={52} step={1} inputMode="numeric" className={control} value={indoor}
            onChange={e => setIndoor(e.target.value)} />
        </label>}
        <label>Harvest size
          <select value={size} className={control} onChange={e => setSize(e.target.value)}>
            <option value="">Choose a size</option>
            <option value="baby">Baby</option>
            <option value="full">Full size</option>
          </select>
        </label>
        <label>Variety (optional)
          <input value={variety} maxLength={120} className={control} onChange={e => setVariety(e.target.value)} />
        </label>
      </fieldset>}
      {trays && <p>Microgreens stay with the owner. Log each batch in Microgreens when you actually sow it.</p>}
      {error && <p role="alert" className="font-semibold text-amber-900">{error}</p>}
      <div className="flex flex-wrap gap-x-4">
        <button type="button" disabled={busy || !valid} className={primary} onClick={submit}>{busy ? "Checking…" : "Check dates and tasks"}</button>
        <button type="button" disabled={busy} className={secondary} onClick={() => reset(false)}>Dismiss</button>
      </div>
    </> : <>
      <p role="status" className="rounded-lg bg-farm-green-light p-3 font-semibold text-farm-green-dark">
        {review.preview ? "Preview only. Simulate approval without saving or assigning anything." :
          "Live schedule. Approval will add " + (trays ? "" : count(review.plantings, "calendar planting") + " and ") + count(review.jobs.length, "task") + "."}
      </p>
      {review.warning && <p className="font-semibold text-amber-900">{review.warning}</p>}
      {!trays && <p>{variety.trim() && variety.trim() + " · "}{size === "baby" ? "Baby" : "Full size"} · {
        method === "transplant" ? "Start in trays for " + count(Number(indoor), "week") : "Sow in the field"}</p>}
      <ol className="max-h-64 divide-y divide-stone-200 overflow-auto">
        {review.runs.map(r => <li className="py-2" key={r.sow}>
          <b>Sow {date(r.sow)} · {r.amount} {trays ? "trays" : "row ft"}</b>
          {r.rows && <p>{r.rows}</p>}
          <p>First harvest {date(r.harvest)}{r.through && " · Pull " + date(r.through)}</p>
        </li>)}
      </ol>
      <details>
        <summary className="min-h-11 cursor-pointer py-2 font-semibold underline">View {count(review.jobs.length, "task")}</summary>
        <ol className="max-h-72 divide-y divide-stone-200 overflow-auto">
          {review.jobs.map((j,i) => <li key={i} className="py-2">
            <strong>{date(j.date)} · {j.title}</strong>
            <p>{j.location}{j.detail && " · " + j.detail}</p>
          </li>)}
        </ol>
      </details>
      <label className="block min-w-0 font-semibold">Who will do this work?
        <select value={person} disabled={busy} className={control} onChange={e => { setPerson(e.target.value); setConfirmed(false); }}>
          <option value="">Choose a person</option>
          {review.people.map(p => <option key={p.id} value={p.id}>{p.name} · {p.role === "admin" ? "Owner" : p.role === "head_farmhand" ? "Head farm hand" : "Farm hand"}</option>)}
        </select>
      </label>
      <label className="flex min-h-11 items-start gap-2">
        <input type="checkbox" className="mt-1 size-5 shrink-0" checked={confirmed} disabled={busy || !person}
          onChange={e => setConfirmed(e.target.checked)} />
        I checked the quantities, dates, space and assignment{trays ? ", including other trays and repeat cuts." : ", including rotation and pull dates."}
      </label>
      <div className="flex flex-wrap gap-x-4">
        <button type="button" className={primary} disabled={!person || !confirmed || busy} onClick={submit}>
          {busy ? "Checking…" : review.preview ? "Simulate approval" : "Approve and assign"}
        </button>
        <button type="button" className={secondary} disabled={busy} onClick={() => reset(true)}>Modify plan</button>
        <button type="button" className={secondary} disabled={busy} onClick={() => reset(false)}>Dismiss</button>
      </div>
    </>}
  </section>;
}
