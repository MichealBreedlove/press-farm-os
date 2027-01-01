import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createHash } from "node:crypto";
import { fetchAllRows } from "@/lib/fetch-all";
import { parseDeliveryRows } from "@/lib/delivery-csv";
import { saveDeliveryLogs } from "@/lib/delivery-save";
import * as XLSX from "xlsx";

// Bound workbook size before parsing.
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const preview = searchParams.get("preview") === "true";

  let formData: FormData;
  try { formData = await request.formData(); }
  catch { return NextResponse.json({ error: "Invalid form data" }, { status: 400 }); }

  const file = formData.get("file") as File | null;
  if (!file || typeof file === "string") return NextResponse.json({ error: "No file uploaded" }, { status: 400 });

  if (file.size > MAX_IMPORT_BYTES) {
    return NextResponse.json({ error: "File is too large (10 MB max)" }, { status: 413 });
  }
  const admin = createAdminClient(auth.user?.id);
  type Named = { id: string; name: string };
  const catalog = (table: "restaurants" | "items") =>
    fetchAllRows<Named>((from, to) => admin.from(table).select("id, name").order("id").range(from, to));
  const [restaurants, items] = await Promise.all([catalog("restaurants"), catalog("items")]);
  if (restaurants.error || items.error) {
    return NextResponse.json({ error: "Could not verify the catalog and kitchens. Try again." }, { status: 503 });
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(await file.arrayBuffer(), { type: "array", raw: true, cellDates: false });
  } catch {
    return NextResponse.json({ error: "Please upload a readable delivery CSV or tracking spreadsheet." }, { status: 422 });
  }
  const legacy = workbook.SheetNames.find(n => n.trim().toUpperCase().includes("DELIVERY"));
  const sheet = workbook.Sheets[legacy ?? workbook.SheetNames[0]];
  if (!sheet) return NextResponse.json({ error: "No delivery sheet found." }, { status: 422 });
  let logs;
  try {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: true });
    logs = parseDeliveryRows(rows, restaurants.data, items.data, !!legacy);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Check the delivery file." }, { status: 422 });
  }

  // Recompute the exact plan on confirmation. The RPC rechecks versions,
  // line identity, lock state and operation under the same transaction.
  const check = await saveDeliveryLogs(admin, logs, "preview");
  if (check instanceof NextResponse) return check;
  const plan = logs.map((g, i) => ({ ...g, action: check.actions[i] }));
  const token = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
  const format = legacy ? "legacy-delivery-tracker" : "deliveries-csv";
  if (preview) {
    return NextResponse.json({
      token, format, deliveries: plan.length, lines: check.lines,
      sample: plan.map(g => ({ key: g.delivery_date + "::" + g.restaurant, count: g.lines.length,
        status: g.status, action: g.action })),
    });
  }
  if (formData.get("token") !== token) {
    return NextResponse.json({ error: "Preview this file again before importing. No changes were made." }, { status: 409 });
  }
  const saved = await saveDeliveryLogs(admin, plan, "import");
  if (saved instanceof NextResponse) return saved;
  return NextResponse.json({
    format, importedDeliveries: saved.deliveries.length, importedLines: saved.lines, lineErrors: 0, skipped: 0,
  });
}
