import type { MapBox, PlanterMap } from "@/lib/meeting/planter-map";
import { fitText, wrapText } from "@/lib/meeting/text";
import { INK, PAGE_W, Sheet, T } from "./Sheet";

/** Drawn the way Micheal approved it on 2026-12-11: each box where it stands, with the plant names written in it. */

const PERENNIAL = "#CFE3C8";
const SEASONAL = "#F5E3A8";
const FENCE_TOP = 112;
const TANK_H = 170;

function Box({ box, x, y, w, h }: { box: MapBox; x: number; y: number; w: number; h: number }) {
  const empty = box.crops.length === 0;
  return (
    <rect x={x} y={y} width={w} height={h} fill={empty ? "#fff" : box.perennial ? PERENNIAL : SEASONAL} stroke={INK.green} strokeDasharray={empty ? "3 2" : undefined} />
  );
}

function Key({ y }: { y: number }) {
  const sample = (crops: string[], perennial: boolean): MapBox => ({ name: "", feet: 0, crops, perennial });
  const items: [MapBox, string][] = [
    [sample(["x"], true), "Has a perennial (stays all year)"],
    [sample(["x"], false), "Seasonal / annual"],
    [sample([], false), "Empty"],
  ];
  return (
    <>
      <T x={30} y={y} size={9} bold>KEY</T>
      {items.map(([box, label], i) => (
        <g key={label}>
          <Box box={box} x={70 + i * 185} y={y - 8} w={14} h={10} />
          <T x={90 + i * 185} y={y} size={8.5}>{label}</T>
        </g>
      ))}
    </>
  );
}

/** Left edges of things laid side by side with a gap between them. */
function leftEdges(widths: number[], start: number, gap: number): number[] {
  return widths.map((_, i) => start + widths.slice(0, i).reduce((s, w) => s + w + gap, 0));
}

/** Tall tanks side by side, the crops written upward, the tank number underneath. */
function Tanks({ boxes, x: start, scale }: { boxes: MapBox[]; x: number; scale: number }) {
  const lefts = leftEdges(boxes.map((b) => b.feet * scale), start, 2);
  return (
    <>
      {boxes.map((box, n) => {
        const w = box.feet * scale;
        const left = lefts[n]!;
        const lines = box.crops.length > 0 ? box.crops : ["Empty"];
        const max = Math.min(9.5, (w - 2) / (lines.length * 1.15));
        const size = Math.min(...lines.map((l) => fitText(l, TANK_H - 10, max, 5, true).size));
        const middle = left + w / 2;
        return (
          <g key={box.name}>
            <Box box={box} x={left} y={FENCE_TOP} w={w} h={TANK_H} />
            {lines.map((line, i) => (
              <T
                key={line}
                x={middle + (i - (lines.length - 1) / 2) * size * 1.15 + size * 0.35}
                y={FENCE_TOP + TANK_H / 2}
                size={size}
                bold={box.crops.length > 0}
                fill={box.crops.length > 0 ? "#000" : INK.grey}
                anchor="middle"
                up
              >
                {fitText(line, TANK_H - 10, size, 5, true).text}
              </T>
            ))}
            <T x={middle} y={FENCE_TOP + TANK_H + 12} size={8.5} bold anchor="middle">{box.name.replace("ST", "")}</T>
          </g>
        );
      })}
    </>
  );
}

const width = (boxes: MapBox[], scale: number) => boxes.reduce((s, b) => s + b.feet * scale + 2, 0) - 2;
const range = (boxes: MapBox[]) => (boxes.length > 0 ? `${boxes[0]!.name} – ${boxes[boxes.length - 1]!.name}` : "none");

function BackGarden({ map }: { map: PlanterMap }) {
  const walk = 40;
  const x0 = 30;
  const x1 = 515;
  const count = map.west.length + map.east.length;
  const feet = [...map.west, ...map.east].reduce((s, b) => s + b.feet, 0);
  const scale = (x1 - x0 - walk - 2 * (count - 2)) / Math.max(1, feet);
  const westEnd = x0 + width(map.west, scale);
  const eastStart = westEnd + walk;
  const drive = 432;
  const con = { x: 668, w: PAGE_W - 30 - 668 };
  const grapeY = [119, 219, 296, 350];
  return (
    <>
      <T x={(x0 + westEnd) / 2} y={100} size={10} bold anchor="middle">{`WEST FENCE · ${range(map.west)}`}</T>
      <T x={(eastStart + x1) / 2} y={100} size={10} bold anchor="middle">{`EAST FENCE · ${range(map.east)}`}</T>
      <line x1={x0} x2={x1} y1={FENCE_TOP - 4} y2={FENCE_TOP - 4} stroke="#5A4632" strokeWidth={3} />
      <Tanks boxes={map.west} x={x0} scale={scale} />
      <Tanks boxes={map.east} x={eastStart} scale={scale} />

      <rect x={westEnd} y={FENCE_TOP} width={walk} height={drive - FENCE_TOP} fill={INK.path} />
      <circle cx={westEnd + walk / 2} cy={FENCE_TOP + 110} r={7} fill="#9A9A9A" />
      <circle cx={westEnd + walk / 2} cy={FENCE_TOP + 150} r={7} fill="#9A9A9A" />
      <T x={westEnd + walk / 2 + 3} y={352} size={8} bold anchor="middle" fill={INK.grey} up>WALKWAY (manhole covers)</T>
      <rect x={x0} y={322} width={westEnd - x0} height={102} fill="#EEF3E4" />
      <rect x={eastStart} y={322} width={x1 - eastStart} height={102} fill="#EEF3E4" />
      <T x={(eastStart + x1) / 2} y={376} size={9} anchor="middle" fill={INK.grey}>wildflower / pollinator field</T>
      <rect x={x0} y={drive} width={610} height={30} fill={INK.path} />
      <T x={335} y={drive + 19} size={10} bold anchor="middle">SERVICE DRIVE</T>
      <rect x={x0} y={470} width={610} height={40} fill={INK.building} />
      <T x={335} y={495} size={13} bold anchor="middle">PRESS RESTAURANT</T>

      {([["GREENHOUSE", 112, 70], ["CON-X 1", 202, 110], ["CON-X 2", 326, 100]] as const).map(([label, y, h]) => (
        <g key={label}>
          <rect x={con.x} y={y} width={con.w} height={h} fill={INK.building} stroke={INK.grey} />
          <T x={con.x + con.w / 2} y={y + h / 2 + 4} size={10} bold anchor="middle">{label}</T>
        </g>
      ))}
      <T x={con.x + con.w / 2} y={194} size={7} anchor="middle" fill={INK.grey}>doors face the grapes</T>
      <T x={594} y={100} size={9} bold anchor="middle">GRAPE TANKS G1–G4</T>
      <T x={594} y={110} size={7.5} anchor="middle" fill={INK.grey}>west face of the Con-X</T>
      {map.grapes.map((box) => {
        const y = grapeY[Number(box.name.slice(1)) - 1]!;
        return (
          <g key={box.name}>
            <Box box={box} x={532} y={y} w={124} h={48} />
            <T x={537} y={y + 13} size={10} bold>{box.name}</T>
            {(box.crops.length > 0 ? box.crops : ["Empty"]).slice(0, 3).map((crop, i, all) => {
              const step = all.length > 2 ? 9 : 12;
              const t = fitText(i === 0 ? crop : `+ ${crop}`, 114, 8, 5.5, i === 0);
              return <T key={crop} x={537} y={y + 26 + i * step} size={t.size} bold={i === 0}>{t.text}</T>;
            })}
          </g>
        );
      })}
      <Key y={542} />
      <T x={30} y={558} size={7.5} fill={INK.grey}>
        The number under each tank is its tank number, counting up from the far left. Narrow tanks are 4 ft, wide tanks 6 ft. Drawn as a guide, not to exact scale.
      </T>
    </>
  );
}

const DRAWN: Record<number, { units: number; label: string }> = { 2.5: { units: 4.2, label: "square" }, 12: { units: 8, label: "long 12 ft" }, 6: { units: 6, label: "half 6 ft" } };
const drawn = (b: MapBox) => DRAWN[b.feet] ?? { units: 6, label: `${b.feet} ft` };
/** The walkway crosses the run between U7 and U8. */
const AFTER_WALKWAY = "U8";
/** The run with the walkway as a step of its own (null). */
const withWalkway = (boxes: MapBox[]): (MapBox | null)[] => boxes.flatMap((b) => (b.name === AFTER_WALKWAY ? [null, b] : [b]));

function UnderstudyRow({ boxes, y, first }: { boxes: MapBox[]; y: number; first: boolean }) {
  const h = 92;
  const gap = 5;
  const steps = withWalkway(boxes);
  const units = steps.map((b) => (b ? drawn(b).units : 2.2));
  const lead = first ? 4.2 : 0;
  const scale = (PAGE_W - 60 - gap * (steps.length - 1 + Number(first))) / (units.reduce((s, u) => s + u, 0) + lead);
  const widths = units.map((u) => u * scale);
  const lefts = leftEdges(widths, first ? 30 + lead * scale + gap : 30, gap);
  const start = first ? { left: 30, w: lead * scale } : null;
  return (
    <>
      {start && (
        <g>
          <ellipse cx={start.left + start.w / 2} cy={y + h / 2} rx={start.w / 2} ry={h / 2 - 8} fill="#D9E8CF" stroke={INK.green} />
          <T x={start.left + start.w / 2} y={y + 40} size={8.5} bold anchor="middle">Rose</T>
          <T x={start.left + start.w / 2} y={y + 51} size={8.5} bold anchor="middle">geranium</T>
          <T x={start.left + start.w / 2} y={y + 62} size={6} anchor="middle">in the ground</T>
        </g>
      )}
      {steps.map((box, n) => {
        const left = lefts[n]!;
        const w = widths[n]!;
        if (!box) {
          return (
            <g key="walkway">
              <rect x={left} y={y} width={w} height={h} fill={INK.path} />
              <T x={left + w / 2 + 3} y={y + h / 2} size={8} bold anchor="middle" fill={INK.grey} up>WALKWAY</T>
            </g>
          );
        }
        const lines = box.crops.flatMap((c, i) => wrapText(i === 0 ? c : `+ ${c}`, w - 6, 9, true));
        const shown = lines.length > 0 ? lines : ["Empty"];
        const line = Math.min(11, 58 / shown.length);
        return (
          <g key={box.name}>
            <Box box={box} x={left} y={y} w={w} h={h} />
            <T x={left + w / 2} y={y + 15} size={11} bold anchor="middle">{box.name}</T>
            {shown.map((words, i) => {
              const t = fitText(words, w - 6, Math.min(9, line - 1), 5, true);
              return (
                <T key={i} x={left + w / 2} y={y + 52 + (i - (shown.length - 1) / 2) * line} size={t.size} bold={lines.length > 0} fill={lines.length > 0 ? "#000" : INK.grey} anchor="middle">
                  {t.text}
                </T>
              );
            })}
            <T x={left + w / 2} y={y + h - 4} size={6.5} anchor="middle" fill={INK.grey}>{drawn(box).label}</T>
          </g>
        );
      })}
    </>
  );
}

function Understudy({ boxes }: { boxes: MapBox[] }) {
  const gap = 1.5;
  const scale = (PAGE_W - 60 - gap * (boxes.length + 1)) / (boxes.reduce((s, b) => s + b.feet, 0) + 6);
  const steps = withWalkway(boxes);
  const widths = steps.map((b) => (b ? b.feet : 3) * scale);
  const lefts = leftEdges(widths, 30 + 3 * scale + gap, gap);
  const rows = [boxes.slice(0, 8), boxes.slice(8, 16), boxes.slice(16)].filter((r) => r.length > 0);
  return (
    <>
      <T x={30} y={80} size={9} bold>THE WHOLE RUN IN ONE LINE (start at the rose geranium →)</T>
      <circle cx={36} cy={99} r={6} fill="#D9E8CF" stroke={INK.green} strokeWidth={0.5} />
      {steps.map((box, n) => {
        const left = lefts[n]!;
        const w = widths[n]!;
        if (!box) return <rect key="walkway" x={left} y={90} width={w} height={18} fill={INK.path} />;
        return (
          <g key={box.name}>
            <Box box={box} x={left} y={90} w={w} h={18} />
            <T x={left + w / 2} y={102} size={w < 20 ? 6.5 : 7.5} bold anchor="middle">{box.name.slice(1)}</T>
          </g>
        );
      })}
      {rows.map((row, i) => {
        const y = 153 + i * 130;
        return (
          <g key={i}>
            <T x={30} y={y - 8} size={9.5} bold>
              {i === 0 ? `START: rose geranium (in the ground), then ${range(row)}` : `CONTINUES: ${range(row)}${i === rows.length - 1 ? " (end of the run)" : ""}`}
            </T>
            <UnderstudyRow boxes={row} y={y} first={i === 0} />
          </g>
        );
      })}
      <Key y={542} />
      <T x={30} y={558} size={7.5} fill={INK.grey}>Square boxes are 2′6″ × 2′6″, long boxes 2′6″ × 12′, half length 6′. The rows above are one continuous line of boxes.</T>
    </>
  );
}

export function PlanterSheets({ map, asOf }: { map: PlanterMap; asOf: string }) {
  const footer = `Press Farm · Planter boxes · as of ${asOf}`;
  const other = map.other.map((b) => `${b.name}: ${b.crops.join(" + ") || "empty"}`).join(" · ");
  const note = other ? fitText(`Not on the drawing yet: ${other}`, PAGE_W - 60, 7.5, 5) : null;
  return (
    <>
      <Sheet title="Planter boxes — PRESS back garden" subtitle="587 St. Helena Hwy · stock tanks along the back fences and grape tanks on the Con-X" page="1 of 2" footer={footer}>
        <BackGarden map={map} />
        {note && <T x={30} y={572} size={note.size}>{note.text}</T>}
      </Sheet>
      <Sheet
        title="Planter boxes — Understudy"
        subtitle={`${map.understudy.length} wooden boxes on the far side of PRESS by the parking lot · start at the rose geranium and walk the line`}
        page="2 of 2"
        footer={footer}
      >
        <Understudy boxes={map.understudy} />
      </Sheet>
    </>
  );
}
