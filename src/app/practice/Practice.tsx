"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, RotateCcw } from "lucide-react";
import {
  crops, departments, practiceHarvest, practiceReducer, practiceShift, ready, stages,
  type Department, type Portion,
} from "@/lib/practice";

const primary = "flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-farm-green px-3 py-3 text-base font-semibold text-white disabled:bg-slate-200 disabled:text-slate-600";
const secondary = "min-h-[48px] rounded-xl border border-farm-dark/20 bg-white px-3 py-2 font-semibold text-farm-dark hover:bg-farm-cream disabled:opacity-50";
const check = "flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border border-farm-green/20 p-3 font-semibold has-[:checked]:bg-farm-green-light";
const checkbox = "h-6 w-6 shrink-0 accent-farm-green";

export function Practice({ initialLang = "en" }: { initialLang?: "en" | "es" }) {
  const [lang, setLang] = useState(initialLang);
  const [shift, dispatch] = useReducer(practiceReducer, undefined, practiceShift);
  const [names, setNames] = useState<Partial<Record<Department, string>>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const { stage, portions, signatures, increased } = shift;
  const step = stages.indexOf(stage);
  const complete = ready(shift);
  const es = lang === "es";
  const t = (english: string, spanish: string) => es ? spanish : english;
  const harvest = stage === "harvest";
  const order = stage === "order";
  const pack = stage === "pack";
  const receive = stage === "receive";
  const done = stage === "done";
  const titles = es
    ? ["Pedido", "Cosecha", "Empaque", "Entrega", "Recepción y firma", "Práctica terminada"]
    : ["Order", "Harvest", "Pack", "Deliver", "Receive and sign", "Practice complete"];
  const instructions = {
    order: t("Four departments share one delivery day. A second PRESS chef needs basil. Add it to the same order and keep the tomatoes.",
      "Cuatro departamentos comparten un día de entrega. Otro chef de PRESS necesita albahaca. Agréguela al mismo pedido sin quitar los tomates."),
    harvest: t("Pick by crop. Check each department’s portion separately. Tap a checked box to undo.",
      "Coseche por cultivo. Marque cada porción por separado. Toque una casilla marcada para deshacer."),
    pack: t("Count what you really picked. Try packing less or extra with − and +. Check each amount once confirmed.",
      "Cuente lo que realmente cosechó. Pruebe empacar menos o más con − y +. Marque cada cantidad al confirmarla."),
    deliver: t("Check the labels. Mark each department when you make its delivery.",
      "Revise las etiquetas. Marque cada departamento al entregar su pedido."),
    receive: t("Verify every item, then sign each delivery with a made-up full name. Use your own name only on real deliveries.",
      "Verifique cada artículo y firme cada entrega con un nombre completo ficticio. Use su nombre real solo en entregas reales."),
    done: t("All four departments signed. Your practice ends here. Nothing was saved or sent.",
      "Los cuatro departamentos firmaron. La práctica ha terminado. No se guardó ni se envió nada."),
  };
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [stage, increased]);

  function amount(qty: number, unit: string) {
    if (unit === "lbs") return qty + " lb";
    if (unit === "bu") return qty + " " + (qty === 1 ? t("bunch","manojo") : t("bunches","manojos"));
    return qty + " " + t("each", qty === 1 ? "pieza" : "piezas");
  }

  function show(p: Portion, quantity = p.actual) {
    return amount(quantity, crops[p.crop].unit);
  }

  function reset() {
    setNames({});
    dispatch({ type: "reset" });
    window.scrollTo(0, 0);
  }

  function adjust(p: Portion, by: -1 | 1) {
    return <button type="button" className={secondary + " min-w-[48px] text-xl"}
      onClick={() => dispatch({ type: "adjust", id: p.id, by })}
      disabled={by === -1 ? p.actual <= (order ? 1 : 0) : p.actual >= 99}
      aria-label={[by === -1 ? t("Decrease","Disminuir") : t("Increase","Aumentar"), p.department, crops[p.crop][lang]].join(" ")}>
      {by === -1 ? "−" : "+"}
    </button>;
  }

  function portionRow(p: Portion) {
    const editable = (order && p.department !== "PRESS") || pack;
    const delta = p.actual - p.ordered;
    const title = crops[p.crop][lang];
    return <li key={p.id} className="space-y-2 py-3">
      <p className="flex flex-wrap items-center justify-between gap-1">
        <strong>{title}</strong>
        <span className="text-sm text-farm-muted">{t("Ordered","Pedido")} · {show(p, p.ordered)}</span>
      </p>
      {editable && <div className="flex items-center gap-2">
        {adjust(p, -1)}
        <span aria-live="polite" className="flex-1 text-center text-lg font-bold tabular-nums">{show(p)}</span>
        {adjust(p, 1)}
      </div>}
      {delta !== 0 && <p className="rounded-lg bg-amber-50 p-2 font-semibold text-amber-950">
        {delta > 0 ? t("Extra","Extra") : t("Shortage","Faltante")} · {show(p, Math.abs(delta))}
      </p>}
      {(pack || receive) && !signatures[p.department] && <label className={check}>
        <input type="checkbox" className={checkbox} checked={pack ? p.packed : p.received}
          onChange={() => dispatch({ type: "check", id: p.id })} />
        <span>
          <span className="sr-only">{p.department} {title} </span>
          {pack ? (p.actual === 0 ? t("Confirm shortage","Confirmar faltante") : t("Packed","Empacado")) : t("Verified","Verificado")} · {show(p)}
        </span>
      </label>}
      {(stage === "deliver" || signatures[p.department]) &&
        <p className="font-semibold text-farm-green-dark">
          {shift.delivered.includes(p.department) ? t("Delivered","Entregado") : t("Packed","Empacado")} · {show(p)}
        </p>}
    </li>;
  }

  return <main id="main" lang={lang} className="min-h-screen bg-farm-cream pb-10 text-farm-dark [overflow-wrap:anywhere]">
    <header className="sticky top-0 z-20 bg-amber-100 text-amber-950 border-b border-amber-300">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-2">
        <div>
          <p className="font-bold uppercase tracking-wider">{t("Practice","Práctica")}</p>
          <p className="text-sm">{t("Sample only. Nothing is saved.","Solo ejemplos. No se guarda nada.")}</p>
        </div>
        <button type="button" className={secondary + " shrink-0 text-sm"} lang={es ? "en" : "es"}
          onClick={() => setLang(es ? "en" : "es")}>{t("Español", "English")}</button>
      </div>
    </header>
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-5">
      <section className="space-y-2">
        <div className="flex gap-1" aria-hidden="true">
          {stages.slice(0, -1).map((s,index) => <span key={s} className={"h-1.5 flex-1 rounded-full " + (index <= step ? "bg-farm-green" : "bg-farm-dark/15")}/>)}
        </div>
        <h1 tabIndex={-1} ref={heading} className="text-2xl font-bold leading-tight outline-none">
          {!done && <span className="block text-sm font-semibold text-farm-green-dark">
            {t("Step", "Paso")} {step + 1} {t("of", "de")} 5
          </span>}{titles[step]}
        </h1>
        <p>{instructions[stage]}</p>
      </section>
      {harvest && increased && <p role="status" className="rounded-xl bg-amber-100 p-3 font-semibold text-amber-950">
        {t("PRESS changed from 5 lb to 8 lb. Keep the 5 lb already picked and add only 3 lb. Understudy stays separate.",
          "PRESS cambió de 5 lb a 8 lb. Conserve las 5 lb ya cosechadas y agregue solo 3 lb. Understudy sigue por separado.")}
      </p>}
      {harvest ? practiceHarvest(portions, lang).map(row =>
        <section key={row.itemId} className="card space-y-2 p-4">
          <h2 className="flex flex-wrap justify-between gap-1 text-lg font-bold">
            <span>{row.name}</span><span>{amount(row.total, row.unit)}</span>
          </h2>
          {portions.filter(p => row.lineIds.includes(p.id)).map(p => <label key={p.id} className={check}>
            <input type="checkbox" className={checkbox} checked={p.picked === p.ordered}
              onChange={() => dispatch({ type: "check", id: p.id })} />
            <span>
              <span className="sr-only">{row.name} </span>{p.department} · {show(p, p.ordered)}
              {p.picked > 0 && p.picked < p.ordered && <span className="block text-sm">
                {t("Picked","Cosechado")} {show(p, p.picked)} · {t("Remaining","Faltan")} {show(p, p.ordered - p.picked)}
              </span>}
            </span>
          </label>)}
        </section>
      ) : departments.map((department, index) => {
        const rows = portions.filter(p => p.department === department);
        const confirmed = rows.every(p => p.received);
        const name = names[department] ?? "";
        const sign = signatures[department];
        return <section key={department} aria-labelledby={"demo-dept-" + index} className="card p-4">
          <h2 className="text-lg font-bold text-farm-green-dark" id={"demo-dept-" + index}>{department}</h2>
          <ul className="divide-y divide-farm-dark/10">{rows.map(portionRow)}</ul>
          {order && department === "PRESS" && (!complete ?
            <button type="button" className={primary} onClick={() => dispatch({ type: "add" })}>
              {t("Add 2 bunches of basil", "Agregar 2 manojos de albahaca")}
            </button> : <p role="status" className="text-sm font-semibold text-farm-green-dark">
              {t("Both chefs’ items are on this order.", "Los artículos de ambos chefs están en este pedido.")}
            </p>)}
          {stage === "deliver" && <label className={check}>
            <input type="checkbox" className={checkbox} checked={shift.delivered.includes(department)}
              onChange={() => dispatch({ type: "deliver", department })} />
            {t("Delivered to", "Entrega a")} {department}
          </label>}
          {sign ? <p role="status" className="rounded-lg bg-farm-green-light p-3 font-semibold">
            {t("Signed by","Firma de")} {sign}
          </p> : receive && <div className="space-y-2">
            <label className="block text-sm font-semibold">
              {t("Practice receiver's full name", "Nombre completo ficticio de quien recibe")} · {department}
              <input type="text" className="mt-1 min-h-[48px] w-full rounded-lg border border-farm-dark/30 p-2 text-base"
                required maxLength={100} autoComplete="off" value={name} placeholder={t("Example · Alex Green", "Ejemplo · Alex Verde")}
                onChange={e => setNames({ ...names, [department]: e.target.value })} />
            </label>
            <button type="button" className={primary} disabled={!confirmed || !name.trim()}
              onClick={() => dispatch({ type: "sign", department, name })}>
              {t("Sign for", "Firmar por")} {department}
            </button>
          </div>}
        </section>;
      })}
      {!done && !receive && <div className="space-y-2">
        {!complete && <p className="text-sm font-semibold">
          {order ? t("Add the basil to continue.", "Agregue la albahaca para continuar.")
            : t("Check every portion before continuing.", "Marque cada porción antes de continuar.")}
        </p>}
        <button type="button" className={primary} disabled={!complete}
          onClick={() => dispatch({ type: harvest && !increased ? "increase" : "advance" })}>
          {harvest && !increased ? t("Apply chef’s change · +3 lb", "Aplicar cambio del chef · +3 lb")
            : t("Continue", "Continuar") + " · " + titles[step + 1]}
          <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
        </button>
      </div>}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-farm-dark/10 pt-4">
        <button type="button" className={secondary + " inline-flex items-center gap-2"} onClick={reset}>
          <RotateCcw className="h-4 w-4" aria-hidden="true"/>{t("Start over","Reiniciar")}
        </button>
        <Link href="/" prefetch={false} className="inline-flex min-h-[48px] items-center font-semibold text-farm-green-dark underline">
          {t("Leave practice", "Salir de la práctica")}
        </Link>
      </footer>
    </div>
  </main>;
}
