import { describe, expect, it } from "vitest";
import config from "../../vercel.json";
import {
  watchdogMondayISO,
  watchdogShouldWait,
  weeklyUpdateCronDecision,
  weeklyUpdateSendSlots,
} from "@/lib/weekly-update-schedule";

const sends = config.crons.filter(({ path }) => path.split("?")[0] === "/api/reports/weekly-update");
const checks = config.crons.filter(({ path }) => path.split("?")[0] === "/api/cron/weekly-update-watchdog");

// Expand the deployed schedule relative to a Monday. Vercel can run at
// either edge of its UTC hour, including across a date boundary.
function at(monday: string, schedule: string, offset: number) {
  const [, hour, day] = /^0 (\d+) \* \* ([12])$/.exec(schedule)!;
  return Date.parse(monday + "T00:00:00Z") + (Number(hour) + (Number(day) - 1) * 24) * 3600000 + offset;
}

describe("weekly update deployment schedule", () => {
  it("keeps one run per entry and both receiver checks", () => {
    for (const { schedule } of config.crons) {
      expect(schedule).toMatch(/^\d+ \d+ /);
    }
    const receiver = config.crons.filter(({ path }) => path.split("?")[0] === "/api/cron/receiver-notify");
    expect(receiver.map((e) => e.schedule).sort()).toEqual(["0 14 * * *", "0 15 * * *"]);
  });

  for (const mondayISO of ["2026-03-09", "2026-11-02", "2026-12-21"]) {
    it("covers every Pacific hour once on " + mondayISO, () => {
      const slots = weeklyUpdateSendSlots(mondayISO);
      expect(slots).toHaveLength(7);
      const targets = [...slots, new Date(Date.parse(slots[6]!) + 3600000).toISOString()];
      targets.forEach((target, i) => {
        // Include the old 10:30 PM selection that must carry forward to 11 PM.
        const sendAfter = i === 7 ? new Date(Date.parse(target) - 1800000).toISOString() : i === 0 ? null : target;
        for (const offset of [0, 3599999]) {
          const times = sends.map((e) => at(mondayISO, e.schedule, offset));
          const eligible = times.filter((nowMs) =>
            weeklyUpdateCronDecision({ nowMs, mondayISO, sendAfter }) === "send");
          expect(eligible).toEqual([Date.parse(target) + offset]);
        }
        expect(checks.some((e) => {
          const nowMs = at(mondayISO, e.schedule, 0);
          return watchdogMondayISO(nowMs) === mondayISO &&
            !watchdogShouldWait({ nowMs, mondayISO, sendAfter });
        })).toBe(true);
      });
      const before = Date.parse(slots[0]!) - 1;
      expect(weeklyUpdateCronDecision({ nowMs: before, mondayISO, sendAfter: null })).toBe("wait");
    });
  }
});
