import { describe, expect, it, vi } from "vitest";
import { adminFarmIds } from "@/lib/admin-farms";

const limit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: (_: string, options: { count: string }) => {
        expect(options.count).toBe("exact");
        return { limit };
      },
    }),
  }),
}));

describe("shared admin farm lookup", () => {
  it("confirms the farm only for a single verified match", async () => {
    limit.mockResolvedValueOnce({ data: [{id:"a"}], count: 1, error: null });
    expect(await adminFarmIds()).toEqual({ first: "a", only: "a" });
  });

  it("does not use the badge's first farm for ambiguous or unverified stock", async () => {
    for (const count of [2, null]) {
      limit.mockResolvedValueOnce({ data: [{id:"a"}], count, error: null });
      expect(await adminFarmIds()).toEqual({ first: "a", only: undefined });
    }
  });

  it("rejects failed or empty results", async () => {
    limit.mockResolvedValueOnce({ data: [{id:"a"}], count: 1, error: { message: "failed" } });
    expect(await adminFarmIds()).toEqual({ first: undefined, only: undefined });
    limit.mockResolvedValueOnce({ data: [], count: 0, error: null });
    expect(await adminFarmIds()).toEqual({ first: undefined, only: undefined });
  });
});
