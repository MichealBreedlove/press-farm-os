"use client";

import { useState } from "react";
import Link from "next/link";
import { Paperclip } from "lucide-react";
import { goesInReceiptEmail, needsReceipt } from "@/lib/receipts";
import type { ReceiptMonth } from "@/lib/receipts-server";

const money = (n: number) => `$${n.toFixed(2)}`;
const day = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * Review a month's receipts and send them. Each receipt has a tick — on =
 * it goes in the email. Sending takes two presses: "Send…" shows exactly
 * what will go and to whom, and only "Yes, send" sends it.
 */
export function ReceiptsReview({ data, label }: { data: ReceiptMonth; label: string }) {
  const [rows, setRows] = useState(data.expenses);
  const [recipient, setRecipient] = useState(data.recipient ?? "");
  const [sent, setSent] = useState(data.sent);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const going = rows.filter(goesInReceiptEmail);
  const inPerson = rows.filter((r) => r.receipt_in_person);
  const held = rows.filter((r) => r.receipt_path && r.receipt_send === false && !r.receipt_in_person);
  const missing = rows.filter(needsReceipt);
  const total = going.reduce((n, r) => n + r.amount, 0);

  async function toggle(id: string, tick: { receipt_send: boolean } | { receipt_in_person: boolean }) {
    setBusy(id);
    setMessage(null);
    try {
      const res = await fetch(`/api/expenses/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(tick) });
      if (!res.ok) throw new Error();
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...tick } : r)));
    } catch {
      setMessage({ kind: "error", text: "That tick did not save. Try again." });
    } finally {
      setBusy(null);
    }
  }

  async function send(test: boolean) {
    setBusy(test ? "test" : "send");
    setMessage(null);
    try {
      const res = await fetch("/api/expenses/receipts/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: data.month, test, again: !!sent, previousSentAt: sent?.sentAt, recipient: test ? undefined : recipient.trim() || undefined }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; sentAt?: string; to?: string; emails?: number; count?: number; total?: number };
      if (!res.ok) throw new Error(json.error ?? "The email could not be sent.");
      if (test) {
        setMessage({ kind: "ok", text: `Test sent to ${json.to} only. Nothing went to purchasing.` });
      } else {
        setSent({ sentAt: json.sentAt ?? new Date().toISOString(), to: json.to ?? recipient, count: json.count ?? going.length, total: json.total ?? total });
        setMessage({ kind: "ok", text: `Sent ${json.count} receipt${json.count === 1 ? "" : "s"} to ${json.to}${(json.emails ?? 1) > 1 ? ` in ${json.emails} emails` : ""}. You are copied.` });
      }
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "The email could not be sent." });
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  const row = (r: (typeof rows)[number], tick: "send" | "in-person") => (
    <li key={r.id} className="flex items-center gap-3 px-3 py-2 min-h-[52px]">
      <input
        type="checkbox"
        aria-label={tick === "send" ? `Send the ${r.vendor ?? "expense"} receipt of ${day(r.date)}` : `The ${r.vendor ?? "expense"} receipt of ${day(r.date)} was given in person`}
        checked={tick === "send" ? r.receipt_send !== false : r.receipt_in_person === true}
        disabled={busy === r.id}
        onChange={(e) => toggle(r.id, tick === "send" ? { receipt_send: e.target.checked } : { receipt_in_person: e.target.checked })}
        className="w-6 h-6 accent-farm-green flex-shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-farm-dark truncate">
          {r.vendor ?? "No vendor"} <span className="text-farm-muted">· {day(r.date)} · {r.category}</span>
        </p>
        {r.description && <p className="text-xs text-farm-muted truncate">{r.description}</p>}
      </div>
      <span className="text-sm font-semibold text-farm-dark tabular-nums flex-shrink-0">{money(r.amount)}</span>
      {r.receipt_path && (
        <a href={`/api/expenses/${r.id}/receipt`} target="_blank" rel="noreferrer" aria-label="Open the receipt" className="w-11 h-11 -mr-2 inline-flex items-center justify-center text-farm-green flex-shrink-0">
          <Paperclip className="w-4 h-4" aria-hidden="true" />
        </a>
      )}
    </li>
  );

  return (
    <div className="space-y-5">
      {sent && (
        <p className="rounded-xl bg-farm-green/10 border border-farm-green/30 px-3 py-2 text-sm text-farm-dark">
          {label} was sent {new Date(sent.sentAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })} to {sent.to}: {sent.count} receipt{sent.count === 1 ? "" : "s"}, {money(sent.total)}.
        </p>
      )}

      <section className="card p-4 space-y-2">
        <label className="form-label" htmlFor="receipts-to">Receipts go to</label>
        <input id="receipts-to" type="email" inputMode="email" autoComplete="off" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="name@pressnapavalley.com" className="input-field" />
        <p className="text-xs text-farm-muted">You are copied at {data.adminEmail}. Replies come to that address.</p>
      </section>

      <section>
        <h2 className="text-xs font-bold uppercase tracking-wider text-farm-muted mb-2">
          Going in the email · {going.length} · {money(total)}
        </h2>
        {going.length === 0 ? (
          <p className="text-sm text-farm-muted py-3">No ticked receipts in {label}.</p>
        ) : (
          <ul className="card divide-y divide-farm-dark/5">{going.map((r) => row(r, "send"))}</ul>
        )}
      </section>

      {held.length > 0 && (
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-farm-muted mb-2">Not being sent · {held.length}</h2>
          <ul className="card divide-y divide-farm-dark/5">{held.map((r) => row(r, "send"))}</ul>
          <p className="text-xs text-farm-muted mt-1">Tick one to put it back in the email.</p>
        </section>
      )}

      {inPerson.length > 0 && (
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-farm-muted mb-2">Given in person · {inPerson.length}</h2>
          <ul className="card divide-y divide-farm-dark/5">{inPerson.map((r) => row(r, "in-person"))}</ul>
          <p className="text-xs text-farm-muted mt-1">Purchasing already has these. They are not in the email.</p>
        </section>
      )}

      {missing.length > 0 && (
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-amber-800 mb-2">No receipt attached · {missing.length}</h2>
          <ul className="card divide-y divide-farm-dark/5">{missing.map((r) => row(r, "in-person"))}</ul>
          <p className="text-xs text-farm-muted mt-1">
            Attach them on <Link href={`/admin/expenses?month=${data.month}`} className="text-farm-green underline">Expenses</Link> (edit the expense), or tick one if you gave the receipt to purchasing in person. They are not in the email.
          </p>
        </section>
      )}

      {message && (
        <p role="status" className={message.kind === "ok" ? "text-sm text-farm-green" : "text-sm text-red-700"}>{message.text}</p>
      )}

      <section className="space-y-2">
        {confirming ? (
          <div className="rounded-xl border border-farm-green p-4 space-y-3">
            <p className="text-sm text-farm-dark">
              Send {going.length} receipt{going.length === 1 ? "" : "s"}, {money(total)}, to <strong>{recipient.trim()}</strong>?
              {sent ? " This month was already sent once." : ""}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => send(false)} disabled={busy === "send"} className="btn-primary flex-1">
                {busy === "send" ? "Sending…" : "Yes, send"}
              </button>
              <button type="button" onClick={() => setConfirming(false)} disabled={busy === "send"} className="flex-1 min-h-[44px] rounded-xl border border-farm-dark/20 text-sm text-farm-dark">
                Not yet
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} disabled={going.length === 0 || !recipient.trim() || busy !== null} className="btn-primary w-full disabled:opacity-50">
            {sent ? "Send again…" : "Send to purchasing…"}
          </button>
        )}
        <button type="button" onClick={() => send(true)} disabled={going.length === 0 || busy !== null} className="w-full min-h-[44px] rounded-xl border border-farm-green text-farm-green text-sm font-medium disabled:opacity-50">
          {busy === "test" ? "Sending the test…" : "Send a test to me only"}
        </button>
        <p className="text-xs text-farm-muted">Nothing is sent automatically. The reminders at month end only bring you here.</p>
      </section>
    </div>
  );
}
