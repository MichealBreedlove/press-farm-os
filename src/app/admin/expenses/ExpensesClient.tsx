"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EXPENSE_CATEGORIES } from "@/lib/constants";
import { splitExpenseCategory } from "@/lib/expenses";
import { Pencil, Trash2, Plus, X, Check, Paperclip, Camera } from "lucide-react";
import { readReceipt, uploadReceipt, type UploadedReceipt } from "@/lib/receipt-upload";

interface Expense {
  id: string;
  date: string;
  category: string;
  description: string | null;
  amount: number;
  vendor: string | null;
  receipt_path?: string | null;
  receipt_name?: string | null;
  /** Ticked = this receipt goes in the month's email. */
  receipt_send?: boolean | null;
  /** Ticked = handed to purchasing in person: nothing to attach or send. */
  receipt_in_person?: boolean | null;
}

interface Props {
  /** The month on screen (YYYY-MM) — where a new receipt is filed and what the review link opens. */
  month: string;
  /** Pre-fill for new expenses — today when viewing the current month. */
  defaultDate: string;
  expenses: Expense[];
  totalByCategory: Record<string, number>;
  grandTotal: number;
}

export function ExpensesClient({ month, defaultDate, expenses, totalByCategory, grandTotal }: Props) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Receipt on the expense being added or edited: undefined = leave as it is, null = take it off.
  const [receipt, setReceipt] = useState<UploadedReceipt | null | undefined>(undefined);
  const [receiptSend, setReceiptSend] = useState(true);
  const [receiptInPerson, setReceiptInPerson] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptNote, setReceiptNote] = useState<string | null>(null);
  const [ticking, setTicking] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    date: defaultDate,
    categories: [EXPENSE_CATEGORIES[0]] as string[],
    description: "",
    vendor: "",
    amount: "",
  });

  // Known vendors for autocomplete
  const knownVendors = Array.from(new Set(expenses.map((e) => e.vendor).filter(Boolean))) as string[];

  function resetForm() {
    setForm({ date: defaultDate, categories: [EXPENSE_CATEGORIES[0]], description: "", vendor: "", amount: "" });
    setEditingId(null);
    setShowForm(false);
    setError(null);
    setReceipt(undefined);
    setReceiptSend(true);
    setReceiptInPerson(false);
    setReceiptNote(null);
  }

  /**
   * A receipt was photographed or picked: save the file, read it, and open
   * the form with what was read. With the form already open the file is
   * attached to that expense and only its empty fields are filled.
   */
  async function handleReceiptFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setReceiptNote(null);
    setReceiptBusy(true);
    try {
      const saved = await uploadReceipt(file, month);
      setReceipt(saved);
      if (!showForm) {
        setEditingId(null);
        setReceiptSend(true);
        setReceiptInPerson(false);
        setShowForm(true);
      }
      setReceiptNote("Saved. Reading the receipt…");
      const { fields, notice } = await readReceipt(saved);
      if (fields) {
        setForm((f) => ({
          date: fields.date && !editingId ? fields.date : f.date,
          categories: fields.category && !editingId ? [fields.category] : f.categories,
          description: f.description || fields.description || "",
          vendor: f.vendor || fields.vendor || "",
          amount: f.amount || (fields.amount ? String(fields.amount) : ""),
        }));
        setReceiptNote("Read from the receipt — check each field before saving.");
      } else {
        setReceiptNote(notice ?? "Saved. Fill in the details below.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The receipt could not be saved.");
    } finally {
      setReceiptBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  /** Save one receipt tick ("send to purchasing" or "given in person") on a saved expense. */
  async function saveTick(exp: Expense, tick: { receipt_send: boolean } | { receipt_in_person: boolean }) {
    setTicking(exp.id);
    setError(null);
    try {
      const res = await fetch(`/api/expenses/${exp.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tick),
      });
      if (!res.ok) throw new Error("That did not save. Try again.");
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not save.");
    } finally {
      setTicking(null);
    }
  }

  function toggleCategory(cat: string) {
    setForm((f) => {
      const has = f.categories.includes(cat);
      const next = has ? f.categories.filter((c) => c !== cat) : [...f.categories, cat];
      return { ...f, categories: next.length > 0 ? next : [cat] };
    });
  }

  function startEdit(exp: Expense) {
    setForm({
      date: exp.date,
      categories: (() => {
        const cats = splitExpenseCategory(exp.category);
        return cats.length > 0 ? cats : ["Other"];
      })(),
      description: exp.description ?? "",
      vendor: exp.vendor ?? "",
      amount: String(exp.amount),
    });
    setEditingId(exp.id);
    setShowForm(true);
    setError(null);
    setReceipt(undefined);
    setReceiptSend(exp.receipt_send !== false);
    setReceiptInPerson(exp.receipt_in_person === true);
    setReceiptNote(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = parseFloat(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter an amount greater than $0");
      return;
    }
    setSaving(true);
    try {
      const body = {
        date: form.date,
        category: form.categories.join(", "),
        description: form.description || null,
        vendor: form.vendor || null,
        amount,
        receipt_send: receiptSend,
        receipt_in_person: receiptInPerson,
        // Only sent when a file was just attached or taken off.
        ...(receipt === undefined ? {} : receipt === null ? { receipt_path: null } : { receipt_path: receipt.path, receipt_name: receipt.name, receipt_type: receipt.type }),
      };

      const url = editingId ? `/api/expenses/${editingId}` : "/api/expenses";
      const method = editingId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? `Failed to save (${res.status})`);
      }
      resetForm();
      startTransition(() => router.refresh());
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this expense?")) return;
    setDeleting(id);
    setError(null);
    try {
      const res = await fetch(`/api/expenses/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? `Failed to delete (${res.status})`);
      }
      if (editingId === id) resetForm();
      startTransition(() => router.refresh());
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDeleting(null);
    }
  }

  // Every stored category string gets a card — including multi-category
  // expenses ("Seeds, Soil"), so the cards always add up to the total.
  const categoriesWithData = Object.keys(totalByCategory)
    .filter((c) => totalByCategory[c])
    .sort((a, b) => totalByCategory[b] - totalByCategory[a]);

  return (
    <div className="space-y-4">
      {/* Summary cards */}
      {categoriesWithData.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {categoriesWithData.map((cat) => (
            <div key={cat} className="card p-3">
              <p className="text-xs text-farm-muted">{cat}</p>
              <p className="text-base font-semibold text-farm-dark mt-0.5">
                ${totalByCategory[cat].toFixed(2)}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Total */}
      <div className="bg-pf-master-orange/8 border border-pf-master-orange/20 rounded-xl p-4 flex justify-between items-center">
        <span className="text-sm font-medium text-orange-800">Total Expenses</span>
        <span className="text-lg font-bold text-orange-900">${grandTotal.toFixed(2)}</span>
      </div>

      {error && !showForm && <p className="text-xs text-red-600">{error}</p>}

      {/* One picker for both ways in: the phone offers the camera or a file (a PDF saved from a store's site). */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => handleReceiptFile(e.target.files?.[0])}
      />

      {/* Add buttons */}
      {!showForm && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={receiptBusy}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            <Camera className="w-4 h-4" /> {receiptBusy ? "Saving the receipt…" : "Add a receipt (photo or file)"}
          </button>
          <button
            type="button"
            onClick={() => { resetForm(); setShowForm(true); }}
            className="w-full min-h-[44px] rounded-xl border border-farm-green text-farm-green text-sm font-medium flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" /> Add an expense without a receipt
          </button>
          <Link href={`/admin/expenses/receipts?month=${month}`} className="block text-center text-sm text-farm-green underline underline-offset-2 min-h-[44px] leading-[44px]">
            Review this month&apos;s receipts and send
          </Link>
        </div>
      )}

      {/* Add/Edit form */}
      {showForm && (
        <form onSubmit={handleSave} className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm text-farm-dark">
              {editingId ? "Edit Expense" : "New Expense"}
            </h3>
            <button type="button" onClick={resetForm} className="text-farm-muted min-h-0 min-w-0 p-1">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="form-label">Date</label>
              <input type="date" required value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                className="input-field" />
            </div>
            <div>
              <label className="form-label">Amount ($)</label>
              <input type="number" required min="0.01" step="0.01" value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                placeholder="0.00" className="input-field" />
            </div>
          </div>

          <div>
            <label className="form-label">Categories</label>
            <div className="flex flex-wrap gap-1.5">
              {EXPENSE_CATEGORIES.map((cat) => {
                const selected = form.categories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium min-h-0 transition-colors ${
                      selected
                        ? "bg-farm-green text-white"
                        : "bg-farm-cream/60 text-farm-muted hover:bg-gray-200"
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="form-label">Vendor</label>
            <input type="text" value={form.vendor}
              onChange={(e) => setForm((f) => ({ ...f, vendor: e.target.value }))}
              placeholder="e.g. Amazon, Home Depot"
              list="vendor-suggestions"
              className="input-field" />
            <datalist id="vendor-suggestions">
              {knownVendors.map((v) => <option key={v} value={v} />)}
            </datalist>
          </div>

          <div>
            <label className="form-label">Description</label>
            <input type="text" value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="What was purchased..."
              className="input-field" />
          </div>

          {/* Receipt */}
          <div className="rounded-xl border border-farm-dark/10 p-3 space-y-2">
            {(() => {
              const existing = editingId ? expenses.find((x) => x.id === editingId) : null;
              const shownName = receipt ? receipt.name : receipt === null ? null : (existing?.receipt_path ? (existing.receipt_name ?? "Receipt on file") : null);
              return shownName ? (
                <div className="flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-farm-green flex-shrink-0" aria-hidden="true" />
                  <span className="text-sm text-farm-dark truncate flex-1">{shownName}</span>
                  <button type="button" onClick={() => setReceipt(null)} className="text-xs text-farm-muted underline min-h-[36px] px-1">
                    Remove
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={receiptBusy}
                  className="w-full min-h-[44px] rounded-lg border border-dashed border-farm-green/50 text-farm-green text-sm flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4" /> {receiptBusy ? "Saving the receipt…" : "Attach a receipt (photo or file)"}
                </button>
              );
            })()}
            {receiptNote && <p className="text-xs text-farm-muted">{receiptNote}</p>}
            <label className="flex items-center gap-2 min-h-[44px] text-sm text-farm-dark">
              <input type="checkbox" checked={receiptInPerson} onChange={(e) => setReceiptInPerson(e.target.checked)} className="w-5 h-5 accent-farm-green" />
              Receipt given to purchasing in person
            </label>
            {!receiptInPerson && (
              <label className="flex items-center gap-2 min-h-[44px] text-sm text-farm-dark">
                <input type="checkbox" checked={receiptSend} onChange={(e) => setReceiptSend(e.target.checked)} className="w-5 h-5 accent-farm-green" />
                Send this receipt to purchasing at month end
              </label>
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <button type="submit" disabled={saving || isPending || receiptBusy} className="btn-primary w-full">
            {saving ? "Saving..." : editingId ? "Update Expense" : "Save Expense"}
          </button>
        </form>
      )}

      {/* Expense list */}
      <div className="space-y-2">
        {expenses.length === 0 && (
          <p className="text-center text-sm text-farm-muted py-8">No expenses logged for this month.</p>
        )}
        {expenses.map((exp) => (
          <div key={exp.id} className="card px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {exp.category.split(", ").map((cat) => (
                    <span key={cat} className="badge-gray">{cat}</span>
                  ))}
                  {exp.vendor && <span className="text-xs text-farm-green font-medium">{exp.vendor}</span>}
                  <span className="text-xs text-farm-muted">
                    {new Date(exp.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </span>
                </div>
                {exp.description && (
                  <p className="text-sm text-farm-dark/80 mt-1 truncate">{exp.description}</p>
                )}
                <p className="text-base font-semibold text-farm-dark mt-1">${exp.amount.toFixed(2)}</p>
                <div className="flex items-center flex-wrap gap-x-3 mt-1">
                  {exp.receipt_path ? (
                    <a href={`/api/expenses/${exp.id}/receipt`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-farm-green underline min-h-[36px]">
                      <Paperclip className="w-3.5 h-3.5" aria-hidden="true" /> Receipt
                    </a>
                  ) : !exp.receipt_in_person ? (
                    <span className="text-xs text-amber-800">No receipt</span>
                  ) : null}
                  {!exp.receipt_in_person && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-farm-dark min-h-[44px]">
                      <input
                        type="checkbox"
                        checked={exp.receipt_send !== false}
                        disabled={ticking === exp.id}
                        onChange={() => saveTick(exp, { receipt_send: exp.receipt_send === false })}
                        className="w-[18px] h-[18px] accent-farm-green"
                      />
                      Send to purchasing
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1.5 text-xs text-farm-dark min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={exp.receipt_in_person === true}
                      disabled={ticking === exp.id}
                      onChange={() => saveTick(exp, { receipt_in_person: !exp.receipt_in_person })}
                      className="w-[18px] h-[18px] accent-farm-green"
                    />
                    Given in person
                  </label>
                </div>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => startEdit(exp)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-farm-muted/60 hover:text-farm-green transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(exp.id)}
                  disabled={deleting === exp.id}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-farm-muted/60 hover:text-red-500 transition-colors"
                >
                  {deleting === exp.id ? <span className="text-xs">...</span> : <Trash2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
