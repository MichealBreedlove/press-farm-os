"use client";

import { useCallback, useMemo } from "react";
import { DecisionSheets, MONTHS } from "@/components/meeting/DecisionSheets";
import { SheetPrintStyle } from "@/components/meeting/Sheet";
import { PrintButton } from "@/components/shared/PrintButton";
import { CONTAINER_SIZES, type Answer, type Answers, type DecisionCrop, type DecisionGroup } from "@/lib/meeting/crop-decisions";
import { YIELD_WARNING, yieldCell } from "@/lib/planting-calendar";
import { postJson, useSavedValue } from "../useSavedValue";

export function CropDecisions({ groups, startAnswers, notes, year, asOf }: { groups: DecisionGroup[]; startAnswers: Answers; notes: string[]; year: number; asOf: string }) {
  const save = useCallback((answers: Answers, leaving: boolean) => postJson("/api/meeting/crop-decisions", { year, answers }, leaving), [year]);
  const { value: answers, change, status, retry } = useSavedValue(startAnswers, save);
  const ids = useMemo(() => groups.flatMap((g) => g.crops.map((c) => c.id)), [groups]);
  const decided = ids.filter((id) => answers[id]).length;

  /** Tapping the answer already given takes it back. */
  const answer = (id: string, to: Answer) =>
    change((old) => {
      const { [id]: was, ...rest } = old;
      return was === to ? rest : { ...rest, [id]: to };
    });

  return (
    <>
      <SheetPrintStyle />
      <div className="print-hide mx-auto max-w-3xl px-4">
        <p className="text-sm text-farm-muted">Tap Yes or No for each crop in each season. Your answers print in the boxes; crops with no answer print with empty boxes. Nothing on the planting calendar changes.</p>
        <p className="mt-2 text-sm font-semibold text-farm-dark">{YIELD_WARNING}</p>
        <p className="mt-1 text-sm text-farm-dark">{CONTAINER_SIZES}</p>
        <div className="sticky top-0 z-10 -mx-4 mt-2 flex flex-wrap items-center gap-3 border-b border-farm-dark/10 bg-farm-cream px-4 py-2">
          <PrintButton />
          <span className="text-sm text-farm-muted">{decided} of {ids.length} decided</span>
          <span role="status" className="ml-auto text-sm text-farm-muted">
            {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : (
              <button type="button" onClick={retry} className="min-h-[44px] font-medium text-red-700 underline">Not saved. Try again</button>
            )}
          </span>
        </div>
        {groups.map((g) => (
          <section key={g.key} aria-label={g.label} className="mt-6">
            <h2 className="font-display text-xl text-farm-dark">{g.label}</h2>
            <ul className="mt-2 divide-y divide-farm-dark/10 rounded-xl bg-white">
              {g.crops.map((c) => <CropRow key={c.id} crop={c} months={g.months} answer={answers[c.id]} onAnswer={(a) => answer(c.id, a)} />)}
            </ul>
          </section>
        ))}
        <div className="mt-6 space-y-1 text-xs text-farm-muted">{notes.map((n) => <p key={n}>{n}</p>)}</div>
      </div>
      <div className="meeting-sheets hidden print:block" aria-hidden>
        <DecisionSheets groups={groups} answers={answers} notes={notes} year={year} asOf={asOf} />
      </div>
    </>
  );
}

const STYLES: Record<Answer, string> = { yes: "border-farm-green bg-farm-green text-white", no: "border-red-700 bg-red-700 text-white" };

function CropRow({ crop, months, answer, onAnswer }: { crop: DecisionCrop; months: readonly number[]; answer?: Answer; onAnswer: (a: Answer) => void }) {
  return (
    <li className="p-3">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 pt-2 font-semibold leading-tight text-farm-dark">{crop.crop}</h3>
        <div className="flex shrink-0 gap-2">
          {(["yes", "no"] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={answer === a}
              aria-label={`${a === "yes" ? "Yes, we want" : "No, we don't want"} ${crop.crop}`}
              onClick={() => onAnswer(a)}
              className={`min-h-[44px] min-w-[52px] rounded-lg border px-3 text-sm font-medium ${answer === a ? STYLES[a] : "border-farm-dark/30 bg-white text-farm-dark"}`}
            >
              {a === "yes" ? "Yes" : "No"}
            </button>
          ))}
        </div>
      </div>
      {crop.lines.length === 0 && <p className="text-sm text-farm-muted">No yield estimate</p>}
      {crop.lines.map((l) => (
        <div key={l.what} className="mt-1 text-sm">
          <span className="text-farm-dark">{l.what}: </span>
          {l.week !== null && <span className="font-semibold text-farm-dark">{yieldCell(l.week)} a week</span>}
          <span className="text-farm-muted">
            {l.months?.map((n, i) => ` · ${MONTHS[months[i]!]} ${yieldCell(n)}`).join("")}
            {l.year !== null && ` · Year ${yieldCell(l.year)}`}
          </span>
        </div>
      ))}
    </li>
  );
}
