import { useSyncExternalStore } from "react";

/** These tests exercise the real client and local URL state. They never use an account. */
export default function Image() { return null; }
export function createClient(): never {
  throw new Error("No Supabase access in browser fixtures");
}
const router = { refresh: () => window.location.reload() };
export function useRouter() { return router; }
/** Follows history.replaceState, as Next's own hook does. */
export function useSearchParams() {
  const search = useSyncExternalStore((changed) => {
    const replace = window.history.replaceState;
    window.history.replaceState = (...args) => { replace.apply(window.history, args); changed(); };
    return () => { window.history.replaceState = replace; };
  }, () => window.location.search);
  return new URLSearchParams(search);
}
export function usePathname() { return window.location.pathname; }
