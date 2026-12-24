import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Review } from "./Review";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Farm management preview",
  robots: { index: false, follow: false },
};

// Public only on the preview deployment. No farm, profile or account reads.
// Reject missing or unexpected deployment labels as well as production.
export default async function Page({ searchParams }: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  if (process.env.VERCEL_ENV !== "preview") notFound();
  const { view } = await searchParams;
  return <Review view={typeof view === "string" ? view : undefined} />;
}
