import { STAGE_META, STAGE_ORDER, timelineWindow, type StageKey } from "@/lib/planting-calendar";
import type { CalendarPage, SheetBar } from "@/lib/meeting/calendar-sheet";
import { fitText, textWidth } from "@/lib/meeting/text";
import { INK, PAGE_W, Sheet, T } from "./Sheet";

const FILL: Record<StageKey, string> = { tray: "#A9C6E3", growing: "#BFDDB4", harvest: "#F3C04B", holding: "#D6D6D6" };
const X0 = 96;
const WIDTH = PAGE_W - 30 - X0;
const TOP = 104;

function Bar({ bar, y, h }: { bar: SheetBar; y: number; h: number }) {
  const left = X0 + bar.left * WIDTH;
  // The words may run past a short bar, up to the next one on the line.
  const room = (bar.room - bar.left) * WIDTH - 6;
  const two = h >= 20;
  const size = Math.min(8.5, two ? h * 0.42 : h * 0.62);
  const small = Math.min(6.8, size);
  const dates = bar.dates.find((d) => textWidth(d, small) <= room);
  const oneLine = bar.dates.map((d) => `${bar.name} · ${d}`).find((t) => textWidth(t, size, true) <= room);
  const plain = textWidth(bar.name, 6, true) <= room ? bar.name : bar.crop;
  const name = fitText(two ? plain : (oneLine ?? plain), room, size, 5, true);
  const twoLines = two && dates !== undefined;
  return (
    <g>
      {bar.segments.map((s) => (
        <rect key={s.stage} x={X0 + s.left * WIDTH} y={y + 1.5} width={s.width * WIDTH} height={h - 3} fill={FILL[s.stage]} fillOpacity={bar.planned ? 0.55 : 1} />
      ))}
      <rect x={left} y={y + 1.5} width={(bar.right - bar.left) * WIDTH} height={h - 3} fill="none" stroke={INK.green} strokeWidth={0.6} strokeDasharray={bar.planned ? "3 2" : undefined} />
      <T x={left + 3} y={y + (twoLines ? h * 0.44 : h / 2 + size * 0.35)} size={name.size} bold>{name.text}</T>
      {twoLines && <T x={left + 3} y={y + h * 0.8} size={small}>{dates}</T>}
    </g>
  );
}

function CalendarPageDrawing({ page, year }: { page: CalendarPage; year: number }) {
  const win = timelineWindow(year, 1, 12);
  const h = page.trackHeight;
  const heights = page.lanes.map((l) => l.tracks.length * h);
  const bottom = TOP + heights.reduce((a, b) => a + b, 0);
  const tops = heights.map((_, i) => TOP + heights.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <>
      {page.lanes.map((lane, i) => {
        const y = tops[i]!;
        const empty = lane.tracks.every((t) => t.length === 0);
        const label = fitText(lane.label, X0 - 36, 9, 6, true);
        return (
          <g key={`${lane.key}-${i}`}>
            {i % 2 === 0 && <rect x={30} y={y} width={PAGE_W - 60} height={heights[i]} fill="#F5F7F3" />}
            <T x={34} y={y + Math.min(heights[i]!, h) / 2 + 3} size={label.size} bold fill={empty ? "#888" : "#000"}>{label.text}</T>
          </g>
        );
      })}
      {win.months.map((m) => {
        const x = X0 + (m.offset / win.totalDays) * WIDTH;
        return (
          <g key={m.key}>
            <line x1={x} x2={x} y1={TOP - 16} y2={bottom} stroke="#C9C9C9" strokeWidth={0.5} />
            <T x={x + ((m.days / win.totalDays) * WIDTH) / 2} y={TOP - 5} size={9} bold anchor="middle">{m.label}</T>
          </g>
        );
      })}
      {page.lanes.map((lane, i) => (
        <g key={`${lane.key}-${i}`}>
          {lane.tracks.map((track, t) => track.map((bar) => <Bar key={bar.id} bar={bar} y={tops[i]! + t * h} h={h} />))}
          <line x1={30} x2={PAGE_W - 30} y1={tops[i]! + heights[i]!} y2={tops[i]! + heights[i]!} stroke="#C9C9C9" strokeWidth={0.5} />
        </g>
      ))}
      <line x1={30} x2={PAGE_W - 30} y1={TOP} y2={TOP} stroke={INK.green} />
    </>
  );
}

function KeyText({ x, y, label, meaning }: { x: number; y: number; label: string; meaning: string }) {
  return (
    <text x={x} y={y} fontSize={8.5}>
      <tspan fontWeight={700}>{label}</tspan>
      <tspan dx={5} fill={INK.grey}>{meaning}</tspan>
    </text>
  );
}

/** The colour key at the top of every sheet: two columns of stages, then what a dashed bar and "est." mean. */
function Legend() {
  const columns = [30, 262, 510];
  return (
    <g>
      {STAGE_ORDER.map((stage, i) => {
        const x = columns[Math.floor(i / 2)]!;
        const y = 62 + (i % 2) * 12;
        return (
          <g key={stage}>
            <rect x={x} y={y} width={18} height={9} fill={FILL[stage]} stroke={INK.green} strokeWidth={0.5} />
            <KeyText x={x + 23} y={y + 8} label={STAGE_META[stage].label} meaning={STAGE_META[stage].meaning} />
          </g>
        );
      })}
      <rect x={columns[2]} y={62} width={18} height={9} fill="#fff" stroke={INK.green} strokeWidth={0.6} strokeDasharray="3 2" />
      <KeyText x={columns[2]! + 23} y={70} label="Pale, dashed outline" meaning="planned, not sown yet" />
      <KeyText x={columns[2]! + 23} y={82} label="est." meaning="estimated dates" />
    </g>
  );
}

/** The planting calendar for one year, one page per quadrant and one for the rest. */
export function CalendarSheets({ pages, year, asOf }: { pages: CalendarPage[]; year: number; asOf: string }) {
  return pages.map((page, i) => (
    <Sheet
      key={page.key}
      title={`Planting calendar ${year} — ${page.title}`}
      subtitle="Every row, January to December"
      page={`${i + 1} of ${pages.length}`}
      footer={`Press Farm · Planting calendar ${year} · as of ${asOf}`}
    >
      <Legend />
      <CalendarPageDrawing page={page} year={year} />
    </Sheet>
  ));
}
