"use client";

import { useState } from "react";
import { MeasuredHarvest } from "@/app/harvest/MeasuredHarvest";
import { formatQty, cn } from "@/lib/utils";
import { laneStyle } from "@/lib/lanes";
import { CATEGORY_LABELS } from "@/lib/constants";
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
import { Check, Search, ChevronDown } from "lucide-react";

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
  en: { overview: "Harvest progress", accounted: "done", total: "Total quantity", split: "Pack for each kitchen", mark: "Mark harvested", undo: "Mark not harvested", nothing: "No open harvest items.", more: "More for" },
  es: { overview: "Progreso de cosecha", accounted: "resueltos", total: "Cantidad total", split: "Separar por cocina", mark: "Marcar cosechado", undo: "Desmarcar cosechado", nothing: "No hay cosechas pendientes.", more: "Más de" },
} as const;

/** A short list needs no search box. */
const SEARCH_FROM = 12;

type FlatRow = { row: HarvestGridRow; category: HarvestGridCategory["key"] };

/** One list, A to Z. Categories only decide how a leaf size reads. */
function oneList(groups: HarvestGridCategory[]): FlatRow[] {
  return groups.flatMap(g => g.rows.map(row => ({ row, category: g.key })))
    .sort((a, b) => a.row.name.localeCompare(b.row.name));
}

export interface RowNote { id: string; text: string; alert?: boolean }

/** What the manager's sheet adds to the shared list: extras, notes, packing. */
export interface HarvestWorkflow {
  sections: HarvestGridCategory[];
  pending: (row: HarvestGridRow) => boolean;
  summary: string | null;
  /** Last line of the list: add an extra. */
  footer: (reset: () => void) => React.ReactNode;
  render: (row: HarvestGridRow, unit: string) => React.ReactNode;
  search: (row: HarvestGridRow) => string[];
  notes: (row: HarvestGridRow) => RowNote[];
  /** Amount to send for a row with no ordered pick (an extra). */
  extraTotal: (row: HarvestGridRow) => number;
  /** Extras and substitutes have no pick to record, so their box marks them packed. */
  extraCheck: (row: HarvestGridRow) => { checked: boolean; toggle: () => void } | null;
}

const UNIT_NAMES: Record<"en" | "es", Record<string, string>> = {
  en: { ea: "Each", sm: "Small to-go", lg: "Large to-go", gb: "Green bin", lbs: "Pounds", bu: "Bunch", qt: "Quart", pt: "Pint", bx: "Box", cs: "Case", kit: "Kit" },
  es: { ea: "Unidad", sm: "Envase chico", lg: "Envase grande", gb: "Caja verde", lbs: "Libras", bu: "Manojo", qt: "Cuarto", pt: "Pinta", bx: "Caja", cs: "Caja grande", kit: "Kit" },
};

/** One list for the screen and one for paper, from the same rows. */
export function HarvestGrid({
  restaurants, categories, labels, onToggleRow, busyRowKey, captureDate,
  sources, nothingInHarvestLabel, workflow, footer, lang = "en", openOnly = false, onOpenOnlyChange,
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
  workflow?: HarvestWorkflow;
  /** Last lines of the list on the farm-hand page: extras by kitchen. */
  footer?: React.ReactNode;
  lang?: "en" | "es";
  openOnly?: boolean;
  onOpenOnlyChange?: (value: boolean) => void;
}) {
  const t = COPY[lang];
  const es = lang === "es";
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const picks = categories.flatMap(c => c.rows);
  const done = picks.filter(isRowResolved).length;
  const percent = picks.length ? Math.round(done / picks.length * 100) : 0;
  const categoryName = (key: HarvestGridCategory["key"]) => labels?.categoryLabels[key] ?? CATEGORY_LABELS[key] ?? key;
  const unitName = (unit: string) => UNIT_NAMES[lang][unit] ?? unit;
  const rowDetails = ({ row, category }: FlatRow) =>
    [row.sizeLabel ? formatSizeLabel(row.sizeLabel, category) : null, row.varietyKey, row.colorKey].filter(Boolean).join(" / ");
  const kitchenName = (id?: string) => restaurants.find(r => r.id === id)?.name ?? (es ? "Cocina" : "Kitchen");

  const list = oneList(workflow?.sections ?? categories);
  const searchable = list.length >= SEARCH_FROM;
  const visible = list.filter(({ row, category }) =>
    (!openOnly || (workflow ? workflow.pending(row) : !isRowResolved(row))) &&
    (!searchable || harvestMatchesSearch(row, query, [unitName(row.unit), categoryName(category),
      ...(sources?.[row.itemId]?.where ?? []), ...(workflow?.search(row) ?? [])])));
  const resetFilters = () => { setQuery(""); onOpenOnlyChange?.(false); };
  const searchLabel = workflow ? "Search crop or kitchen" : es ? "Buscar cultivo o variedad" : "Search crop or variety";

  return (
    <section>
      <div className="print:hidden space-y-2">
        <section aria-label={t.overview} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p aria-live="polite" className="text-sm text-farm-dark">
            <strong className="text-lg tabular-nums">{done} / {picks.length}</strong> {t.accounted}
            {workflow?.summary && <span className="text-farm-muted"> · {workflow.summary}</span>}
          </p>
          {onOpenOnlyChange && <div role="group" aria-label={es ? "Mostrar cultivos" : "Show harvest items"} className="flex rounded-lg border border-farm-dark/15 bg-white overflow-hidden">
            {([false, true] as const).map(value => <button key={String(value)} type="button" aria-pressed={openOnly === value} onClick={() => onOpenOnlyChange(value)} className={cn("min-h-[44px] px-3 text-sm font-semibold", openOnly === value ? "bg-farm-green text-white" : "text-farm-dark")}>{value ? (es ? "Pendientes" : "To do") : (es ? "Todos" : "All items")}</button>)}
          </div>}
          <div className="h-1 w-full bg-farm-dark/10 rounded-full overflow-hidden" role="progressbar" aria-label={t.overview} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-farm-green transition-all" style={{ width: `${percent}%` }}/>
          </div>
        </section>
        {searchable && <label className="flex items-center gap-2 min-h-[44px] rounded-lg border border-farm-dark/20 bg-white px-3 focus-within:ring-2 focus-within:ring-farm-green">
          <Search size={18} className="shrink-0 text-farm-muted" aria-hidden="true"/>
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={searchLabel} aria-label={searchLabel}
            className="w-full min-w-0 bg-transparent py-2 text-base text-farm-dark placeholder:text-farm-muted focus:outline-none"/>
        </label>}

        <div className="divide-y divide-farm-dark/10 rounded-xl border border-farm-dark/15 bg-white">
          {visible.length === 0 && <p className="px-3 py-4 text-center text-sm font-medium text-farm-green">
            {!list.length ? (es ? "No hay cultivos en la lista." : "Nothing on the list yet.") : openOnly && !(searchable && query) ? t.nothing : es ? "No hay cultivos que coincidan." : "No matching crops."}
          </p>}
          {visible.map(entry => {
            const { row } = entry;
            const rowKey = harvestRowKey(row);
            const extraOnly = !!workflow && !row.lineIds.length;
            const extra = extraOnly ? workflow.extraCheck(row) : null;
            const harvested = extraOnly ? !!extra?.checked : isRowHarvested(row);
            const details = rowDetails(entry);
            const source = sources?.[row.itemId];
            const balance = harvestRemainder(row);
            const partial = !extraOnly && !isRowResolved(row) && (row.resolvedLineCount > 0 || balance.picked > 0);
            const canToggle = Boolean(onToggleRow && harvestEditableIds(row).length) && !extraOnly;
            const kitchens = restaurants.filter(r => (row.qtyByRestaurant[r.id] ?? 0) > 0);
            const hasShortage = !workflow && row.lineStates?.some(line => line.shorted);
            const notes = workflow?.notes(row) ?? [];
            const pickedPortions = captureDate && canToggle ? (row.lineStates ?? []).filter(line => line.picked && line.editable && !line.shorted)
              .map(line => ({ id: line.id, kitchen: kitchenName(line.restaurantId) })) : [];
            const hasMore = !!workflow || pickedPortions.length > 0;
            const isOpen = hasMore && opened === rowKey;
            const quantity = extraOnly ? workflow.extraTotal(row) : row.total;
            const where = extraOnly ? "" : source?.where.join("; ") ?? "";
            const under = [kitchens.length === 1 ? kitchens[0].name : "", where].filter(Boolean).join(" · ");
            const header = <>
              {(canToggle || extra || harvested) && (
                <span className={cn("w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0", harvested ? "bg-farm-green border-farm-green text-white" : partial ? "border-farm-green text-farm-green" : "border-farm-dark/40")} aria-hidden="true">{harvested ? <Check size={17}/> : partial ? <span className="w-3 h-0.5 bg-current rounded"/> : null}</span>
              )}
              <span className="min-w-0 flex-1 leading-tight">
                <span className={cn("text-base font-semibold text-farm-dark break-words", harvested && "line-through text-farm-muted")}>{row.name}</span>
                {details && <span className="text-sm text-farm-muted break-words"> {details}</span>}
                {under && <span className="block text-xs text-farm-muted break-words mt-0.5">{under}</span>}
                {balance.picked > 0 && balance.remaining > 0 && kitchens.length === 1 && <strong className="block text-xs text-amber-900 mt-0.5">{es ? "Faltan" : "Need"} {formatQty(balance.remaining)} {row.unit}</strong>}
                {hasShortage && <span className="block text-xs font-semibold text-amber-900 mt-0.5">{es ? "Faltante registrado" : "Shortage recorded"}</span>}
              </span>
              {quantity > 0 && <span className="shrink-0 text-right text-farm-green leading-tight">
                <span className="text-lg font-bold tabular-nums" aria-label={t.total}>{formatQty(quantity)}</span>
                <span className="block text-xs">{unitName(row.unit)}</span>
              </span>}
            </>;
            const rowClass = "flex min-w-0 flex-1 min-h-[48px] items-center gap-3 py-1.5 text-left";
            const name = `${row.name}${details ? ` - ${details}` : ""}, ${unitName(row.unit)}`;
            return (
              <article key={rowKey} className="px-3">
                <div className="flex items-center gap-1">
                  {canToggle ? (
                    <button type="button" role="checkbox" aria-checked={harvested ? true : partial ? "mixed" : false} disabled={!!busyRowKey}
                      aria-label={`${harvested ? t.undo : t.mark}: ${name}`} onClick={() => onToggleRow?.(row, !harvested)}
                      className={cn(rowClass, "disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-farm-green")}>{header}</button>
                  ) : extra ? (
                    <button type="button" role="checkbox" aria-checked={extra.checked} disabled={!!busyRowKey}
                      aria-label={`${extra.checked ? "Mark not packed" : "Mark packed"}: ${name}`} onClick={extra.toggle}
                      className={cn(rowClass, "disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-farm-green")}>{header}</button>
                  ) : <div className={rowClass}>{header}</div>}
                  {hasMore && <button type="button" aria-expanded={isOpen} aria-label={`${t.more} ${name}`} onClick={() => setOpened(isOpen ? null : rowKey)}
                    className="flex min-h-[44px] w-9 shrink-0 -mr-2 items-center justify-center text-farm-muted">
                    <ChevronDown size={18} aria-hidden="true" className={cn("transition-transform", isOpen && "rotate-180")}/>
                  </button>}
                </div>
                {source?.noneInHarvest && nothingInHarvestLabel && !extraOnly && <p className="pb-1 text-xs text-amber-900">{nothingInHarvestLabel}</p>}
                {kitchens.length > 1 && <div role="group" aria-label={t.split} className={cn("flex flex-wrap gap-x-4 pb-1", canToggle && "pl-9")}>
                  {kitchens.map(r => {
                    const portion = harvestRestaurantPortion(row, r.id);
                    const checked = portion ? isRowHarvested(portion) : false;
                    const part = portion ? harvestRemainder(portion) : null;
                    const some = Boolean(portion && !isRowResolved(portion) && (portion.resolvedLineCount > 0 || part?.picked));
                    const short = portion?.lineStates?.some(line => line.shorted);
                    const editable = Boolean(onToggleRow && portion && harvestEditableIds(portion).length);
                    const amount = formatQty(row.qtyByRestaurant[r.id]);
                    const contents = <>
                      {(editable || checked) && <span aria-hidden="true" className={cn("w-4 h-4 rounded border flex items-center justify-center shrink-0", checked ? "bg-farm-green border-farm-green text-white" : "border-farm-dark/40")}>{checked ? <Check size={12}/> : some ? <span className="w-2 h-0.5 bg-farm-green rounded"/> : null}</span>}
                      <span className="text-sm text-farm-dark break-words">{r.name} <strong className="tabular-nums">{amount}</strong>
                        {some && part && part.remaining > 0 && <strong className="text-xs text-amber-900"> {es ? "Faltan" : "Need"} {formatQty(part.remaining)} {row.unit}</strong>}
                        {short && !workflow && <span className="text-xs text-amber-900"> {es ? "Faltante" : "Shortage"}</span>}</span>
                    </>;
                    const classes = cn("min-h-[44px] flex items-center gap-1.5 border-l-2 pl-2 text-left", laneStyle(r.name).border);
                    return editable && portion ? (
                      <button type="button" role="checkbox" key={r.id} aria-checked={checked ? true : some ? "mixed" : false} disabled={!!busyRowKey}
                        aria-label={`${checked ? t.undo : t.mark}: ${row.name}, ${r.name}, ${amount} ${unitName(row.unit)}`} onClick={() => onToggleRow?.(portion, !checked)}
                        className={cn(classes, "disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-farm-green")}>{contents}</button>
                    ) : <div key={r.id} className={classes}>{contents}</div>;
                  })}
                </div>}
                {notes.length > 0 && <ul className="pb-2 space-y-0.5">
                  {notes.map(note => <li key={note.id} className={cn("whitespace-pre-wrap break-words text-sm", note.alert ? "rounded bg-amber-50 px-2 py-1 text-amber-950" : "text-farm-muted")}>{note.text}</li>)}
                </ul>}
                {isOpen && <div className="border-t border-farm-dark/10 pb-2">
                  {workflow?.render(row, unitName(row.unit))}
                  {pickedPortions.length > 0 && captureDate &&
                    <MeasuredHarvest key={captureDate + pickedPortions.map(p => p.id).join(",")} startOpen={!workflow}
                      date={captureDate} portions={pickedPortions} es={es} units={UNIT_NAMES[lang]} />}
                </div>}
              </article>
            );
          })}
          {workflow?.footer(resetFilters)}
          {footer}
        </div>
      </div>

      {/* Paper: the complete list, whatever the screen is filtered to. */}
      <table className="hidden print:table w-full text-xs text-left border-collapse">
        <thead><tr className="border-b border-farm-dark/40">
          <th className="w-6"><span className="sr-only">{labels?.picked ?? (es ? "Cosechado" : "Picked")}</span></th>
          <th className="py-1 pr-2">{labels?.item ?? "Item"}</th>
          {restaurants.map(r => <th key={r.id} className="py-1 px-1 text-right">{r.name}</th>)}
          <th className="py-1 pl-1 text-right">{labels?.total ?? "Total"}</th>
        </tr></thead>
        <tbody>{list.map(entry => {
          const { row } = entry;
          const extraOnly = !!workflow && !row.lineIds.length;
          const balance = harvestRemainder(row);
          const quantity = extraOnly ? workflow.extraTotal(row) : row.total;
          const details = [rowDetails(entry), extraOnly ? "" : sources?.[row.itemId]?.where.join("; ")].filter(Boolean).join(" · ");
          return <tr key={harvestRowKey(row)} className="border-b border-farm-dark/10 break-inside-avoid align-top">
            <td className="py-1.5">{(quantity > 0 || workflow?.extraCheck(row)) && <span className="block h-3.5 w-3.5 border border-farm-dark/60" />}</td>
            <td className="py-1.5 pr-2"><strong>{row.name}</strong>{details && <span className="text-farm-muted"> {details}</span>}
              {balance.picked > 0 && balance.remaining > 0 && <strong className="block">{es ? "Faltan" : "Still need"} {formatQty(balance.remaining)} {row.unit}</strong>}
              {!extraOnly && sources?.[row.itemId]?.noneInHarvest && nothingInHarvestLabel && <span className="block">{nothingInHarvestLabel}</span>}
              {workflow?.notes(row).map(note => <span key={note.id} className="block">{note.text}</span>)}</td>
            {restaurants.map(r => <td key={r.id} className="py-1.5 px-1 text-right tabular-nums">{row.qtyByRestaurant[r.id] > 0 ? formatQty(row.qtyByRestaurant[r.id]) : ""}</td>)}
            <td className="py-1.5 pl-1 text-right whitespace-nowrap">{quantity > 0 && <><strong className="tabular-nums">{formatQty(quantity)}</strong> {unitName(row.unit)}</>}</td>
          </tr>;
        })}</tbody>
      </table>
    </section>
  );
}
