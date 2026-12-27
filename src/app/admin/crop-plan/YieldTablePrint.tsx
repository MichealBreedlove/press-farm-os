import { YIELD_WARNING, yieldCell, yieldTableNotes, type YieldTable } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** On paper only, after the planting list: each crop's estimated yield for the year, by month, and in a week. */
export function YieldTablePrint({ table, year, filtered }: { table: YieldTable; year: number; filtered: boolean }) {
  if (table.crops.length === 0) return null;
  const cell = "py-0.5 pl-1 text-right tabular-nums whitespace-nowrap";
  return (
    <div className="hidden print:block print-break-before pt-2 text-[8px] leading-tight text-farm-dark">
      <h2 className="pb-2 text-base font-semibold">
        Estimated yield {year}
        {filtered ? " (filtered)" : ""}
      </h2>
      <p className="pb-2 text-[10px] font-semibold">{YIELD_WARNING}</p>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-farm-dark">
            <th className="py-0.5 text-left">Crop</th>
            <th className="py-0.5 pl-1 text-left">Counted in</th>
            <th className={cell}>Year</th>
            {MONTHS.map((m) => <th key={m} className={cell}>{m}</th>)}
            <th className={cell}>A week</th>
          </tr>
        </thead>
        {table.crops.map((crop) => (
          <tbody key={crop.crop} className="print-break-avoid border-b border-farm-dark/20">
            {crop.lines.map((line, i) => (
              <tr key={line.what}>
                <th scope="row" className="py-0.5 text-left font-semibold">{i === 0 ? crop.crop : ""}</th>
                <td className="py-0.5 pl-1">{line.what}</td>
                <td className={cn(cell, "font-semibold")}>{yieldCell(line.year)}</td>
                {line.months ? (
                  line.months.map((n, m) => <td key={m} className={cell}>{yieldCell(n)}</td>)
                ) : (
                  <td colSpan={12} className="py-0.5 pl-3 text-left">months not known</td>
                )}
                <td className={cn(cell, "font-semibold")}>{line.week === null ? "–" : yieldCell(line.week)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {yieldTableNotes(table).map((note) => <p key={note} className="pt-1">{note}</p>)}
    </div>
  );
}
