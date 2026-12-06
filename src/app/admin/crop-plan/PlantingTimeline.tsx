"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { STAGE_META, STAGE_ORDER, dayFraction, spanGeometry } from "@/lib/planting-calendar";
import type { DateSpan, StageSegment, SupplyGap, TimelineWindow } from "@/lib/planting-calendar";
import { cn } from "@/lib/utils";

export interface TimelineBar {
  id: string;
  label: string;
  /** Spoken / hover description: crop, place, dates. */
  title: string;
  segments: StageSegment[];
  span: DateSpan;
  track: number;
  /** Amber outline — shares a row with a different crop. */
  warn?: boolean;
  /** Pulled out: drawn faded. */
  faded?: boolean;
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
  /** Makes the label a button (e.g. "add a planting in this row"). */
  onLabelClick?: () => void;
  labelHint?: string;
}

export interface TimelineGroup {
  key: string;
  label: string;
  meta?: string;
  lanes: TimelineLane[];
}

const TRACK_HEIGHT = 26;
const LANE_PADDING = 8;
/** The scrolling part never gets narrower than this, so a month stays readable on a phone. */
const TRACK_MIN_WIDTH = 720;

function pct(fraction: number): string {
  return `${(fraction * 100).toFixed(3)}%`;
}

/**
 * A scrolling Gantt: lanes down the side (field rows, or crops), months
 * across. Each planting is one bar in up to four stage colours. Shared by
 * the Rows and Crops views. The label column stays put while the months
 * scroll sideways, and each group repeats the month ruler so a long list
 * never loses its bearings.
 */
export function PlantingTimeline({
  groups,
  window: win,
  todayIso,
  labelWidth,
  onBarClick,
}: {
  groups: TimelineGroup[];
  window: TimelineWindow;
  todayIso: string;
  labelWidth: number;
  onBarClick: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const today = dayFraction(todayIso, win);
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div>
      <div className="overflow-x-auto overscroll-x-contain">
        <div style={{ minWidth: labelWidth + TRACK_MIN_WIDTH }}>
          {groups.map((group) => {
            const isCollapsed = collapsed.has(group.key);
            return (
              <section key={group.key} aria-label={group.label}>
                {/* Group header doubles as the month ruler */}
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
                </div>

                {!isCollapsed &&
                  group.lanes.map((lane) => {
                    const height = Math.max(34, lane.trackCount * TRACK_HEIGHT + LANE_PADDING);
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
                            className="sticky left-0 z-10 bg-white flex-shrink-0 px-2 border-r border-farm-dark/10 flex flex-col justify-center"
                            style={{ width: labelWidth, minHeight: height }}
                          >
                            {labelInner}
                          </div>
                        )}

                        <div className="relative flex-1" style={{ height }}>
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

                          {lane.bars.map((bar) => {
                            const whole = spanGeometry(bar.span, win);
                            if (!whole) return null;
                            const top = LANE_PADDING / 2 + bar.track * TRACK_HEIGHT;
                            const visible = bar.segments.filter((s) => spanGeometry(s, win));
                            return (
                              <div key={bar.id} className={cn(bar.faded && "opacity-50")}>
                                {visible.map((seg, i) => {
                                  const g = spanGeometry(seg, win)!;
                                  return (
                                    <span
                                      key={seg.stage}
                                      aria-hidden="true"
                                      className={cn(
                                        "absolute",
                                        STAGE_META[seg.stage].bar,
                                        i === 0 && "rounded-l-md",
                                        i === visible.length - 1 && "rounded-r-md",
                                      )}
                                      style={{ left: pct(g.left), width: pct(g.width), top, height: TRACK_HEIGHT - 4 }}
                                    />
                                  );
                                })}
                                <button
                                  type="button"
                                  onClick={() => onBarClick(bar.id)}
                                  title={bar.title}
                                  aria-label={bar.title}
                                  className={cn(
                                    // min-h-0 / min-w-0: the global button rule forces 44px, taller than a bar.
                                    "absolute min-h-0 min-w-0 rounded-md py-0 px-1.5 text-left text-[10px] font-medium text-farm-dark truncate",
                                    "hover:ring-2 hover:ring-farm-green/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-farm-green",
                                    bar.warn && "ring-1 ring-amber-700",
                                  )}
                                  style={{
                                    left: pct(whole.left),
                                    width: pct(whole.width),
                                    minWidth: 10,
                                    top,
                                    height: TRACK_HEIGHT - 4,
                                    lineHeight: `${TRACK_HEIGHT - 4}px`,
                                  }}
                                >
                                  {bar.label}
                                </button>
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

      <div className="px-3 py-2 border-t border-farm-dark/5 bg-farm-cream/30 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-farm-muted uppercase tracking-wider">
        {STAGE_ORDER.map((stage) => (
          <span key={stage} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-block w-3 h-3 rounded-sm", STAGE_META[stage].bar)} />
            {STAGE_META[stage].label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-px h-3 bg-pf-master-orange" /> Today
        </span>
      </div>
    </div>
  );
}
