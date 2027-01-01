import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// Signed-out pages register the offline worker and load the brand font.
// A redirect would serve login HTML in place of JavaScript or font bytes.
const publicAssets = new Set([
  "/sw.js",
  "/assets/fonts/BankGothicLT.woff2",
  "/assets/fonts/BankGothicLT.ttf",
]);

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if ((request.method === "GET" || request.method === "HEAD") && publicAssets.has(path)) {
    return NextResponse.next();
  }

  // This project's preview shares the live database. Let staff sign in and
  // inspect real sheets, but never submit an API mutation from a preview.
  if (process.env.VERCEL_ENV === "preview" && path.startsWith("/api/") &&
      (!["GET","HEAD","OPTIONS"].includes(request.method) || path.startsWith("/api/cron/") ||
        ["/api/reports/weekly-update", "/api/reports/weekly-digest", "/api/reports/partner-report", "/api/availability/forecast-email"].includes(path)) && !path.startsWith("/api/auth/")) {
    return NextResponse.json({ error: "Preview only. Use Practice for simulated changes." },{status:403});
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths EXCEPT:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico
     * - manifest.json (PWA)
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|icon-.*\\.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
