"use client";

import { useEffect, useState } from "react";

/**
 * Pick progress without a page reload.
 *
 * Ticking a line as picked used to call `router.refresh()`, which re-ran the
 * whole Orders page on the server (five queries plus the admin layout —
 * 7–9 seconds from the field, measured 2026-11-30) just to move two
 * counters. Any hiccup while that reply was streaming back replaced the page
 * with the "Something went wrong" screen, mid-harvest.
 *
 * Now the row saves the tick, keeps its own optimistic state, and announces
 * the change here; the per-restaurant badge and the bottom "Send to
 * Receiver" bar add it to the counts the server rendered.
 */

const EVENT = "pf:pick-change";

export interface PickChange {
  orderId: string;
  lineId?: string;
  /** +1 = ticked, -1 = un-ticked. */
  delta: 1 | -1;
  /** The line is also marked short — it was already "resolved" either way. */
  shorted: boolean;
}

export function subscribePickChanges(listener: (change: PickChange) => void) {
  const handler = (event: Event) => listener((event as CustomEvent<PickChange>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

export function announcePickChange(change: PickChange) {
  window.dispatchEvent(new CustomEvent<PickChange>(EVENT, { detail: change }));
}

/**
 * `serverValue` plus every pick change since the server last rendered it.
 * `weigh` says how much one change moves this particular counter (0 = not
 * at all). The running adjustment is dropped whenever the server sends a new
 * value, because a fresh render already includes those picks.
 */
export function usePickAdjusted(
  serverValue: number,
  weigh: (change: PickChange) => number,
): number {
  const [state, setState] = useState({ base: serverValue, adjust: 0 });
  // New number from the server → start again from it (set during render,
  // the documented way to reset state when a prop changes).
  if (state.base !== serverValue) {
    setState({ base: serverValue, adjust: 0 });
  }

  useEffect(() => {
    function onChange(e: Event) {
      const amount = weigh((e as CustomEvent<PickChange>).detail);
      if (amount !== 0) setState((s) => ({ ...s, adjust: s.adjust + amount }));
    }
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
    // `weigh` is recreated every render by callers; it only reads values
    // that never change for a mounted counter (its order id).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return state.base === serverValue ? serverValue + state.adjust : serverValue;
}
