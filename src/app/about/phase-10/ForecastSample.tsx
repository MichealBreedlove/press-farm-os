"use client";

import ForecastReview from "@/app/admin/forecast-review/ForecastReview";
import { exampleReview } from "@/lib/forecast-review/example";

const example = exampleReview();

export default function ForecastSample() {
  return <ForecastReview data={example} sample />;
}
