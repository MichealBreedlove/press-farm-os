"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

// Read tab-local drafts only after hydration. The mounted form then owns its
// input state, so a subsequent refresh does not overwrite a chef's typing.
export function useDraftReady() {
  return useSyncExternalStore(subscribe, client, server);
}
