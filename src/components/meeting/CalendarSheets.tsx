import { STAGE_META, STAGE_ORDER, timelineWindow, YIELD_WARNING, type StageKey } from "@/lib/planting-calendar";
import { LABEL_WIDTH, TRACK_WIDTH, type CalendarPage, type SheetBar } from "@/lib/meeting/calendar-sheet";
import { fitText, textWidth } from "@/lib/meeting/text";
import { INK, PAGE_W, Sheet, T } from "./Sheet";

const FILL: Record<StageKey, string> = { tray: "#A9C6E3", growing: "#BFDDB4", harvest: "#F3C04B", holding: "#D6D6D6" };
const X0 = LABEL_WIDTH + 36;
const WIDTH = TRACK_WIDTH;
const TOP = 116;

/** What is written on a bar, line by line: the crop with its yield, then the dates. */
function barWords(bar: SheetBar, room: number, h: number): { size: number; lines: { text: string; bold: boolean; size: number; after?: string }[] } {
  const two = h >= 20;
  const size = Math.min(8.5, two ? h * 0.42 : h * 0.62);
  const small = Math.min(6.8, size);
  const fits = (text: string, s = small, bold = false) => textWidth(text, s, bold) <= room;
  const plain = fits(bar.name, 6, true) ? bar.name : bar.crop;
  if (!two) {
    const texts = [...bar.yields.flatMap((y) => bar.dates.map((d) => `${bar.name} · ${y} · ${d}`)), ...bar.yields.map((y) => `${bar.name} · ${y}`), ...bar.dates.map((d) => `${bar.name} · ${d}`)];
    const name = fitText(texts.find((t) => fits(t, size, true)) ?? plain, room, size, 5, true);
    return { size, lines: [{ ...name, bold: true }] };
  }

  const name = fitText(plain, room, size, 5, true);
  const nameWidth = textWidth(name.text, name.size, true);
  const dates = bar.dates.find((d) => fits(d));
  const second = dates ? [{ text: dates, bold: false, size: small }] : [];
  const beside = bar.yields.find((y) => nameWidth + 6 + textWidth(y, small, true) <= room);
  if (beside) return { size, lines: [{ ...name, bold: true, after: beside }, ...second] };
  const joined = bar.yields.flatMap((y) => bar.dates.map((d) => `${y} · ${d}`)).find((t) => fits(t));
  if (joined) return { size, lines: [{ ...name, bold: true }, { text: joined, bold: false, size: small }] };

  // A short bar: the crop, its yield and its dates each on a line, in smaller type.
  const tiny = Math.min(6.2, (h - 3) / 3.1);
  const own = bar.yields.find((y) => fits(y, tiny, true));
  if (!own) return { size, lines: [{ ...name, bold: true }, ...second] };
  const shortDates = bar.dates.find((d) => fits(d, tiny));
  return {
    size,
    lines: [
      { ...fitText(plain, room, tiny + 0.4, 5, true), bold: true },
      { text: own, bold: true, size: tiny },
      ...(shortDates ? [{ text: shortDates, bold: false, size: tiny }] : []),
    ],
  };
}

function Bar({ bar, y, h }: { bar: SheetBar; y: number; h: number }) {
  const left = X0 + bar.left * WIDTH;
  const words = bar.words ?? bar.left;
  // The words may run past a short bar, up to the next one on the line.
  const room = (bar.room - words) * WIDTH - 6;
  const { size, lines } = barWords(bar, room, h);
  const at = lines.length === 3 ? [0.33, 0.61, 0.88] : lines.length === 2 ? [0.44, 0.8] : [0.5 + (size * 0.35) / h];
  return (
    <g>
      {bar.segments.map((s) => (
        <rect key={`${s.stage}-${s.left}`} x={X0 + s.left * WIDTH} y={y + 1.5} width={s.width * WIDTH} height={h - 3} fill={FILL[s.stage]} fillOpacity={bar.planned ? 0.55 : 1} />
      ))}
      <rect x={left} y={y + 1.5} width={(bar.right - bar.left) * WIDTH} height={h - 3} fill="none" stroke={INK.green} strokeWidth={0.6} strokeDasharray={bar.planned ? "3 2" : undefined} />
      {lines.map((line, i) => (
        <text key={i} x={X0 + words * WIDTH + 3} y={y + h * at[i]!} fontSize={line.size} fontWeight={line.bold ? 700 : 400}>
          {line.text}
          {line.after && <tspan dx={6} fontSize={Math.min(6.8, size)} fill={INK.green}>{line.after}</tspan>}
        </text>
      ))}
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
        const label = fitText(lane.label, LABEL_WIDTH, 9, 6, true);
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

/** The key on the greenhouse page, where the bars are trays and pots. */
function StartsLegend() {
  return (
    <g>
      <rect x={30} y={62} width={18} height={9} fill={FILL.tray} stroke={INK.green} strokeWidth={0.5} />
      <KeyText x={53} y={70} label="In trays" meaning="from the day it is sown" />
      <rect x={30} y={74} width={18} height={9} fill={FILL.growing} stroke={INK.green} strokeWidth={0.5} />
      <KeyText x={53} y={82} label="In pots" meaning="moved up from the trays" />
      <rect x={262} y={62} width={18} height={9} fill="#fff" stroke={INK.green} strokeWidth={0.6} strokeDasharray="3 2" />
      <KeyText x={285} y={70} label="Pale, dashed outline" meaning="planned, not sown yet" />
      <KeyText x={262} y={82} label="sow 68" meaning="seeds to start, extra included, because not every seed comes up" />
      <KeyText x={30} y={96} label="A bar ends the day the crop is planted out." meaning="Dates follow the planting calendar." />
    </g>
  );
}

/** The colour key at the top of every sheet: two columns of stages, then what a dashed bar and "est." mean. */
function Legend({ boxes }: { boxes: boolean }) {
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
      <KeyText x={columns[2]! + 23} y={70} label="Pale, dashed outline" meaning={boxes ? "planned, not in the box yet" : "planned, not sown yet"} />
      {boxes ? (
        <KeyText x={30} y={96} label="Two crops in a box at once are on two lines." meaning="A perennial is gold in the months it can be picked." />
      ) : (
        <>
          <KeyText x={columns[2]! + 23} y={82} label="est." meaning="estimated dates" />
          <KeyText x={30} y={96} label="≈ means the yield expected from that row." meaning={YIELD_WARNING} />
        </>
      )}
    </g>
  );
}

/** The planting calendar for one year, one page per quadrant, the greenhouse starts, one for the rest, then the planter boxes. */
export function CalendarSheets({ pages, year, asOf }: { pages: CalendarPage[]; year: number; asOf: string }) {
  return pages.map((page, i) => (
    <Sheet
      key={page.key}
      title={`Planting calendar ${year} — ${page.title}`}
      subtitle={page.starts ? "When to start each crop, January to December" : page.boxes ? "Every planter box, January to December" : "Every row, January to December"}
      page={`${i + 1} of ${pages.length}`}
      footer={`Press Farm · Planting calendar ${year} · as of ${asOf}`}
    >
      {page.starts ? <StartsLegend /> : <Legend boxes={page.boxes} />}
      <CalendarPageDrawing page={page} year={year} />
    </Sheet>
  ));
}
