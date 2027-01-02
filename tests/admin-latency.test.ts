import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timeAdminStage } from "@/lib/admin-latency";

describe("admin latency instrumentation", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.useFakeTimers({ toFake: ["performance"] });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("returns the exact read result and logs no routine requests", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = {data: {name: "private fixture"}, error: null};
    const read = vi.fn(async () => {
      vi.advanceTimersByTime(999);
      return result;
    });
    expect(await timeAdminStage("layout.profile", read)).toBe(result);
    expect(read).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("reports slow requests using only fixed fields and keeps database error results intact", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = {data: null, error: {message: "private database response"}};
    expect(await timeAdminStage("farm.lookup", async () => {
      vi.advanceTimersByTime(1200);
      return result;
    })).toBe(result);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "[pressfarm-admin-latency]",
      JSON.stringify({stage: "farm.lookup", durationMs: 1200, settlement: "completed"}),
    );
  });

  it("preserves a rejection without logging the error message or retrying", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = new Error("private token fixture");
    const read = vi.fn(async () => {
      vi.advanceTimersByTime(1500);
      throw error;
    });
    await expect(timeAdminStage("supplies.inventory", read)).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "[pressfarm-admin-latency]",
      JSON.stringify({stage: "supplies.inventory", durationMs: 1500, settlement: "rejected"}),
    );
  });

  it("keeps preview and local reads quiet", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const env of ["preview", "development"]) {
      vi.stubEnv("VERCEL_ENV", env);
      expect(await timeAdminStage("middleware.session", async () => {
        vi.advanceTimersByTime(5000);
        return 7;
      })).toBe(7);
    }
    expect(warn).not.toHaveBeenCalled();
  });
});
