import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { ExpensesClient } from "@/app/admin/expenses/ExpensesClient";
import { ReceiptsReview } from "@/app/admin/expenses/receipts/ReceiptsReview";

/** Made-up expenses. A PATCH is kept in sessionStorage, because the stub's router.refresh() reloads the page. */
const start = [
  { id: "soil", date: "2026-12-04", vendor: "Soil Yard", category: "Soil", description: "Potting soil", amount: 100, receipt_path: null, receipt_name: null, receipt_type: null, receipt_send: true, receipt_in_person: false },
  { id: "tool", date: "2026-12-06", vendor: "Tool Shop", category: "Equipment", description: "Sprayer", amount: 50, receipt_path: "2026-12/tool-1.pdf", receipt_name: "tool.pdf", receipt_type: "application/pdf", receipt_send: true, receipt_in_person: false },
];

function Expenses() {
  const [rows] = useState<typeof start>(() => JSON.parse(sessionStorage.getItem("rows") ?? "null") ?? start);
  useEffect(() => {
    window.fetch = async (url, init) => {
      const id = String(url).split("/").pop();
      const patch = JSON.parse(String(init?.body));
      sessionStorage.setItem("rows", JSON.stringify(rows.map((r) => (r.id === id ? { ...r, ...patch } : r))));
      return new Response(JSON.stringify({ expense: {} }), { status: 200 });
    };
  }, [rows]);
  return <ExpensesClient month="2026-12" defaultDate="2026-12-26" expenses={rows} totalByCategory={{ Soil: 100, Equipment: 50 }} grandTotal={150} />;
}

function Review() {
  useEffect(() => {
    window.fetch = async () => new Response("{}", { status: 200 });
  }, []);
  return <ReceiptsReview label="December 2026" data={{ month: "2026-12", expenses: start, recipient: "purchasing@example.com", adminEmail: "admin@example.com", sent: null }} />;
}

createRoot(document.getElementById("root")!).render(<main className="p-4">{location.search === "?review" ? <Review /> : <Expenses />}</main>);
