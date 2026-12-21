import { describe, expect, it } from "vitest";
import { backtest, forecastDemand, type RequestLine } from "../src/lib/planning/demand";

const today = "2026-03-05";
function line(week: number, qty: number, extra: Partial<RequestLine> = {}): RequestLine {
  const day = new Date(Date.UTC(2026, 2, 5 + week * 7)).toISOString().slice(0, 10);
  return {
    day, qty, kitchen: "press", itemId: "basil", unit: "sm", variant: "",
    event: false, short: 0, ...extra,
  };
}

describe("weekly kitchen demand", () => {
  it("stops projecting crops after three quiet weeks, keeping actual bookings", () => {
    expect(forecastDemand([line(-5, 10), line(-4, 20), line(1, 2)], today, 3))
      .toMatchObject([{ week: 1, booked: 2, estimate: 2 }]);
  });
  it("uses requested amounts, retains shortages separately and counts quiet weeks", () => {
    const forecast = forecastDemand([
      line(-9, 800), line(-8, 8, { short: 5 }), line(-1, 8, { short: 1 }),
      line(0, 1), line(1, 3), line(1, 4),
    ], today, 2);
    expect(forecast).toMatchObject([
      { week: 0, booked: 1, estimate: 2, historyWeeks: 2, short: 6 },
      { week: 1, booked: 7, estimate: 7, historyWeeks: 2, short: 6 },
    ]);
  });

  it("requires repeat weeks rather than repeated lines or multiple kitchens", () => {
    expect(forecastDemand([
      line(-1, 2), line(-1, 4), line(-2, 10, { kitchen: "understudy" }),
      line(-2, 10, { unit: "lg" }), line(-2, 10, { variant: "red" }),
      line(-2, 10, { itemId: "tomato" }),
    ], today, 2)).toEqual([]);
  });

  it("keeps future bookings separate across kitchen, packing unit and selection", () => {
    const rows = forecastDemand([
      line(0, 1), line(0, 2, { kitchen: "understudy" }),
      line(0, 3, { kitchen: "press-bar" }), line(0, 4, { unit: "lg" }),
      line(0, 5, { variant: "purple" }),
    ], today, 8);
    expect(rows.map(row => row.estimate)).toEqual([1, 2, 3, 4, 5]);
  });

  it("adds booked events once without teaching the model to repeat them", () => {
    const rows = forecastDemand([
      line(-1, 8), line(-2, 8), line(-2, 900, { event: true, short: 100 }),
      line(-1, 50, { kitchen: "events" }), line(-2, 50, { kitchen: "events" }),
      line(0, 1), line(0, 5, { event: true }), line(1, 9, { kitchen: "events" }),
    ], today, 2);
    expect(rows).toMatchObject([
      { kitchen: "press", week: 0, booked: 6, eventQty: 5, estimate: 7, short: 0 },
      { kitchen: "press", week: 1, booked: 0, eventQty: 0, estimate: 2 },
      { kitchen: "events", week: 1, booked: 9, eventQty: 9, estimate: 9 },
    ]);
  });

  it("blends comparable prior-season history only when supported", () => {
    const prior = [line(-54, 20), line(-52, 20)];
    expect(forecastDemand(prior, today, 2)).toMatchObject([
      { week: 0, seasonal: true, estimate: 8, historyWeeks: 0 },
    ]);
    expect(forecastDemand([...prior, line(-1, 16), line(-2, 16)], today, 2)).toMatchObject([
      { week: 0, seasonal: true, estimate: 5 },
      { week: 1, seasonal: false, estimate: 4 },
    ]);
  });

  it("uses Pacific calendar dates across daylight saving and drops unusable quantities", () => {
    expect(forecastDemand([
      line(0, 3, { day: "2026-03-11" }), line(1, 2), line(2, 100),
      line(0, NaN), line(0, -1), line(0, 4, { day: "" }),
    ], today, 2)).toMatchObject([{ week: 0, estimate: 3 }, { week: 1, estimate: 2 }]);
  });
});

describe("demand validation", () => {
  it("scores four rolling holdouts without seeing future orders or events", () => {
    const regular = Array.from({ length: 12 }, (_, i) => line(i - 12, 5));
    expect(backtest([...regular, line(-2, 400, { event: true }), line(0, 900)], today))
      .toEqual({ samples: 4, errorPct: 0 });
  });

  it("weights units equally and includes missed predictions in quiet weeks", () => {
    const steady = Array.from({ length: 12 }, (_, i) => line(i - 12, 500, { unit: "ea" }));
    const small = [line(-4, 8), line(-3, 8), line(-2, 2)];
    // sm: forecasts 2 and 2.25 against 2 and 0. ea: perfect.
    expect(backtest([...steady, ...small], today)).toEqual({ samples: 6, errorPct: 56.25 });
  });

  it("reports unavailable error for insufficient history or no actual volume", () => {
    expect(backtest([line(-2, 5), line(-1, 7)], today)).toEqual({ samples: 0, errorPct: null });
    expect(backtest([line(-6, 5), line(-5, 7)], today)).toEqual({ samples: 0, errorPct: null });
  });
});
