"use client";

import { useState, useSyncExternalStore } from "react";

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

/**
 * Read a saved default once per mount. Server HTML and hydration both use the
 * caller's default. Later edits stay local to the open form or calendar, so a
 * change in another tab can't switch the view under someone's hands.
 * The storage key must be constant for the lifetime of the component.
 */
export function useBrowserPreference(key: string) {
  const hydrated = useSyncExternalStore(subscribe, client, server);
  const [initial] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  });
  return hydrated ? initial : null;
}
