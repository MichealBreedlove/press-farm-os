import { describe, it, expect } from "vitest";
import {
  activeDelay,
  farmLocalToUTC,
  isDefaultSlotFire,
  isSlotFire,
  slotTimeLabel,
  watchdogMondayISO,
  watchdogShouldWait,
  weeklyUpdateCronDecision,
  weeklyUpdateSendSlots,
} from "@/lib/weekly-update-schedule";

const SUMMER = "2026-09-28";
const WINTER = "2026-12-07";
const seasons = [SUMMER, WINTER];
const HOUR = 3_600_000;
const at = (day: string, hour: number, minute = 0) => farmLocalToUTC(day, hour, minute).toISOString();

describe("Monday chef updates", () => {
  it("starts at 4 PM Pacific through both clock changes", () => {
    expect(at("2026-03-02", 16)).toBe("2026-03-03T00:00:00.000Z");
    expect(at("2026-03-09", 16)).toBe("2026-03-09T23:00:00.000Z");
    expect(at("2026-10-26", 16)).toBe("2026-10-26T23:00:00.000Z");
    expect(at("2026-11-02", 16)).toBe("2026-11-03T00:00:00.000Z");
  });

  it("offers 4 PM by default and only 5–10 PM as new delay choices", () => {
    expect(weeklyUpdateSendSlots(SUMMER)[0]).toBe("2026-09-28T23:00:00.000Z");
    expect(weeklyUpdateSendSlots(SUMMER)[6]).toBe("2026-09-29T05:00:00.000Z");
    expect(weeklyUpdateSendSlots(WINTER)[0]).toBe("2026-12-08T00:00:00.000Z");
    expect(weeklyUpdateSendSlots(WINTER)[6]).toBe("2026-12-08T06:00:00.000Z");
    for (const day of seasons) {
      expect(weeklyUpdateSendSlots(day).map(slotTimeLabel)).toEqual([
        "4:00 PM", "5:00 PM", "6:00 PM", "7:00 PM", "8:00 PM", "9:00 PM", "10:00 PM",
      ]);
    }
  });

  it("waits until the target and accepts the whole Hobby hour, including its final millisecond", () => {
    for (const mondayISO of seasons) {
      const slots = weeklyUpdateSendSlots(mondayISO);
      for (const slot of slots) {
        const sendAfter = slot === slots[0] ? null : slot;
        const start = Date.parse(slot);
        const decision = (nowMs: number) => weeklyUpdateCronDecision({ mondayISO, sendAfter, nowMs });
        expect(decision(start - 1)).toBe("wait");
        expect(decision(start)).toBe("send");
        expect(decision(start + HOUR - 1)).toBe("send");
        expect(decision(start + HOUR)).toBe("idle");
        expect(isDefaultSlotFire(start, mondayISO)).toBe(!sendAfter);
        expect(activeDelay(sendAfter, mondayISO)).toBe(sendAfter);
      }
    }
  });

  it("rejects early launches and a non-Monday anchor", () => {
    expect(isSlotFire(Date.parse("2026-12-08T00:09Z"), "2026-12-08T00:30Z")).toBe(false);
    expect(isDefaultSlotFire(Date.parse("2026-12-07T23:59:59.999Z"), WINTER)).toBe(false);
    expect(isDefaultSlotFire(Date.parse("2026-09-28T22:59:59.999Z"), SUMMER)).toBe(false);
    expect(weeklyUpdateCronDecision({
      mondayISO: "2026-12-08", nowMs: Date.parse("2026-12-09T00:00Z"), sendAfter: null,
    })).toBe("idle");
  });

  it("rounds every legacy half-hour delay forward for the chosen week only", () => {
    for (const mondayISO of seasons) {
      for (let hour = 16; hour <= 22; hour++) {
        const sendAfter = at(mondayISO, hour, 30);
        const target = at(mondayISO, hour + 1);
        expect(activeDelay(sendAfter, mondayISO)).toBe(target);
        expect(weeklyUpdateCronDecision({ mondayISO, sendAfter, nowMs: Date.parse(target) - 1 })).toBe("wait");
        expect(weeklyUpdateCronDecision({ mondayISO, sendAfter, nowMs: Date.parse(target) })).toBe("send");
      }
    }
    expect(activeDelay(at(WINTER, 22, 30), WINTER)).toBe("2026-12-08T07:00:00.000Z");
    expect(activeDelay(at(SUMMER, 22, 30), SUMMER)).toBe("2026-09-29T06:00:00.000Z");
  });

  it("ignores old, malformed, default and out-of-range delays", () => {
    for (const sendAfter of [
      null, undefined, "", "invalid", at("2026-11-30", 21), at("2026-11-30", 22, 30),
      at(WINTER, 15, 30), at(WINTER, 16), at(WINTER, 17, 15), at(WINTER, 23),
    ]) {
      expect(activeDelay(sendAfter, WINTER)).toBeNull();
      expect(weeklyUpdateCronDecision({
        mondayISO: WINTER, sendAfter, nowMs: Date.parse("2026-12-08T00:00Z"),
      })).toBe("send");
    }
  });
});

describe("weekly update watchdog", () => {
  it("uses the same Monday for Tuesday 02 UTC and 09 UTC, before and after local midnight", () => {
    for (const [day, tuesday] of [
      [SUMMER, "2026-09-29"], [WINTER, "2026-12-08"],
      ["2026-03-09", "2026-03-10"], ["2026-11-02", "2026-11-03"],
    ] as const) {
      for (const hour of ["02", "09"]) {
        const nowMs = Date.parse(tuesday + "T" + hour + ":00Z");
        expect(watchdogMondayISO(nowMs)).toBe(day);
        expect(watchdogShouldWait({ nowMs, mondayISO: day, sendAfter: null })).toBe(false);
        expect(watchdogShouldWait({ nowMs, mondayISO: day, sendAfter: at(day, 22, 30) })).toBe(hour === "02");
      }
    }
  });

  it("changes weeks only at Pacific Monday midnight, even on DST weekends", () => {
    expect(watchdogMondayISO(Date.parse("2026-03-09T06:59:59Z"))).toBe("2026-03-02");
    expect(watchdogMondayISO(Date.parse("2026-03-09T07:00:00Z"))).toBe("2026-03-09");
    expect(watchdogMondayISO(Date.parse("2026-11-02T07:59:59Z"))).toBe("2026-10-26");
    expect(watchdogMondayISO(Date.parse("2026-11-02T08:00:00Z"))).toBe("2026-11-02");
  });

  it("waits for the full window and five minutes for completion on defaults and delays", () => {
    for (const mondayISO of seasons) {
      for (const sendAfter of [null, at(mondayISO, 18), at(mondayISO, 22, 30)]) {
        const target = sendAfter === null ? 16 : sendAfter === at(mondayISO, 18) ? 18 : 23;
        const deadline = Date.parse(at(mondayISO, target)) + 65 * 60_000;
        expect(watchdogShouldWait({ mondayISO, sendAfter, nowMs: deadline - 1 })).toBe(true);
        expect(watchdogShouldWait({ mondayISO, sendAfter, nowMs: deadline })).toBe(false);
      }
    }
  });
});
