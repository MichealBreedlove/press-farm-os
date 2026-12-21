import { notFound } from "next/navigation";
import { SimulationClient } from "./SimulationClient";

export const dynamic = "force-dynamic";

/** Admin layout retains its normal auth gate. Production deliberately has no demo page. */
export default function TrainingSimulation() {
  if (process.env.VERCEL_ENV !== "preview" && process.env.NODE_ENV !== "development") notFound();
  return <SimulationClient />;
}
