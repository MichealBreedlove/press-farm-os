import type { ReactNode } from "react";
import { overviewLines, type MapQuadrant } from "@/lib/meeting/farm-map";
import { WIDE_ROWS } from "@/lib/planting-calendar";
import { fitText } from "@/lib/meeting/text";
import { INK, PAGE_W, Sheet, T } from "./Sheet";

/** Where each quadrant is and how it is described (layout approved by Micheal, 2026-12-11). */
const PLACE: Record<number, { where: string; shade: string; fill: string; x: number; y: number }> = {
  1: { where: "front-left", shade: "about 40% shade", fill: "#D9E8CF", x: 84, y: 316 },
  2: { where: "front-right", shade: "about 40% shade", fill: "#E9E2C6", x: 359, y: 316 },
  3: { where: "back-left · shadiest", shade: "about 50% shade", fill: "#D3DEE8", x: 84, y: 152 },
  4: { where: "back-right · sunniest", shade: "about 20% shade", fill: "#F0D9CC", x: 359, y: 152 },
};
const QW = 235;
const QH = 134;
const LANDMARK = "#E3C567";

/** Around and between the quadrants: x, y, width, height. */
const WALKWAYS = [
  [58, 152, 22, 298],
  [324, 152, 30, 298],
  [598, 152, 22, 298],
  [58, 128, 562, 20],
  [58, 291, 562, 20],
  [58, 454, 562, 22],
] as const;

/** ", row 5 wider" for a quadrant with an extra-wide row. */
function wideRowText(quadrant: number): string {
  const rows = Object.keys(WIDE_ROWS).flatMap((key) => (key.startsWith(`q${quadrant}:r`) ? [key.split(":r")[1]] : []));
  return rows.length > 0 ? `, row ${rows.join(" and ")} wider` : "";
}

function OverviewBox({ q }: { q: MapQuadrant }) {
  const at = PLACE[q.quadrant]!;
  const lines = overviewLines(q.lines);
  const half = Math.max(1, Math.ceil(lines.length / 2));
  const lead = Math.min(11.5, 88 / half);
  const size = Math.min(7.6, lead - 0.8);
  return (
    <g>
      <rect x={at.x} y={at.y} width={QW} height={QH} rx={8} fill={at.fill} stroke={INK.green} strokeWidth={1.5} />
      <T x={at.x + 10} y={at.y + 18} size={13} bold>{`QUADRANT ${q.quadrant}`}</T>
      <T x={at.x + 10} y={at.y + 29} size={7.5} fill="#666">{`${at.where}${q.rowFeet ? ` · rows ${q.rowFeet} ft` : ""} · row 1 nearest the front`}</T>
      {lines.map((line, i) => {
        const right = i >= half;
        const x = at.x + (right ? 126 : 8);
        const y = at.y + 44 + (right ? i - half : i) * lead;
        if (line.rows === null) {
          const t = fitText(`— ${line.text} —`, 104, Math.min(7.2, size), 5);
          return <T key={i} x={x} y={y} size={t.size} fill={INK.gold}>{t.text}</T>;
        }
        const t = fitText(line.text, right ? 78 : 89, size, 5);
        return (
          <g key={i}>
            <T x={x} y={y} size={size} bold>{line.rows}</T>
            <T x={x + 27} y={y} size={t.size}>{t.text}</T>
          </g>
        );
      })}
    </g>
  );
}

function Overview({ map }: { map: MapQuadrant[] }) {
  return (
    <g transform="translate(-3 -38) scale(1.109)">
      <rect x={30} y={104} width={660} height={400} fill="#F7F4EC" />
      <rect x={30} y={508} width={660} height={26} fill={INK.building} />
      <T x={360} y={525} size={11} bold anchor="middle">ENTRANCE — drive in from Tallent Lane (you are here)</T>
      <path d="M351 500 h18 l-9 -14 z" />
      {WALKWAYS.map(([x, y, w, h]) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} fill={INK.path} />)}
      {[[339, 141], [339, 468], [201, 304], [477, 304]].map(([x, y]) => <T key={`${x}-${y}`} x={x!} y={y!} size={8} anchor="middle" fill="#777">walkway</T>)}
      <T x={72} y={219} size={8} anchor="middle" fill="#777" up>walkway</T>
      <T x={342} y={383} size={8} anchor="middle" fill="#777" up>center walkway</T>
      <T x={612} y={219} size={8} anchor="middle" fill="#777" up>walkway</T>
      {map.filter((q) => PLACE[q.quadrant]).map((q) => <OverviewBox key={q.quadrant} q={q} />)}
      <rect x={624} y={402} width={60} height={44} rx={4} fill="#E6E6E6" stroke="#777" />
      <T x={654} y={422} size={7.4} bold anchor="middle">GREENHOUSE</T>
      <T x={654} y={434} size={7.5} anchor="middle">10 × 8 ft</T>
      {Array.from({ length: 9 }, (_, i) => <circle key={i} cx={46} cy={444 - i * 36} r={6} fill="#4F7942" />)}
      <T x={38} y={300} size={8} bold anchor="middle" fill={INK.green} up>tall conifer line</T>
      <T x={690} y={100} size={8.5} anchor="end">BACK of the farm</T>
      <T x={676} y={250} size={8.5} anchor="middle" up>Hill family house side</T>
    </g>
  );
}

function QuadrantTable({ q, heading }: { q: MapQuadrant; heading: string }) {
  const x = 130;
  const w = PAGE_W - 2 * x;
  const top = 80;
  const h = Math.min(23, 472 / (q.lines.length + 1));
  const size = Math.min(12, h * 0.6);
  const y = (i: number) => top + i * h;
  const text = (i: number) => y(i) + h / 2 + size * 0.36;
  const front = q.quadrant <= 2;
  const rows: ReactNode[] = q.lines.map((line, n) => {
    const i = n + 1;
    const mark = line.kind === "landmark";
    const t = fitText(mark ? line.label : line.text, w - (mark ? 16 : 76), size, 6);
    return (
      <g key={n}>
        <rect x={x} y={y(i)} width={w} height={h} fill={mark ? LANDMARK : i % 2 ? "#fff" : INK.paleGreen} stroke="#BBB" strokeWidth={0.5} />
        {!mark && <T x={x + 8} y={text(i)} size={size} bold>{String(line.row)}</T>}
        <T x={x + (mark ? 8 : 68)} y={text(i)} size={t.size}>{t.text}</T>
      </g>
    );
  });
  return (
    <>
      <T x={x} y={top - 6} size={8} fill={INK.grey}>{front ? "▲ toward Quadrants 3 / 4 (back)" : "▲ back of the farm"}</T>
      <rect x={x} y={top} width={w} height={h} fill={INK.green} />
      <T x={x + 8} y={text(0)} size={size} bold fill="#fff">Row</T>
      <T x={x + 68} y={text(0)} size={size} bold fill="#fff">{heading}</T>
      {rows}
      <T x={x} y={y(q.lines.length + 1) + 12} size={8} fill={INK.grey}>{front ? "▼ toward the entrance" : "▼ toward Quadrants 1 / 2 and the entrance"}</T>
    </>
  );
}

/** The farm map: an overview, then one page per quadrant. `planFor` is the day a map of the plan shows ("Jul 20, 2027"). */
export function FarmMapSheets({ map, asOf, planFor }: { map: MapQuadrant[]; asOf: string; planFor?: string }) {
  const pages = map.length + 1;
  const footer = `Press Farm · 22 Tallent Lane, Yountville · Farm map · as of ${asOf}`;
  return (
    <>
      <Sheet title={planFor ? `Farm map — plan for ${planFor}` : "Farm map — overview"} subtitle="How to find your way around the four quadrants" page={`1 of ${pages}`} footer={footer}>
        <Overview map={map} />
      </Sheet>
      {map.map((q, i) => {
        const at = PLACE[q.quadrant];
        const facts = [`${q.rows} rows`, q.rowFeet && `${q.rowFeet} ft long, 30 in wide${wideRowText(q.quadrant)}`, at?.shade, `row 1 is nearest ${q.quadrant <= 2 ? "the entrance" : `Quadrant ${q.quadrant - 2}`}`];
        return (
          <Sheet
            key={q.quadrant}
            title={`Quadrant ${q.quadrant}${at ? ` — ${at.where.split(" · ")[0]}` : ""}${planFor ? ` · ${planFor}` : ""}`}
            subtitle={facts.filter(Boolean).join(" · ")}
            page={`${i + 2} of ${pages}`}
            footer={footer}
          >
            <QuadrantTable q={q} heading={planFor ? `Planned to be in the ground on ${planFor}` : "What’s in the ground now"} />
          </Sheet>
        );
      })}
    </>
  );
}
