import { expect, it, vi } from "vitest";
import { sendClaimed } from "@/lib/mail-claim";

function fixture() {
  let claim: { provider_id?: string; recipients: string[] } | undefined;
  const api = {
    insert: async (row: { recipients: string[] }) => {
      if (claim) return { error: { code: "23505" } };
      claim = row;
      return { error: null };
    },
    update: (row: { provider_id: string }) => { Object.assign(claim!, row); return api; },
    delete: () => api,
    is: async () => { if (!claim?.provider_id) claim = undefined; },
    eq: () => api,
    select: () => api,
    maybeSingle: async () => ({ data: claim }),
    single: async () => ({ data: claim }),
  };
  return { from: () => api } as never;
}

it("makes one provider call even with two workers and a failed sent-week stamp", async () => {
  const db = fixture();
  const send = vi.fn(async () => ({ data: { id: "accepted" } }));
  const attempt = () => sendClaimed(db, "weekly-2026-12-28-0", ["chef@example.test"], send);
  await Promise.allSettled([attempt(), attempt()]);
  expect(await attempt()).toBe("accepted");
  expect(send).toHaveBeenCalledTimes(1);
});

it("retries a clear rejection but stops on an uncertain result", async () => {
  const db = fixture();
  const attempt = (send: () => Promise<any>) => sendClaimed(db, "batch", ["purchasing@example.test"], send);
  await expect(attempt(async () => ({ error: { message: "rejected" } }))).rejects.toThrow("rejected");
  await expect(attempt(async () => { throw new Error("timeout"); })).rejects.toThrow("timeout");
  const repeat = vi.fn();
  await expect(attempt(repeat)).rejects.toThrow("pending");
  expect(repeat).not.toHaveBeenCalled();
});
