import { notFound } from "next/navigation";
import { DemoClient } from "./DemoClient";

export const metadata = { title: "Harvest stress test", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function HarvestSimulation() {
  // Demo has no database, authentication or notification operations. Still
  // restrict it to preview and development, never the public production site.
  if (process.env.VERCEL_ENV !== "preview" && process.env.NODE_ENV !== "development") notFound();
  return <DemoClient />;
}
