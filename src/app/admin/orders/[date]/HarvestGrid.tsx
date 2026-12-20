import { formatQty, cn } from "@/lib/utils";
import { laneStyle } from "@/lib/lanes";
import { CATEGORY_LABELS, UNIT_LABELS } from "@/lib/constants";
import { formatSizeLabel } from "@/lib/leaf-sizes";
import {
  harvestRowKey,
  isRowResolved,
  isRowHarvested,
  harvestEditableIds,
  type HarvestGridRow,
  type HarvestGridCategory,
  type HarvestGridContainer,
} from "@/lib/harvest";
import { Check, MapPin } from "lucide-react";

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
  restaurants, categories, labels, onToggleRow, busyRowKey,
  sources, nothingInHarvestLabel, lang = "en", openOnly = false,
}: {
  restaurants: { id: string; name: string }[];
  categories: HarvestGridCategory[];
  containers: HarvestGridContainer[];
  labels?: HarvestGridLabels;
  onToggleRow?: (row: HarvestGridRow, next: boolean) => void;
  busyRowKey?: string | null;
  sources?: HarvestGridSources;
  nothingInHarvestLabel?: string;
  lang?: "en" | "es";
  openOnly?: boolean;
}) {
  const t = COPY[lang];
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

  return (
    <section className="space-y-5">
      <div className="print:hidden space-y-5">
        <section className="rounded-2xl bg-farm-green text-white p-5 sm:p-6 shadow-sm" aria-label={t.overview}>
          <div className="flex justify-between items-start gap-4">
            <div>
              <h2 className="text-sm font-semibold text-white/85">{t.overview}</h2>
              <p className="text-4xl font-bold tabular-nums mt-2">{done}<span className="text-xl font-medium text-white/70"> / {rows.length}</span></p>
              <p className="text-sm text-white/85">{t.accounted}</p>
            </div>
            <div className="rounded-xl bg-white/10 px-4 py-3 text-right">
              <p className="text-3xl font-bold tabular-nums">{rows.length - done}</p>
              <p className="text-sm text-white/85">{t.remaining}</p>
            </div>
          </div>
          <div className="mt-4 h-2.5 bg-white/20 rounded-full overflow-hidden" role="progressbar" aria-label={t.overview} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-white rounded-full transition-all" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-3 text-xs text-white/85">{t.note}</p>
        </section>

        {containers.length > 0 && (
          <section className="card p-4 sm:p-5">
            <h2 className="text-base font-semibold text-farm-dark mb-3">{t.units}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {containers.map(({ unit, count }) => (
                <div key={unit} className="rounded-xl bg-farm-cream/60 p-3 border border-farm-dark/5">
                  <p className="text-2xl font-bold tabular-nums text-farm-green">{formatQty(count)}</p>
                  <p className="text-sm text-farm-dark">{unitName(unit)}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {openOnly && done === rows.length && <p className="card p-5 text-center font-medium text-farm-green">{t.nothing}</p>}
        {categories.map(({ key, rows: group }) => {
          const visible = openOnly ? group.filter(row => !isRowResolved(row)) : group;
          if (!visible.length) return null;
          return (
            <section key={key} className="space-y-3">
              <div className="flex items-center justify-between gap-3 border-b border-farm-dark/15 pb-2">
                <h2 className="text-lg font-bold text-farm-dark">{categoryName(key)}</h2>
                <span className="text-xs font-semibold tabular-nums text-farm-muted">{group.filter(isRowResolved).length}/{group.length} {t.accounted}</span>
              </div>
              {visible.map(row => {
                const rowKey = harvestRowKey(row);
                const resolved = isRowResolved(row);
                const saving = busyRowKey === rowKey;
                const harvested = isRowHarvested(row);
                const editableIds = harvestEditableIds(row);
                const details = rowDetails(row, key);
                const source = sources?.[row.itemId];
                const status = resolved ? t.complete : row.resolvedLineCount > 0 ? t.partial : t.remaining;
                return (
                  <article key={rowKey} className={cn("rounded-2xl border bg-white overflow-hidden shadow-sm", resolved ? "border-farm-green/30" : "border-farm-dark/15")}>
                    <div className="p-4 sm:p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-xl font-bold text-farm-dark break-words leading-tight">{row.name}</h3>
                          {details && <p className="mt-1 text-sm font-medium text-farm-muted break-words">{details}</p>}
                        </div>
                        <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", resolved ? "bg-farm-green/10 text-farm-green" : "bg-amber-50 text-amber-900")}>{status}</span>
                      </div>
                      {onToggleRow && editableIds.length > 0 && (
                        <button type="button" role="checkbox" aria-checked={harvested} disabled={!!busyRowKey}
                          aria-label={`${harvested ? t.undo : t.mark}: ${row.name}${details ? ` - ${details}` : ""}, ${unitName(row.unit)}`}
                          onClick={() => onToggleRow(row, !harvested)}
                          className={cn("min-h-[52px] w-full rounded-xl border px-4 flex items-center gap-3 text-left font-semibold text-base disabled:opacity-50", harvested ? "bg-farm-green/10 border-farm-green/40 text-farm-green" : "bg-white border-farm-dark/25 text-farm-dark")}>
                          <span className={cn("w-7 h-7 rounded-md border-2 flex items-center justify-center shrink-0", harvested ? "bg-farm-green border-farm-green text-white" : "border-farm-dark/50")} aria-hidden="true">{harvested && <Check size={19} />}</span>
                          {saving ? t.saving : harvested ? t.harvested : t.notHarvested}
                        </button>
                      )}
                      {source && source.where.length > 0 && (
                        <div className="flex items-start gap-2 text-sm text-farm-green"><MapPin className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /><span>{t.location}: {source.where.join("; ")}</span></div>
                      )}
                      {source?.noneInHarvest && nothingInHarvestLabel && <p className="text-sm text-amber-900">{nothingInHarvestLabel}</p>}
                      <div className="rounded-xl bg-farm-green/10 px-4 py-3 flex items-center justify-between gap-4">
                        <span className="text-sm font-semibold text-farm-green">{t.total}</span>
                        <div className="text-right text-farm-green">
                          <span className="block text-3xl font-bold tabular-nums leading-none">{formatQty(row.total)}</span>
                          <span className="text-sm font-medium">{unitName(row.unit)}</span>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-farm-muted mb-2">{t.split}</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {restaurants.filter(r => (row.qtyByRestaurant[r.id] ?? 0) > 0).map(r => (
                            <div key={r.id} className={cn("rounded-lg border border-farm-dark/10 border-l-4 px-3 py-2.5 flex items-center justify-between gap-3", laneStyle(r.name).border)}>
                              <span className="text-sm font-semibold text-farm-dark break-words min-w-0">{r.name}</span>
                              <span className="text-right shrink-0 text-farm-dark"><span className="block text-xl font-bold tabular-nums leading-none">{formatQty(row.qtyByRestaurant[r.id])}</span><span className="text-xs">{UNIT_LABELS[row.unit] ?? row.unit}</span></span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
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
                  <td className="py-2 pr-2 font-medium">{row.name}{rowDetails(row, key) && <span className="block text-farm-muted">{rowDetails(row, key)}</span>}{sources?.[row.itemId]?.where.length ? <span className="block text-farm-muted">{sources[row.itemId].where.join("; ")}</span> : null}{sources?.[row.itemId]?.noneInHarvest && nothingInHarvestLabel && <span className="block">{nothingInHarvestLabel}</span>}</td>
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
