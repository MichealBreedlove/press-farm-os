"use client";

import { useState } from "react";
import { MeasuredHarvest } from "@/app/harvest/MeasuredHarvest";
import { formatQty, cn } from "@/lib/utils";
import { laneStyle } from "@/lib/lanes";
import { CATEGORY_LABELS, UNIT_LABELS } from "@/lib/constants";
import { formatSizeLabel } from "@/lib/leaf-sizes";
import {
  harvestRowKey,
  harvestRemainder,
  isRowResolved,
  isRowHarvested,
  harvestEditableIds,
  harvestRestaurantPortion,
  harvestMatchesSearch,
  type HarvestGridRow,
  type HarvestGridCategory,
  type HarvestGridContainer,
} from "@/lib/harvest";
import { Check, MapPin, Search, ChevronDown } from "lucide-react";

export type { HarvestGridRow, HarvestGridCategory, HarvestGridContainer };

export interface HarvestGridLabels {
  containersNeeded: string;
  item: string;
  container: string;
  total: string;
  picked?: string;
  categoryLabels: Record<string, string>;
}

export type HarvestGridSources = Record<string, { where: string[]; noneInHarvest: boolean }>;

const COPY = {
  en: { overview: "Harvest progress", accounted: "accounted for", remaining: "To do", complete: "Accounted for", partial: "Partly accounted for", total: "Total quantity", split: "Pack for each kitchen", location: "Pick from", mark: "Mark harvested", undo: "Mark not harvested", harvested: "Harvested", notHarvested: "Not harvested", saving: "Saving...", units: "Quantities by unit", nothing: "No open harvest items.", note: "Progress includes recorded shortages, not just picked items." },
  es: { overview: "Progreso de cosecha", accounted: "resueltos", remaining: "Pendiente", complete: "Resuelto", partial: "Parcialmente resuelto", total: "Cantidad total", split: "Separar por cocina", location: "Cosechar de", mark: "Marcar cosechado", undo: "Desmarcar cosechado", harvested: "Cosechado", notHarvested: "No cosechado", saving: "Guardando...", units: "Cantidades por unidad", nothing: "No hay cosechas pendientes.", note: "El progreso incluye faltantes registrados, no solo productos cosechados." },
} as const;

const UNIT_NAMES: Record<"en" | "es", Record<string, string>> = {
  en: { ea: "Each", sm: "Small to-go", lg: "Large to-go", gb: "Green bin", lbs: "Pounds", bu: "Bunch", qt: "Quart", pt: "Pint", bx: "Box", cs: "Case", kit: "Kit" },
  es: { ea: "Unidad", sm: "Envase chico", lg: "Envase grande", gb: "Caja verde", lbs: "Libras", bu: "Manojo", qt: "Cuarto", pt: "Pinta", bx: "Caja", cs: "Caja grande", kit: "Kit" },
};

/** Same consolidated rows and mutations; a field-friendly screen and a separate paper pick sheet. */
export function HarvestGrid({
  restaurants, categories, labels, onToggleRow, busyRowKey, captureDate,
  sources, nothingInHarvestLabel, lineDetails, lang = "en", openOnly = false, onOpenOnlyChange,
}: {
  restaurants: { id: string; name: string }[];
  categories: HarvestGridCategory[];
  containers: HarvestGridContainer[];
  labels?: HarvestGridLabels;
  onToggleRow?: (row: HarvestGridRow, next: boolean) => void;
  busyRowKey?: string | null;
  /** Only live checklists supply this. Training and paper views never load records. */
  captureDate?: string;
  sources?: HarvestGridSources;
  nothingInHarvestLabel?: string;
  lineDetails?: Record<string, { event: string | null; item: { notes?: string | null } }>;
  lang?: "en" | "es";
  openOnly?: boolean;
  onOpenOnlyChange?: (value: boolean) => void;
}) {
  const t = COPY[lang];
  const es = lang === "es";
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const rows = categories.flatMap(c => c.rows);
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.unit, (counts.get(row.unit) ?? 0) + row.total);
  const containers = [...counts].map(([unit, count]) => ({ unit, count }));
  const done = rows.filter(isRowResolved).length;
  const percent = rows.length ? Math.round(done / rows.length * 100) : 0;
  const categoryName = (key: HarvestGridCategory["key"]) => labels?.categoryLabels[key] ?? CATEGORY_LABELS[key] ?? key;
  const unitName = (unit: string) => UNIT_NAMES[lang][unit] ?? unit;
  const rowDetails = (row: HarvestGridRow, key: string) =>
    [row.sizeLabel ? formatSizeLabel(row.sizeLabel, key) : null, row.varietyKey, row.colorKey].filter(Boolean).join(" / ");

  const filtered = categories.map(group => ({ ...group, rows: group.rows.filter(row =>
    (category === "all" || category === group.key) &&
    (!openOnly || !isRowResolved(row)) &&
    harvestMatchesSearch(row, query, [unitName(row.unit), categoryName(group.key), ...(sources?.[row.itemId]?.where ?? [])])
  ) })).filter(group => group.rows.length);
  const shown = filtered.reduce((n, group) => n + group.rows.length, 0);
  const resetFilters = () => { setQuery(""); setCategory("all"); onOpenOnlyChange?.(false); };

  return (
    <section className="space-y-5">
      <div className="print:hidden space-y-5">
        <section className="rounded-xl bg-farm-green text-white p-4 shadow-sm" aria-label={t.overview}>
          <div className="flex items-center justify-between gap-2" aria-live="polite">
            <div>
              <p className="text-sm font-semibold">{t.overview}</p>
              <p className="text-2xl font-bold tabular-nums">{done} / {rows.length} <span className="text-sm font-medium">{t.accounted}</span></p>
            </div>
            <div className="text-right"><p className="text-2xl font-bold tabular-nums">{rows.length - done}</p><p className="text-sm font-medium">{t.remaining}</p></div>
          </div>
          <div className="mt-2 h-2 bg-white/20 rounded-full overflow-hidden" role="progressbar" aria-label={t.overview} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-white rounded-full transition-all" style={{ width: `${percent}%` }}/>
          </div>
          <p className="mt-2 text-xs text-white/90">{t.note}</p>
        </section>
        {onToggleRow && <div className="rounded-xl border border-farm-green/20 bg-farm-green/5 px-3 py-3 text-sm text-farm-dark space-y-1">
          <p><strong>{es ? "Casilla grande:" : "Large checkbox:"}</strong> {es ? "Marca toda la cantidad del cultivo." : "Check off the entire crop quantity."}</p>
          <p><strong>{es ? "Casilla de cocina:" : "Kitchen checkbox:"}</strong> {es ? "Marca solo la porción de esa cocina." : "Check off only that kitchen's portion."}</p>
          <p className="text-farm-muted text-xs">{es ? "Toca de nuevo para desmarcar. Usa Todos para recuperar un cultivo marcado." : "Tap again to undo. Switch to All items to find a completed crop."}</p>
        </div>}
        {containers.length > 0 && (
          <details className="card px-3 py-2">
            <summary className="min-h-[44px] flex items-center justify-between gap-2 font-semibold text-farm-dark cursor-pointer">{t.units}<ChevronDown size={18} aria-hidden="true"/></summary>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pb-2">
              {containers.map(({ unit, count }) => <div key={unit} className="rounded-lg bg-farm-cream/60 p-2 border border-farm-dark/5"><p className="text-xl font-bold tabular-nums text-farm-green">{formatQty(count)}</p><p className="text-sm text-farm-dark">{unitName(unit)}</p></div>)}
            </div>
          </details>
        )}
        <section className="rounded-xl border border-farm-dark/15 bg-white p-3 space-y-2" aria-label={es ? "Buscar cosechas" : "Find harvest items"}>
          {onOpenOnlyChange && <div role="group" aria-label={es ? "Mostrar cultivos" : "Show harvest items"} className="grid grid-cols-2 gap-1 rounded-lg bg-farm-cream/60 p-1">
            {([false, true] as const).map(value => <button key={String(value)} type="button" aria-pressed={openOnly === value} onClick={() => onOpenOnlyChange(value)} className={cn("min-h-[44px] rounded-md px-2 text-sm font-semibold", openOnly === value ? "bg-farm-green text-white" : "text-farm-dark")}>{value ? (es ? "Pendientes" : "To do") : (es ? "Todos" : "All items")}</button>)}
          </div>}
          <label className="flex items-center gap-2 min-h-[44px] rounded-lg border border-farm-dark/20 px-3 focus-within:ring-2 focus-within:ring-farm-green">
            <Search size={18} className="shrink-0 text-farm-muted" aria-hidden="true"/>
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} className="w-full min-w-0 bg-transparent py-2 text-base text-farm-dark placeholder:text-farm-muted focus:outline-none" placeholder={es ? "Buscar cultivo o variedad" : "Search crop or variety"} aria-label={es ? "Buscar cultivo o variedad" : "Search crop or variety"}/>
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-farm-dark">
            {es ? "Categoría" : "Category"}
            <select value={category} onChange={event => setCategory(event.target.value)} className="min-h-[44px] flex-1 min-w-0 rounded-lg border border-farm-dark/20 bg-white px-2 text-base">
              <option value="all">{es ? "Todas las categorías" : "All categories"}</option>
              {categories.map(group => <option key={group.key} value={group.key}>{categoryName(group.key)}</option>)}
            </select>
          </label>
          <div className="flex items-center justify-between gap-2">
            <p aria-live="polite" className="text-xs font-medium text-farm-muted">{es ? "Mostrando" : "Showing"} {shown} / {rows.length}</p>
            {(query || category !== "all" || (openOnly && onOpenOnlyChange)) && <button type="button" onClick={resetFilters} className="min-h-[44px] px-2 text-sm font-semibold text-farm-green underline">{es ? "Limpiar filtros" : "Clear filters"}</button>}
          </div>
        </section>
        {shown === 0 && <p className="card p-5 text-center font-medium text-farm-green">{openOnly && done === rows.length ? t.nothing : es ? "No hay cultivos que coincidan. Limpia los filtros." : "No matching crops. Clear the filters to see all items."}</p>}
        {filtered.map(({ key, rows: visible }) => {
          const group = categories.find(c => c.key === key)?.rows ?? visible;
          return (
            <section key={key} className="space-y-2">
              <div className="flex items-center justify-between gap-3 border-b border-farm-dark/15 pb-2">
                <h2 className="text-lg font-bold text-farm-dark">{categoryName(key)}</h2>
                <span className="text-xs font-semibold tabular-nums text-farm-muted">{group.filter(isRowResolved).length}/{group.length} {t.accounted}</span>
              </div>
              <div className="divide-y divide-farm-dark/10 rounded-xl border border-farm-dark/15 bg-white overflow-hidden">
                {visible.map(row => {
                  const rowKey = harvestRowKey(row);
                  const resolved = isRowResolved(row);
                  const saving = busyRowKey === rowKey;
                  const harvested = isRowHarvested(row);
                  const editableIds = harvestEditableIds(row);
                  const details = rowDetails(row, key);
                  const source = sources?.[row.itemId];
                  const balance = harvestRemainder(row);
                  const partial = !resolved && (row.resolvedLineCount > 0 || balance.picked > 0);
                  const split = balance.picked > 0 && balance.remaining > 0;
                  const canToggle = Boolean(onToggleRow && editableIds.length);
                  const pickedPortions = row.lineStates?.filter(line => line.picked && line.editable && !line.shorted)
                    .map(line => ({ id: line.id, kitchen: restaurants.find(r => r.id === line.restaurantId)?.name ?? (es ? "Cocina" : "Kitchen") })) ?? [];
                  const hasShortage = row.lineStates?.some(line => line.shorted);
                  const status = saving ? t.saving : harvested ? t.harvested : resolved ? t.complete : partial ? t.partial : t.notHarvested;
                  const header = <>
                    {canToggle && (
                      <span className={cn("w-7 h-7 rounded-md border-2 flex items-center justify-center shrink-0", harvested ? "bg-farm-green border-farm-green text-white" : partial ? "border-farm-green text-farm-green" : "border-farm-dark/40")} aria-hidden="true">{harvested ? <Check size={19}/> : partial ? <span className="w-3 h-0.5 bg-current rounded"/> : null}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-base font-bold text-farm-dark break-words leading-tight", harvested && "line-through")}>{row.name}</span>
                      {details && <span className="block text-xs text-farm-muted break-words mt-0.5">{details}</span>}
                      {source && source.where.length > 0 && <span className="flex items-start gap-1 text-xs text-farm-green mt-0.5"><MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true"/>{source.where.join("; ")}</span>}
                      <span className={cn("block text-xs font-medium mt-0.5", harvested ? "text-farm-green" : "text-farm-muted")}>{status}</span>
                      {split && <span className="block text-sm rounded-md bg-amber-50 p-1.5 mt-1 text-amber-950">
                        {es ? "Ya cosechado" : "Picked"} {formatQty(balance.picked)} {row.unit}
                        <strong className="block">{es ? "Faltan" : "Still need"} {formatQty(balance.remaining)} {row.unit}</strong>
                      </span>}
                      {hasShortage && <span className="block text-xs font-semibold text-amber-900 mt-0.5">{es ? "Faltante registrado" : "Shortage recorded"}</span>}
                    </span>
                    <span className="shrink-0 text-right text-farm-green">
                      <span className="block text-xs font-semibold">{"TOTAL"}</span>
                      <span className="block text-xl font-bold tabular-nums leading-tight" aria-label={t.total}>{formatQty(row.total)}</span>
                      <span className="block text-xs font-medium">{unitName(row.unit)}</span>
                    </span>
                  </>;
                  return (
                    <article key={rowKey} className={cn("py-1 px-3", harvested && "bg-farm-green/5")}>
                      {canToggle ? (
                        <button type="button" role="checkbox" aria-checked={harvested ? true : partial ? "mixed" : false} disabled={!!busyRowKey}
                          aria-label={`${harvested ? t.undo : t.mark}: ${row.name}${details ? ` - ${details}` : ""}, ${unitName(row.unit)}`}
                          onClick={() => onToggleRow?.(row, !harvested)}
                          className="flex w-full min-h-[48px] items-center gap-3 py-2 text-left disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-farm-green">{header}</button>
                      ) : <div className="flex min-h-[48px] items-center gap-3 py-2">{header}</div>}
                      {source?.noneInHarvest && nothingInHarvestLabel && <p className="text-xs text-amber-900">{nothingInHarvestLabel}</p>}
                      <div aria-label={t.split} className={cn("grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-0 pb-1", canToggle && "pl-10")}>
                        {restaurants.filter(r => (row.qtyByRestaurant[r.id] ?? 0) > 0).map(r => {
                          const portion = harvestRestaurantPortion(row, r.id);
                          const portionChecked = portion ? isRowHarvested(portion) : false;
                          const part = portion ? harvestRemainder(portion) : null;
                          const portionPartial = Boolean(portion && !isRowResolved(portion) && (portion.resolvedLineCount > 0 || part?.picked));
                          const portionShorted = portion?.lineStates?.some(line => line.shorted);
                          const portionEditable = Boolean(onToggleRow && portion && harvestEditableIds(portion).length);
                          const contents = <>
                            {portionEditable && <span aria-hidden="true" className={cn("w-4 h-4 rounded border flex items-center justify-center shrink-0", portionChecked ? "bg-farm-green border-farm-green text-white" : "border-farm-dark/40")}>{portionChecked ? <Check size={12}/> : portionPartial ? <span className="w-2 h-0.5 bg-farm-green rounded"/> : null}</span>}
                            <span className="min-w-0 text-xs text-farm-dark break-words">{r.name}{portionPartial && part && part.remaining > 0 && <strong className="block text-amber-900">{es ? "Faltan" : "Need"} {formatQty(part.remaining)} {row.unit}</strong>}{portionShorted && <span className="block text-[10px] text-amber-900 font-semibold">{es ? "Faltante" : "Shortage"}</span>}</span>
                            <span className="font-semibold text-sm tabular-nums ml-auto">{formatQty(row.qtyByRestaurant[r.id])}</span>
                          </>;
                          const classes = cn("min-h-[44px] flex items-center gap-1.5 border-l-2 pl-2 pr-1 text-left", laneStyle(r.name).border, portionChecked && "text-farm-green");
                          return portionEditable && portion ? (
                            <button type="button" role="checkbox" key={r.id} aria-checked={portionChecked ? true : portionPartial ? "mixed" : false} disabled={!!busyRowKey} aria-label={`${portionChecked ? t.undo : t.mark}: ${row.name}, ${r.name}, ${formatQty(row.qtyByRestaurant[r.id])} ${unitName(row.unit)}`} onClick={() => onToggleRow?.(portion, !portionChecked)} className={cn(classes, "disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-farm-green")}>{contents}</button>
                          ) : <div key={r.id} className={classes}>{contents}</div>;
                        })}
                      </div>
                      {lineDetails && restaurants.map(r => {
                        const lines = row.lineStates?.filter(l => l.restaurantId === r.id) ?? [];
                        if (!lines.length) return null;
                        const notes = lines.map((line, i) => {
                          const info = lineDetails[line.id];
                          const label = [r.name, info?.event || (lines.length > 1 ? "Order " + (i + 1) : "")].filter(Boolean).join(" · ");
                          return { line, label, note: info?.item.notes, event: info?.event };
                        });
                        return <div key={r.id}>
                          {notes.map(({line,label,note,event}) => note || event ?
                            <p key={line.id} className="mb-1 break-words rounded-lg bg-amber-50 px-2 py-1 text-sm text-amber-950">
                              <strong>{label}</strong>{note && " · " + note}
                            </p> : null)}
                          {lines.length > 1 && onToggleRow && lines.some(l => l.editable && !l.shorted) &&
                            <details className="text-sm">
                              <summary className="min-h-11 cursor-pointer py-3 font-semibold">Check individual {r.name} orders</summary>
                              {notes.map(({line,label}) => <button key={line.id} type="button" role="checkbox"
                                aria-checked={line.picked} disabled={!line.editable || line.shorted || !!busyRowKey}
                                onClick={() => onToggleRow({...row, lineStates:[line], lineIds:[line.id], resolvedLineCount:line.picked ? 1 : 0}, !line.picked)}
                                className="flex w-full min-h-11 items-center gap-2 text-left disabled:opacity-60">
                                <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded border border-farm-green">
                                  {line.picked && <Check size={16} />}
                                </span>
                                {label} · {formatQty(line.qty ?? 0)} {unitName(row.unit)}{line.shorted && " · Shortage"}
                              </button>)}
                            </details>}
                        </div>;
                      })}
                      {captureDate && canToggle && pickedPortions.length > 0 &&
                        <MeasuredHarvest key={captureDate + pickedPortions.map(p => p.id).join(",")}
                          date={captureDate} portions={pickedPortions} es={es} units={UNIT_NAMES[lang]} />}
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Complete printable list, regardless of the on-screen open-only filter. */}
      <div className="hidden print:block space-y-4">
        {containers.length > 0 && <p className="text-sm"><strong>{t.units}: </strong>{containers.map(c => `${formatQty(c.count)} ${unitName(c.unit)}`).join(" / ")}</p>}
        {categories.map(({ key, rows: group }) => (
          <div key={key}>
            <h2 className="text-sm font-bold border-b border-farm-dark/20 pb-1 mb-1">{categoryName(key)}</h2>
            <table className="w-full text-xs text-left border-collapse">
              <thead><tr className="border-b border-farm-dark/20">
                <th className="py-1 pr-2">{labels?.item ?? "Item"}</th>
                <th className="py-1 pr-2">{labels?.container ?? "Unit"}</th>
                {restaurants.map(r => <th key={r.id} className="py-1 px-1 text-right">{r.name}</th>)}
                <th className="py-1 px-1 text-right">{labels?.total ?? "Total"}</th>
                <th className="py-1 pl-2 text-center">{labels?.picked ?? (lang === "es" ? "Cosechado" : "Picked")}</th>
              </tr></thead>
              <tbody>{group.map(row => (
                <tr key={harvestRowKey(row)} className="border-b border-farm-dark/10 break-inside-avoid">
                  <td className="py-2 pr-2 font-medium">{row.name}{harvestRemainder(row).picked > 0 && harvestRemainder(row).remaining > 0 && <strong className="block">{es ? "Faltan" : "Still need"} {formatQty(harvestRemainder(row).remaining)} {row.unit}</strong>}{rowDetails(row, key) && <span className="block text-farm-muted">{rowDetails(row, key)}</span>}{sources?.[row.itemId]?.where.length ? <span className="block text-farm-muted">{sources[row.itemId].where.join("; ")}</span> : null}{sources?.[row.itemId]?.noneInHarvest && nothingInHarvestLabel && <span className="block">{nothingInHarvestLabel}</span>}</td>
                  <td className="py-2 pr-2">{UNIT_LABELS[row.unit] ?? row.unit}</td>
                  {restaurants.map(r => <td key={r.id} className="py-2 px-1 text-right tabular-nums">{row.qtyByRestaurant[r.id] > 0 ? formatQty(row.qtyByRestaurant[r.id]) : "-"}</td>)}
                  <td className="py-2 px-1 text-right font-bold tabular-nums">{formatQty(row.total)}</td>
                  <td className="py-2 pl-2 w-16"><span className="block border-b border-farm-dark/50 h-4" /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  );
}
