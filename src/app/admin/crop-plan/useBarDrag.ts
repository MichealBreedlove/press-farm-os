"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { clampMove, dragLimits, type DateSpan, type TimelineWindow } from "@/lib/planting-calendar";

/** How long a finger rests on a bar before it picks it up; sooner than that it is a tap or a scroll. */
const HOLD_MS = 350;
/** A finger that travels this far before the hold is up is scrolling. */
const HOLD_SLOP = 8;
/** A mouse picks the bar up once it travels this far; less is a click. */
const MOUSE_SLOP = 4;
/** Within this distance of the timeline's edge a drag scrolls it. */
const EDGE = 36;
const EDGE_SPEED = 8;

export interface BarDragState {
  id: string;
  days: number;
  /** The bar's first day before the drag, and what that day is. */
  start: string;
  startWord: string;
  /** Pushed against the "already done" limit. */
  atLatest: boolean;
}

interface DraggableBar {
  id: string;
  span: DateSpan;
  startWord?: string;
}

/**
 * Dragging a timeline bar sideways to other dates. A mouse drags at once; a
 * finger has to hold first, because a plain swipe scrolls the months. Whole
 * days only. Near either edge the timeline scrolls along. Escape, a second
 * thought by the browser (pointercancel) or letting go where it started
 * changes nothing.
 */
export function useBarDrag({
  window: win,
  labelWidth,
  onMove,
}: {
  window: TimelineWindow;
  labelWidth: number;
  onMove?: (id: string, days: number) => void;
}) {
  const [drag, setDrag] = useState<BarDragState | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bubbleEl = useRef<HTMLDivElement | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  /** True while a bar is picked up. */
  const active = useRef(false);
  /** True from a drag until the next press: the click a browser sends on release must not open the planting. */
  const dragged = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);

  const placeBubble = useCallback(() => {
    const el = bubbleEl.current;
    if (!el) return;
    const { x, y } = pointer.current;
    const left = Math.min(Math.max(8, x - el.offsetWidth / 2), window.innerWidth - el.offsetWidth - 8);
    const above = y - el.offsetHeight - 32;
    el.style.transform = `translate(${left}px, ${above > 8 ? above : y + 40}px)`;
  }, []);
  const bubbleRef = useCallback(
    (el: HTMLDivElement | null) => {
      bubbleEl.current = el;
      placeBubble();
    },
    [placeBubble],
  );

  // React's own touch listeners are passive, and a phone only lets a listener
  // that was there before the finger came down stop the page from scrolling.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const hold = (e: TouchEvent) => {
      if (active.current && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", hold, { passive: false });
    return () => {
      el.removeEventListener("touchmove", hold);
      cleanup.current?.();
    };
  }, []);

  const press = (e: ReactPointerEvent<HTMLElement>, bar: DraggableBar, latest: number | null) => {
    dragged.current = false;
    const scroller = scrollRef.current;
    const track = e.currentTarget.closest("[data-track]");
    if (!onMove || latest === null || !scroller || !track || e.button !== 0 || !e.isPrimary) return;
    cleanup.current?.();

    const { pointerId, clientX: startX, clientY: startY } = e;
    const touch = e.pointerType !== "mouse";
    const dayWidth = track.getBoundingClientRect().width / win.totalDays;
    const startScroll = scroller.scrollLeft;
    const limits = dragLimits(bar.span, win, latest);
    let days = 0;
    let frame = 0;
    let timer = 0;
    pointer.current = { x: startX, y: startY };

    const update = () => {
      const raw = (pointer.current.x - startX + scroller.scrollLeft - startScroll) / dayWidth;
      days = clampMove(raw, limits);
      const atLatest = limits.max === latest && Math.round(raw) > latest;
      setDrag((prev) =>
        prev && prev.id === bar.id && prev.days === days && prev.atLatest === atLatest
          ? prev
          : { id: bar.id, days, start: bar.span.start, startWord: bar.startWord ?? "Start", atLatest },
      );
      placeBubble();
    };
    const edgeScroll = () => {
      const box = scroller.getBoundingClientRect();
      const { x } = pointer.current;
      const by = x > box.right - EDGE ? EDGE_SPEED : x < box.left + labelWidth + EDGE ? -EDGE_SPEED : 0;
      // Only once the bar has really moved that way, so picking up a bar near the edge does not run off with it.
      if (by && Math.sign(x - startX) === Math.sign(by) && clampMove(days + Math.sign(by), limits) !== days) {
        const was = scroller.scrollLeft;
        scroller.scrollLeft += by;
        if (scroller.scrollLeft !== was) update();
      }
      frame = requestAnimationFrame(edgeScroll);
    };
    const pickUp = () => {
      window.clearTimeout(timer);
      active.current = true;
      dragged.current = true;
      if (touch) navigator.vibrate?.(10);
      update();
      frame = requestAnimationFrame(edgeScroll);
    };
    const stop = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      active.current = false;
      cleanup.current = null;
      setDrag(null);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      pointer.current = { x: ev.clientX, y: ev.clientY };
      if (active.current) return update();
      const far = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (touch) {
        if (far > HOLD_SLOP) stop();
      } else if (far > MOUSE_SLOP) pickUp();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const by = active.current ? days : 0;
      stop();
      if (by !== 0) onMove(bar.id, by);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) stop();
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") stop();
    };

    cleanup.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    if (touch) timer = window.setTimeout(pickUp, HOLD_MS);
  };

  /** False for the click that ends a drag. Keyboard clicks (detail 0) always count. */
  const takeClick = (detail: number) => {
    const ok = detail === 0 || !dragged.current;
    dragged.current = false;
    return ok;
  };

  return { drag, scrollRef, bubbleRef, press, takeClick };
}
