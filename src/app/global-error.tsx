"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/**
 * Last-resort boundary (root layout failed, so no fonts / Tailwind / nav).
 * Inline styles only. Shows a generic message plus a small reference line:
 * the digest for a server error (matches the Vercel / Sentry log; the raw
 * server text is never shown), or the error name + first words for an error
 * raised in the browser, which has no digest and leaves no server log — on
 * 2026-11-30 a screenshot of this page gave nothing to go on.
 *
 * A browser-side failure here is almost always a page refresh or a script
 * that did not finish downloading (weak signal in the field), and re-running
 * the same broken render (`reset`) cannot fix that. So: reload the page once
 * automatically for those, and "Try Again" always does a full reload.
 */

const RELOAD_KEY = "pf-global-error-reload";
/** Don't auto-reload again within this window — avoids a reload loop. */
const RELOAD_COOLDOWN_MS = 60_000;

/** Errors that mean "the download was cut short", not "the page is broken". */
function isTransientLoadError(error: Error): boolean {
  const text = `${error.name} ${error.message}`;
  return /ChunkLoadError|Loading chunk|Loading CSS chunk|Connection closed|Failed to fetch|Load failed|NetworkError/i.test(
    text,
  );
}
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // No-op unless NEXT_PUBLIC_SENTRY_DSN is configured.
  useEffect(() => {
    Sentry.captureException(error);
    console.error("[Global Error]", error);
    if (error.digest || !isTransientLoadError(error)) return;
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last < RELOAD_COOLDOWN_MS) return;
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
      return; // no storage = no loop guard, so leave it to the button
    }
    window.location.reload();
  }, [error]);

  const reference =
    error.digest ?? `${error.name || "Error"}: ${(error.message || "").slice(0, 120)}`;

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#faf7f0", margin: 0 }}>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" }}>
          <div style={{ textAlign: "center", maxWidth: "360px" }}>
            <p style={{ fontSize: "11px", letterSpacing: "0.22em", textTransform: "uppercase", color: "#00774A", marginBottom: "12px" }}>
              Press Farm
            </p>
            <h2 style={{ fontSize: "20px", fontWeight: 600, color: "#1a1a1a", marginBottom: "8px" }}>
              Something went wrong
            </h2>
            <p style={{ fontSize: "14px", lineHeight: 1.6, color: "#5b6258", marginBottom: "20px" }}>
              The page couldn&apos;t load. Try again, and if it keeps happening let Press Farm know.
            </p>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: "#00774A",
                color: "white",
                border: "none",
                borderRadius: "12px",
                padding: "12px 24px",
                minHeight: "44px",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try Again
            </button>
            <p style={{ fontSize: "11px", color: "#5b6258", marginTop: "20px", fontFamily: "ui-monospace, Menlo, monospace", overflowWrap: "anywhere" }}>
              Reference: {reference}
            </p>
          </div>
        </div>
      </body>
    </html>
  );
}
