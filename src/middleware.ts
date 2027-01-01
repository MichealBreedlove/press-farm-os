import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // This project's preview shares the live database. Let staff sign in and
  // inspect real sheets, but never submit an API mutation from a preview.
  const path = request.nextUrl.pathname;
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
     * - public folder files
     * - manifest.json (PWA)
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|icon-.*\\.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
