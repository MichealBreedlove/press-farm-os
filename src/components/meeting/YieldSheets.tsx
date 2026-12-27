import { fitText, wrapText } from "@/lib/meeting/text";
import { YIELD_WARNING, yieldCell, yieldTableNotes, type YieldTable } from "@/lib/planting-calendar";
import { INK, PAGE_W, Sheet, T } from "./Sheet";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LEFT = 30;
const RIGHT = PAGE_W - 30;
const WHAT_X = 172;
/** Right edges of the number columns: the year, each month, then a week. */
const YEAR_X = 290;
const MONTH_W = 34;
const monthX = (i: number) => YEAR_X + 8 + (i + 1) * MONTH_W;
const HEAD_Y = 94;
const TOP = 101;
const LINE_H = 15;
const LINES_PER_PAGE = 29;

type Crop = YieldTable["crops"][number];

/** A crop's lines stay on one page. */
function paginate(crops: Crop[]): Crop[][] {
  const pages: Crop[][] = [];
  let used = LINES_PER_PAGE;
  for (const crop of crops) {
    if (used + crop.lines.length > LINES_PER_PAGE) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1]!.push(crop);
    used += crop.lines.length;
  }
  return pages;
}

function CropLines({ crop, y, shaded }: { crop: Crop; y: number; shaded: boolean }) {
  const name = fitText(crop.crop, WHAT_X - LEFT - 10, 9.5, 6.5, true);
  return (
    <g>
      {shaded && <rect x={LEFT} y={y} width={RIGHT - LEFT} height={crop.lines.length * LINE_H} fill="#F5F7F3" />}
      <T x={LEFT + 4} y={y + 10.5} size={name.size} bold>{name.text}</T>
      {crop.lines.map((line, i) => {
        const base = y + i * LINE_H + 10.5;
        const what = fitText(line.what, YEAR_X - 42 - WHAT_X, 9, 6.5);
        return (
          <g key={line.what}>
            <T x={WHAT_X} y={base} size={what.size}>{what.text}</T>
            <T x={YEAR_X} y={base} size={9.5} bold anchor="end">{yieldCell(line.year)}</T>
            {line.months ? (
              line.months.map((n, m) => (
                <T key={m} x={monthX(m)} y={base} size={8.5} anchor="end" fill={n > 0 ? "#000" : "#999"}>{yieldCell(n)}</T>
              ))
            ) : (
              <T x={monthX(0) - 20} y={base} size={8.5} fill={INK.grey}>months not known</T>
            )}
            <T x={RIGHT - 4} y={base} size={9.5} bold anchor="end">{line.week === null ? "–" : yieldCell(line.week)}</T>
          </g>
        );
      })}
    </g>
  );
}

/** The last pages of the planting calendar: each crop's estimated yield for the year, by month, and in a week. */
export function YieldSheets({ table, year, asOf }: { table: YieldTable; year: number; asOf: string }) {
  const notes = yieldTableNotes(table).flatMap((n) => wrapText(n, RIGHT - LEFT, 8));
  const pages = paginate(table.crops);
  return pages.map((crops, i) => {
    let y = TOP;
    const rows = crops.map((crop, c) => {
      const at = y;
      y += crop.lines.length * LINE_H;
      return <CropLines key={crop.crop} crop={crop} y={at} shaded={c % 2 === 0} />;
    });
    return (
      <Sheet
        key={i}
        title={`Estimated yield ${year}`}
        subtitle="Each crop, all its rows together: the year, each month, and a week while it is picked"
        page={`${i + 1} of ${pages.length}`}
        footer={`Press Farm · Estimated yield ${year} · as of ${asOf}`}
      >
        <T x={LEFT + 4} y={75} size={10.5} bold>{YIELD_WARNING}</T>
        <T x={LEFT + 4} y={HEAD_Y} size={9} bold>Crop</T>
        <T x={WHAT_X} y={HEAD_Y} size={9} bold>Counted in</T>
        <T x={YEAR_X} y={HEAD_Y} size={9} bold anchor="end">Year</T>
        {MONTHS.map((m, n) => <T key={m} x={monthX(n)} y={HEAD_Y} size={9} bold anchor="end">{m}</T>)}
        <T x={RIGHT - 4} y={HEAD_Y} size={9} bold anchor="end">A week</T>
        {rows}
        <line x1={LEFT} x2={RIGHT} y1={TOP} y2={TOP} stroke={INK.green} />
        <line x1={LEFT} x2={RIGHT} y1={y} y2={y} stroke={INK.green} />
        {notes.map((line, n) => <T key={n} x={LEFT} y={y + 13 + n * 10} size={8} fill={INK.grey}>{line}</T>)}
      </Sheet>
    );
  });
}
