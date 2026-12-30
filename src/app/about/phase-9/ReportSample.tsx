"use client";

import { useState } from "react";
import WeeklyReport from "@/app/admin/reports/weekly/WeeklyReport";
import { closedWeek, type Weekly } from "@/lib/reports/weekly";

function sample(offset: number) {
  const week = closedWeek("2026-12-30", offset);
  const report: Weekly = {
    start: week.start, end: week.end, generated: week.until,
    totals: {
      value: 1780 - offset * 145, expenses: 620 - offset * 45, hours: 42 - offset * 2,
      deliveries: 7, unsigned: offset ? 0 : 1, requested: 54 - offset, short: 2 + offset,
      due: 24, unfinished: 2 - offset, harvests: 32 - offset * 3,
    },
    kitchens: [
      { name: "Clover Kitchen", deliveries: 4, value: 1100 - offset * 100 },
      { name: "Fig Room", deliveries: 3, value: 680 - offset * 45 },
    ],
  };
  return { report, saved: false };
}

export default function ReportSample() {
  const [index, setIndex] = useState(0);
  return <WeeklyReport current={sample(index)} prior={sample(index + 1)} sample={{
    older: index === 0 ? () => setIndex(1) : undefined,
    newer: index === 1 ? () => setIndex(0) : undefined,
  }} />;
}
