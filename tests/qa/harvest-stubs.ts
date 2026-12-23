/** These tests exercise the real client and local URL state. They never use an account. */
export default function Image() { return null; }
export function createClient(): never {
  throw new Error("No Supabase access in browser fixtures");
}
const router = { refresh: () => window.location.reload() };
export function useRouter() { return router; }
export function usePathname() { return window.location.pathname; }
