import { CONTAINER_SIZES, type Answer, type Answers, type DecisionCrop, type DecisionGroup } from "@/lib/meeting/crop-decisions";
import { fitText, wrapText } from "@/lib/meeting/text";
import { YIELD_WARNING, yieldCell } from "@/lib/planting-calendar";
import { INK, PAGE_W, Sheet, T } from "./Sheet";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LEFT = 30;
const RIGHT = PAGE_W - 30;
const NAME_W = 170;
const WHAT_X = 208;
/** Right edges of the number columns. */
const WEEK_X = 338;
const monthX = (i: number) => 388 + i * 46;
const YEAR_X = 532;
const YES_X = 556;
const NO_X = 592;
const NOTES_X = 622;
const HEAD_Y = 94;
const TOP = 101;
const LINE_H = 17;
const LINES_PER_PAGE = 26;
/** Up to this many empty lines after each season's crops, as room allows, to write in something that is not on the calendar. */
const WRITE_IN = 3;
const NAME_SIZE = 9.5;

interface Block { crop: DecisionCrop | null; name: string[]; height: number }

const block = (crop: DecisionCrop): Block => {
  const name = wrapText(crop.crop, NAME_W, NAME_SIZE, true);
  return { crop, name, height: Math.max(1, crop.lines.length, name.length) };
};

/** A crop's lines stay on one page. */
function paginate(blocks: Block[]): Block[][] {
  const pages: Block[][] = [];
  let used = LINES_PER_PAGE;
  for (const b of blocks) {
    if (used + b.height > LINES_PER_PAGE) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1]!.push(b);
    used += b.height;
  }
  const spare = Math.min(WRITE_IN, LINES_PER_PAGE - used);
  pages.at(-1)?.push(...Array<Block>(spare).fill({ crop: null, name: [], height: 1 }));
  return pages;
}

function Box({ x, y, ticked }: { x: number; y: number; ticked: boolean }) {
  return (
    <g>
      <rect x={x} y={y} width={11} height={11} fill="#fff" stroke="#000" />
      {ticked && <path d={`M${x + 2} ${y + 5.5} l2.8 3 l4.4 -6.5`} fill="none" stroke="#000" strokeWidth={2} />}
    </g>
  );
}

function Lines({ b, y, months, answer }: { b: Block; y: number; months: number; answer?: Answer }) {
  const base = (i: number) => y + i * LINE_H + 12;
  return (
    <g>
      {b.name.map((n, i) => <T key={i} x={LEFT + 4} y={base(i)} size={fitText(n, NAME_W, NAME_SIZE, 6, true).size} bold>{n}</T>)}
      {b.crop?.lines.length === 0 && <T x={WHAT_X} y={base(0)} size={9} fill={INK.grey}>no estimate</T>}
      {b.crop?.lines.map((line, i) => {
        const what = fitText(line.what, WEEK_X - 46 - WHAT_X, 9, 6.5);
        return (
          <g key={line.what}>
            <T x={WHAT_X} y={base(i)} size={what.size}>{what.text}</T>
            <T x={WEEK_X} y={base(i)} size={NAME_SIZE} bold anchor="end">{line.week === null ? "–" : yieldCell(line.week)}</T>
            {Array.from({ length: months }, (_, m) => (
              <T key={m} x={monthX(m)} y={base(i)} size={9} anchor="end">{yieldCell(line.months?.[m] ?? 0)}</T>
            ))}
            <T x={YEAR_X} y={base(i)} size={NAME_SIZE} bold anchor="end">{line.year === null ? "–" : yieldCell(line.year)}</T>
          </g>
        );
      })}
      <Box x={YES_X} y={y + 3} ticked={answer === "yes"} />
      <Box x={NO_X} y={y + 3} ticked={answer === "no"} />
    </g>
  );
}

/** The crop decision sheet on paper: a page or more for each season. */
export function DecisionSheets({ groups, answers, notes, year, asOf }: { groups: DecisionGroup[]; answers: Answers; notes: string[]; year: number; asOf: string }) {
  const pages = groups.flatMap((group) => paginate(group.crops.map(block)).map((blocks, i) => ({ group, blocks, first: i === 0 })));
  const small = notes.flatMap((n) => wrapText(n, RIGHT - LEFT, 8));

  return pages.map(({ group, blocks, first }, p) => {
    let y = TOP;
    const rows = blocks.map((b, i) => {
      const at = y;
      y += b.height * LINE_H;
      return (
        <g key={i}>
          {i % 2 === 0 && <rect x={LEFT} y={at} width={RIGHT - LEFT} height={b.height * LINE_H} fill="#F5F7F3" />}
          <Lines b={b} y={at} months={group.months.length} answer={b.crop ? answers[b.crop.id] : undefined} />
          <line x1={LEFT} x2={RIGHT} y1={y} y2={y} stroke="#C9D3C6" strokeWidth={0.5} />
        </g>
      );
    });
    const span = group.months.map((m) => MONTHS[m]).join(", ");
    return (
      <Sheet
        key={p}
        title={`Crop decisions ${year}: ${group.label}${first ? "" : ", continued"}`}
        subtitle={span ? `Do we want it? About what each crop gives in ${span}, all its rows together` : "Do we want it? These are on the planting calendar, but have no yield estimate for now"}
        page={`${p + 1} of ${pages.length}`}
        footer={`Press Farm · Crop decisions ${year} · as of ${asOf}`}
      >
        <T x={LEFT + 4} y={75} size={10.5} bold>{YIELD_WARNING}</T>
        <T x={LEFT + 4} y={HEAD_Y} size={9} bold>Item</T>
        <T x={WHAT_X} y={HEAD_Y} size={9} bold>Counted in</T>
        <T x={WEEK_X} y={HEAD_Y} size={9} bold anchor="end">A week</T>
        {group.months.map((m, i) => <T key={m} x={monthX(i)} y={HEAD_Y} size={9} bold anchor="end">{MONTHS[m]!}</T>)}
        <T x={YEAR_X} y={HEAD_Y} size={9} bold anchor="end">Year</T>
        <T x={YES_X + 5.5} y={HEAD_Y} size={9} bold anchor="middle">Yes</T>
        <T x={NO_X + 5.5} y={HEAD_Y} size={9} bold anchor="middle">No</T>
        <T x={NOTES_X} y={HEAD_Y} size={9} bold>Notes</T>
        {rows}
        <line x1={LEFT} x2={RIGHT} y1={TOP} y2={TOP} stroke={INK.green} />
        <line x1={LEFT} x2={RIGHT} y1={y} y2={y} stroke={INK.green} />
        <T x={LEFT} y={y + 14} size={9} bold>{CONTAINER_SIZES}</T>
        {small.map((line, n) => <T key={n} x={LEFT} y={y + 25 + n * 10} size={8} fill={INK.grey}>{line}</T>)}
      </Sheet>
    );
  });
}
