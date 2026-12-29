"use client";

import { useEffect, useState } from "react";
import { validAmount, type Measurement } from "@/lib/yield-capture/measurement";

type Portion = { id: string; kitchen: string };

export function MeasuredHarvest({ portions, date, es, units, startOpen = false }: {
  portions: Portion[]; date: string; es: boolean; units: Record<string, string>;
  /** Opened from the row's own arrow: show the form, not a second link. */
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [line, setLine] = useState(portions[0]?.id);
  if (!portions.length) return null;
  const chosen = portions.find(p => p.id === line) ?? portions[0];
  return (
    <div className="mb-1 text-sm">
      {!startOpen && <button type="button" aria-expanded={open} className="min-h-11 px-1 text-left font-semibold text-farm-green-dark underline"
        onClick={() => setOpen(!open)}>
        {es ? "Cantidad cosechada y origen (opcional)" : "Actual harvest and source (optional)"}
      </button>}
      {open && <div className="space-y-2 rounded-xl bg-farm-cream p-3">
        <p>{es ? "Solo para la cosecha. Registra faltantes y extras por separado. Desmarcar la porción borra su medida." :
          "This updates the harvest record only. Record shortages and extras separately. Unchecking a portion removes its measurement."}</p>
        {portions.length > 1 ? <label className="block font-semibold">
          {es ? "Porción cosechada" : "Harvested portion"}
          <select value={chosen.id} className="input-field mt-1 w-full min-w-0" onChange={e => setLine(e.target.value)}>
            {portions.map((p,i) => <option key={p.id} value={p.id}>{i + 1} · {p.kitchen}</option>)}
          </select>
        </label> : <b className="block">{chosen.kitchen}</b>}
        <Editor key={date + chosen.id} date={date} line={chosen.id} es={es} units={units}/>
      </div>}
    </div>
  );
}

function Editor({ date, line, es, units }: { date:string; line:string; es:boolean; units:Record<string,string> }) {
  const url = "/api/harvest/measurement?" + new URLSearchParams({ date, line });
  const [record, setRecord] = useState<Measurement | null>(null);
  const [amount, setAmount] = useState("");
  const [planting, setPlanting] = useState("");
  const [issue, setIssue] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
      const value = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) { setIssue(value?.error ?? "read"); return; }
      const data = value as Measurement;
      setRecord(data);
      setAmount(data.measured ? String(data.quantity) : "");
      // Multiple possible sowings require an explicit source, even if the
      // original checkbox estimated one using the oldest harvest window.
      const selected = data.sources.find(s => s.id === data.plantingId);
      setPlanting(data.measured && selected ? selected.id : data.sources.length === 1 ? data.sources[0].id : "");
    }
    read().catch(() => { if (!controller.signal.aborted) setIssue("read"); });
    return () => controller.abort();
  }, [url]);

  if (issue) return <p role="alert" className="font-medium text-amber-950">
    {issue === "unlinked" ? (es ? "No hay una siembra vinculada en cosecha. El encargado puede revisar el calendario." :
      "No active planting is linked to this pick. Ask the manager to check the planting calendar.") :
      issue === "managed" ? (es ? "El encargado ya revisó esta cosecha. Consulta el calendario de siembra." : "A manager has updated this harvest. Review it in the planting calendar.") :
      issue === "changed" ? (es ? "El registro cambió. Actualiza antes de continuar." : "The record changed. Refresh before trying again.") :
      (es ? "No se pudo verificar el registro. Cierra y vuelve a abrir antes de continuar." : "Could not confirm the record. Close and reopen before trying again.")}
  </p>;
  if (!record) return <p role="status">{es ? "Cargando…" : "Loading…"}</p>;
  const quantity = Number(amount.trim().replace(",", "."));
  const valid = validAmount(quantity) && /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(amount.trim());

  async function save(current: Measurement) {
    if (saving || !valid || !planting || saved) return;
    if (current.preview) { setSaved(true); return; }
    setSaving(true);
    try {
      const res = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: current.id, version: current.version, quantity, plantingId: planting }) });
      const value = await res.json();
      if (!res.ok || !value.version) { setIssue(value?.error ?? "write"); return; }
      setRecord({ ...current, version: value.version, measured: true, quantity, plantingId: planting });
      setSaved(true);
    } catch { setIssue("write"); }
    finally { setSaving(false); }
  }

  const unit = units[record.unit] ?? record.unit.toUpperCase();
  return <div className="space-y-2">
    <p>{record.pickedOn} · {record.event && (es ? "Evento · " : "Event · ")}
      {es ? "Pedido" : "Ordered"} {record.requested} · {record.measured ? (es ? "Medido" : "Measured") : (es ? "Estimado" : "Estimated")} {record.quantity} {unit}</p>
    {record.preview && <p className="rounded-lg bg-amber-100 p-2 font-medium text-amber-950">
      {es ? "Solo prueba de cantidad y origen. No se guardan. Las casillas de cosecha siguen activas." :
        "Only this measurement is a trial. Nothing here is saved. Harvest checkboxes still update live records."}
    </p>}
    <label className="block font-semibold">
      {es ? "De dónde se cosechó" : "Where you picked it"}
      <select value={planting} disabled={saving} onChange={e => { setPlanting(e.target.value); setSaved(false); }}
        className="input-field mt-1 w-full min-w-0">
        <option value="">{es ? "Selecciona una siembra" : "Choose the planting"}</option>
        {record.sources.map(p => <option key={p.id} value={p.id}>{es ? p.labelEs : p.label}</option>)}
      </select>
    </label>
    <label className="block font-semibold">{es ? "Cantidad real de esta porción" : "Actual amount for this portion"} · {unit}
      <input inputMode="decimal" autoComplete="off" value={amount} maxLength={16} disabled={saving}
        onChange={e => { setAmount(e.target.value); setSaved(false); }} aria-invalid={!!amount && !valid}
        className="input-field mt-1 w-full min-w-0" />
    </label>
    {amount && !valid && <p role="alert">{es ? "Ingresa un número mayor que cero, hasta 1,000,000." : "Enter a positive number up to 1,000,000."}</p>}
    <button type="button" className="btn-primary w-full" disabled={!valid || !planting || saving || saved} onClick={() => save(record)}>
      {saving ? (es ? "Guardando…" : "Saving…") : record.preview ? (es ? "Probar medida" : "Try measurement") : (es ? "Guardar medida" : "Save measurement")}
    </button>
    {saved && <p role="status" className="font-semibold text-farm-green-dark">
      {record.preview ? (es ? "Prueba sin guardar" : "Trial only") : (es ? "Medida guardada" : "Measurement saved")} · {quantity} {unit}
    </p>}
  </div>;
}
