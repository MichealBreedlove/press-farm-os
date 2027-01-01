import { afterEach, expect, it, vi } from "vitest";
import { previewFetch, previewConnection } from "@/lib/supabase/preview";
import { pickDate } from "@/lib/field/pick-date";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("blocks writes before sending a preview request, even during page render", async () => {
  const forward = vi.fn(() => Promise.resolve(Response.json({})));
  vi.stubGlobal("fetch", forward);
  vi.stubEnv("VERCEL_ENV", "preview");
  expect(previewConnection().fetch).toBe(previewFetch);
  for (const method of ["POST", "DELETE", "PATCH", "PUT"]) {
    const response = await previewFetch(new Request("https://example.invalid/rest/v1/items", { method }));
    expect(response.status).toBe(403);
  }
  expect(forward).not.toHaveBeenCalled();
  await previewFetch("https://example.invalid/rest/v1/items");
  await previewFetch("https://example.invalid/auth/v1/token", { method: "POST" });
  expect(forward).toHaveBeenCalledTimes(2);
  vi.stubEnv("VERCEL_ENV", "production");
  expect(previewConnection()).toEqual({});
});

it("keeps an offline tap on its original Pacific day across midnight and DST", () => {
  const monday = Date.parse("2026-12-28T16:00:00Z");
  expect(pickDate(Date.parse("2026-12-28T07:59:00Z"), monday)).toBe("2026-12-27");
  expect(pickDate(Date.parse("2026-07-05T06:59:00Z"), monday)).toBe("2026-07-04");
  expect(pickDate(undefined, monday)).toBe("2026-12-28");
  expect(pickDate(monday + 600000, monday)).toBeNull();
  expect(pickDate("invalid", monday)).toBeNull();
});
