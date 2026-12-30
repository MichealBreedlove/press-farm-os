"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * Opens the print window once when the page was opened with ?print=1 (the
 * Print buttons on /admin/meeting), and offers the way back there. The
 * parameter is dropped first, so a reload does not print again.
 */
export function AutoPrint() {
  const [fromMeeting, setFromMeeting] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("print") !== "1") return;
    url.searchParams.delete("print");
    window.history.replaceState(window.history.state, "", url);
    // Fonts first, or the first print can come out in the fallback face.
    void document.fonts.ready.then(() => {
      setFromMeeting(true);
      setTimeout(() => window.print(), 300);
    });
  }, []);

  if (!fromMeeting) return null;
  return (
    <Link href="/admin/reports?section=meeting" className="print-hide mx-4 inline-flex min-h-[44px] items-center text-sm font-medium text-farm-green">
      ← Meeting documents
    </Link>
  );
}
