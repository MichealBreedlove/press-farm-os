"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { STAGE_META, barDateLabels, dayFraction, frostSpans, moveText, spanGeometry, weekTicks } from "@/lib/planting-calendar";
import type { DateSpan, FrostDates, StageSegment, SupplyGap, TimelineWindow } from "@/lib/planting-calendar";
import { textWidth } from "@/lib/meeting/text";
import { addDaysISO, cn } from "@/lib/utils";
import { shortDate, slashDate } from "./format";
import { useBarDrag } from "./useBarDrag";

export interface TimelineBar {
  id: string;
  label: string;
  /** About what it should bring in ("≈ 600 radishes"), beside its name, or under the dates when the bar is short. */
  yieldText?: string;
  /** Spoken / hover description: crop, place, dates. */
  title: string;
  segments: StageSegment[];
  span: DateSpan;
  track: number;
  /** Amber outline — shares a row with a different crop. */
  warn?: boolean;
  /** Not sown yet: drawn pale with a dashed outline, as on the printed sheets. */
  planned?: boolean;
  /** Pulled out: drawn faded. */
  faded?: boolean;
  /** Nothing says when it ends, so the bar's end is a drawing default and gets no date. */
  openEnd?: boolean;
  /** The most days later the bar may be dragged; null / absent = it cannot be moved. */
  latestMove?: number | null;
  /** On a thin lane, the day its words begin at. */
  wordsFrom?: string;
  /** What its first day is — "Sow", "Sown", "Transplant" — for the label shown while dragging. */
  startWord?: string;
}

export interface TimelineLane {
  key: string;
  label: string;
  sub?: string;
  subTone?: "warn" | "good";
  /** Field row number(s) this lane stands for — lets the caller fold empty rows together. */
  rows?: { quadrant: number; from: number; to: number };
  bars: TimelineBar[];
  trackCount: number;
  gaps?: SupplyGap[];
  /** Thin bars with one line of words each and nothing printed under them. */
  thin?: boolean;
  /** Makes the label a button (e.g. "add a planting in this row"). */
  onLabelClick?: () => void;
  labelHint?: string;
}

export interface TimelineGroup {
  key: string;
  label: string;
  meta?: string;
  /** How full the group's rows are along the window: a strip under the ruler, darker = fuller. */
  fill?: { left: number; width: number; share: number }[];
  lanes: TimelineLane[];
}

const BAR_HEIGHT = 20;
/** The line of dates printed under each bar. */
const DATE_LINE = 11;
/** The line under the dates, for a yield that does not fit beside the name: about what the planting should bring in. */
const YIELD_LINE = 13;
const TRACK_HEIGHT = BAR_HEIGHT + DATE_LINE + YIELD_LINE + 5;
const LANE_PADDING = 8;
/** A lane with nothing on it stays this short, so folded empty rows don't stretch the page. */
const EMPTY_LANE_HEIGHT = 34;
/** The scrolling part never gets narrower than this, so a month stays readable on a phone. */
export const TRACK_MIN_WIDTH = 720;
/** One line of a thin lane, and the bar on it. */
const THIN_TRACK = 20;
const THIN_BAR = 16;
/** Room the words of a thin bar need, in pixels, padding included. */
export const thinWordsWidth = (words: string) => textWidth(words, 10) + 12;
/** Room one "11/26" needs (about 23px at this size, plus a gap), as a share of the narrowest track. */
const DATE_LABEL_WIDTH = 26 / TRACK_MIN_WIDTH;

/** The same bar `days` later. */
function movedBar(bar: TimelineBar, days: number): TimelineBar {
  const move = <T extends DateSpan>(s: T): T => ({ ...s, start: addDaysISO(s.start, days), end: addDaysISO(s.end, days) });
  return { ...bar, span: move(bar.span), segments: bar.segments.map(move) };
}

function pct(fraction: number): string {
  return `${(fraction * 100).toFixed(3)}%`;
}

/**
 * A scrolling Gantt: lanes down the side (field rows, or crops), months and
 * week numbers across. Each planting is one bar in up to four stage colours,
 * with the date each stage starts printed under it. The frost season sits
 * behind as a pale band. Shared by the Rows and Crops views. The label
 * column stays put while the months scroll sideways, and each group repeats
 * the ruler so a long list never loses its bearings.
 *
 * With `onBarMove` a bar can be dragged to other dates: straight away with a
 * mouse, after a short hold with a finger (`useBarDrag`). A planting drawn in
 * several rows moves in all of them. A plain click or tap still opens it.
 */
export function PlantingTimeline({
  groups,
  window: win,
  todayIso,
  labelWidth,
  frost,
  onBarClick,
  onBarMove,
  moveLocked = false,
}: {
  groups: TimelineGroup[];
  window: TimelineWindow;
  todayIso: string;
  labelWidth: number;
  frost: FrostDates;
  onBarClick: (id: string) => void;
  onBarMove?: (id: string, days: number) => void;
  /** True while a move is being saved: bars stay put until it is. */
  moveLocked?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const { drag, scrollRef, bubbleRef, press, takeClick } = useBarDrag({ window: win, labelWidth, onMove: onBarMove });
  const today = dayFraction(todayIso, win);
  // Every week fits under six months; under twelve, every other one; under eighteen, every fourth.
  const weeks = useMemo(() => weekTicks(win, win.months.length > 12 ? 4 : win.months.length > 6 ? 2 : 1), [win]);
  const frostBands = useMemo(
    () => frostSpans(win, frost).flatMap((span) => spanGeometry(span, win) ?? []),
    [win, frost],
  );
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const frostLayer = frostBands.map((g) => (
    <span
      key={g.left}
      aria-hidden="true"
      className="absolute inset-y-0 bg-pf-master-blue/[0.07] border-x border-dashed border-pf-master-blue/25 pointer-events-none"
      style={{ left: pct(g.left), width: pct(g.width) }}
    />
  ));

  return (
    <div>
      <div ref={scrollRef} className="overflow-x-auto overscroll-x-contain">
        <div style={{ minWidth: labelWidth + TRACK_MIN_WIDTH }}>
          {groups.map((group) => {
            const isCollapsed = collapsed.has(group.key);
            return (
              <section key={group.key} aria-label={group.label}>
                {/* Group header doubles as the month + week ruler */}
                <div className="flex border-b border-farm-dark/10 bg-farm-cream">
                  <button
                    type="button"
                    onClick={() => toggle(group.key)}
                    aria-expanded={!isCollapsed}
                    className="sticky left-0 z-20 bg-farm-cream flex-shrink-0 min-h-[44px] px-2 flex items-center gap-1 text-left border-r border-farm-dark/10"
                    style={{ width: labelWidth }}
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-farm-muted flex-shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-farm-muted flex-shrink-0" />
                    )}
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-farm-dark truncate">{group.label}</span>
                      {group.meta && <span className="block text-[10px] text-farm-muted truncate">{group.meta}</span>}
                    </span>
                  </button>
                  <div className="relative flex-1 flex flex-col">
                    {frostLayer}
                    <div className="relative flex-1 flex">
                      {win.months.map((m, i) => (
                        <div
                          key={m.key}
                          className="border-l border-farm-dark/10 text-[10px] font-medium text-farm-muted text-center self-stretch flex items-center justify-center"
                          style={{ width: pct(m.days / win.totalDays) }}
                        >
                          {m.label}
                          {(i === 0 || m.month === 1) && <span className="ml-1 text-farm-muted/70">’{String(m.year).slice(2)}</span>}
                        </div>
                      ))}
                    </div>
                    {group.fill && (
                      <div className="relative h-1.5 bg-farm-dark/[0.04]" aria-hidden="true">
                        {group.fill.map((f) => (
                          <span
                            key={f.left}
                            className="absolute inset-y-0 bg-farm-green"
                            style={{ left: pct(f.left), width: pct(f.width), opacity: 0.15 + 0.75 * f.share }}
                          />
                        ))}
                      </div>
                    )}
                    <div className="relative h-3.5" aria-hidden="true">
                      {weeks.map((w, i) => (
                        <span
                          key={w.date}
                          className="absolute top-0 text-[9px] leading-[14px] tabular-nums text-farm-muted/80 border-l border-farm-dark/10 pl-0.5"
                          style={{ left: pct(w.at) }}
                        >
                          {i === 0 ? `W${w.week}` : w.week}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {!isCollapsed &&
                  group.lanes.map((lane) => {
                    const height =
                      lane.bars.length > 0
                        ? lane.trackCount * (lane.thin ? THIN_TRACK : TRACK_HEIGHT) + LANE_PADDING
                        : EMPTY_LANE_HEIGHT;
                    const labelInner = (
                      <>
                        <span className="block text-[11px] font-medium text-farm-dark truncate">{lane.label}</span>
                        {lane.sub && (
                          <span
                            className={cn(
                              "block text-[10px] truncate",
                              lane.subTone === "warn" ? "text-red-700" : lane.subTone === "good" ? "text-farm-green" : "text-farm-muted",
                            )}
                          >
                            {lane.sub}
                          </span>
                        )}
                      </>
                    );
                    return (
                      <div key={lane.key} className="flex border-b border-farm-dark/5">
                        {lane.onLabelClick ? (
                          <button
                            type="button"
                            onClick={lane.onLabelClick}
                            aria-label={lane.labelHint ?? lane.label}
                            title={lane.labelHint}
                            className="group sticky left-0 z-10 bg-white flex-shrink-0 px-2 text-left border-r border-farm-dark/10 flex items-center justify-between gap-1 hover:bg-farm-cream/60"
                            style={{ width: labelWidth, minHeight: height }}
                          >
                            <span className="min-w-0">{labelInner}</span>
                            <Plus className="w-3 h-3 text-farm-muted/50 flex-shrink-0 group-hover:text-farm-green" />
                          </button>
                        ) : (
                          <div
                            className={cn(
                              "sticky left-0 z-10 bg-white flex-shrink-0 px-2 border-r border-farm-dark/10 flex flex-col",
                              lane.thin ? "justify-start pt-2" : "justify-center",
                            )}
                            style={{ width: labelWidth, minHeight: height }}
                          >
                            {labelInner}
                          </div>
                        )}

                        <div data-track className="relative flex-1" style={{ height }}>
                          {frostLayer}
                          {win.months.map((m) => (
                            <span
                              key={m.key}
                              aria-hidden="true"
                              className="absolute inset-y-0 border-l border-farm-dark/5"
                              style={{ left: pct(m.offset / win.totalDays) }}
                            />
                          ))}

                          {lane.gaps?.map((gap) => {
                            const g = spanGeometry(gap, win);
                            if (!g) return null;
                            return (
                              <span
                                key={gap.start}
                                title={`No harvest for ${gap.days} day${gap.days === 1 ? "" : "s"}`}
                                className="absolute inset-y-1 rounded-sm bg-red-50 border border-dashed border-red-700/40 text-[9px] text-red-700 flex items-center justify-center overflow-hidden"
                                style={{ left: pct(g.left), width: pct(g.width) }}
                              >
                                {gap.days}d
                              </span>
                            );
                          })}

                          {lane.bars.map((stored) => {
                            const dragging = drag?.id === stored.id;
                            const bar = dragging ? movedBar(stored, drag.days) : stored;
                            const latest = bar.latestMove ?? null;
                            const movable = !!onBarMove && !moveLocked && latest !== null;
                            const whole = spanGeometry(bar.span, win);
                            if (!whole) return null;
                            const top = LANE_PADDING / 2 + bar.track * (lane.thin ? THIN_TRACK : TRACK_HEIGHT);
                            const barHeight = lane.thin ? THIN_BAR : BAR_HEIGHT;
                            const wordsAt = Math.min(whole.left, bar.wordsFrom ? (dayFraction(bar.wordsFrom, win) ?? 1) : 1);
                            const visible = bar.segments.filter((s) => spanGeometry(s, win));
                            return (
                              <div key={bar.id} className={cn(bar.faded && "opacity-50", dragging && "relative z-[5]")}>
                                {visible.map((seg, i) => {
                                  const g = spanGeometry(seg, win)!;
                                  return (
                                    <span
                                      key={`${seg.stage}-${seg.start}`}
                                      aria-hidden="true"
                                      className={cn(
                                        "absolute",
                                        STAGE_META[seg.stage].bar,
                                        bar.planned && "opacity-[0.55]",
                                        i === 0 && "rounded-l-md",
                                        i === visible.length - 1 && "rounded-r-md",
                                      )}
                                      style={{ left: pct(g.left), width: pct(g.width), top, height: barHeight }}
                                    />
                                  );
                                })}
                                {bar.planned && (
                                  <span
                                    aria-hidden="true"
                                    data-planned
                                    className="absolute rounded-md border border-dashed border-farm-green"
                                    style={{ left: pct(whole.left), width: pct(whole.width), top, height: barHeight }}
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    if (takeClick(e.detail)) onBarClick(bar.id);
                                  }}
                                  onPointerDown={(e) => press(e, stored, movable ? latest : null)}
                                  onDragStart={(e) => e.preventDefault()}
                                  // Holding a bar must not bring up the phone's own long-press menu.
                                  onContextMenu={movable ? (e) => e.preventDefault() : undefined}
                                  title={bar.title}
                                  aria-label={bar.title}
                                  className={cn(
                                    // min-h-0 / min-w-0: the global button rule forces 44px, taller than a bar.
                                    "absolute min-h-0 min-w-0 rounded-md py-0 px-1.5 text-left text-[10px] font-medium text-farm-dark truncate",
                                    "hover:ring-2 hover:ring-farm-green/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-farm-green",
                                    bar.warn && "ring-1 ring-amber-700",
                                    movable && "select-none [-webkit-touch-callout:none] cursor-grab",
                                    dragging && "ring-2 ring-farm-green shadow-lg cursor-grabbing",
                                  )}
                                  style={lane.thin ? {
                                    left: pct(wordsAt),
                                    width: pct(whole.left + whole.width - wordsAt),
                                    minWidth: thinWordsWidth(bar.label),
                                    top,
                                    height: THIN_BAR,
                                    lineHeight: `${THIN_BAR}px`,
                                  } : {
                                    left: pct(whole.left),
                                    width: pct(whole.width),
                                    minWidth: 10,
                                    top,
                                    // Covers the lines under the bar too, so they are part of the tap target.
                                    height: BAR_HEIGHT + DATE_LINE + YIELD_LINE,
                                    lineHeight: `${BAR_HEIGHT}px`,
                                    paddingBottom: DATE_LINE + YIELD_LINE,
                                  }}
                                >
                                  {/* The yield sits beside the crop's name; on a bar too short for both it wraps to the line under the dates. */}
                                  <span className="flex flex-wrap items-center content-start gap-x-1.5" style={{ rowGap: DATE_LINE }}>
                                    <span className="max-w-full truncate">{bar.label}</span>
                                    {bar.yieldText && (
                                      <span data-yield className="max-w-full truncate font-bold leading-[13px] tabular-nums">
                                        {bar.yieldText}
                                      </span>
                                    )}
                                  </span>
                                </button>
                                {!lane.thin && barDateLabels(bar.segments, win, DATE_LABEL_WIDTH, bar.openEnd).map((d) => (
                                  <span
                                    key={`${d.align}-${d.date}`}
                                    aria-hidden="true"
                                    className="absolute text-[9px] leading-none tabular-nums text-farm-muted whitespace-nowrap pointer-events-none"
                                    style={{
                                      left: pct(d.at),
                                      top: top + BAR_HEIGHT + 1,
                                      transform: d.align === "end" ? "translateX(-100%)" : undefined,
                                    }}
                                  >
                                    {slashDate(d.date)}
                                  </span>
                                ))}
                              </div>
                            );
                          })}

                          {today !== null && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-0 w-px bg-pf-master-orange pointer-events-none"
                              style={{ left: pct(today) }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
              </section>
            );
          })}
        </div>
      </div>

      {drag &&
        createPortal(
          <div
            ref={bubbleRef}
            role="status"
            className="fixed left-0 top-0 z-50 pointer-events-none rounded-lg bg-farm-dark text-white px-3 py-1.5 shadow-lg whitespace-nowrap text-center"
          >
            <span className="block text-sm font-semibold tabular-nums">
              {drag.startWord} {shortDate(addDaysISO(drag.start, drag.days), true)}
            </span>
            <span className="block text-[11px] text-white/80">
              {drag.atLatest ? "Already done, so today is the latest" : moveText(drag.days)}
            </span>
          </div>,
          document.body,
        )}
    </div>
  );
}
