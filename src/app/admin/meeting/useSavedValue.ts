"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export async function postJson(url: string, body: unknown, keepalive = false): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive,
  });
  const json = await res.json().catch(() => ({}));
  // A signed-out session answers 200 with the login page, not JSON.
  if (!res.ok || !json.success) throw new Error(json.error ?? "That didn't save. Sign in again if this keeps happening.");
}

/**
 * Saves a value a moment after its last change, one save at a time, newest
 * last. `save` must be the same function on every render; `leaving` is true
 * when the page is closing.
 */
export function useSavedValue<V>(start: V, save: (value: V, leaving: boolean) => Promise<void>) {
  const [value, setValue] = useState(start);
  const [status, setStatus] = useState<"saved" | "saving" | "failed">("saved");
  const waiting = useRef<{ value: V } | null>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    while (waiting.current) {
      const next: { value: V } = waiting.current;
      waiting.current = null;
      try {
        await save(next.value, false);
        if (!waiting.current) setStatus("saved");
      } catch {
        waiting.current ??= next;
        setStatus("failed");
        break;
      }
    }
    busy.current = false;
  }, [save]);

  const change = useCallback((update: (old: V) => V) => {
    setValue((old) => {
      const next = update(old);
      waiting.current = { value: next };
      return next;
    });
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }, [flush]);

  useEffect(() => {
    const leave = () => {
      if (waiting.current) void save(waiting.current.value, true).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [save]);

  return { value, change, status, retry: flush };
}
