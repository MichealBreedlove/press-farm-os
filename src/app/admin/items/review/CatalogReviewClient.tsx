"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CATEGORY_LABELS } from "@/lib/constants";
import { unusedIds, type ReviewRow } from "@/lib/catalog-review";

const categoryLabel = (key: string) => (CATEGORY_LABELS as Record<string, string>)[key] ?? key;

export function CatalogReviewClient({ rows: initial }: { rows: ReviewRow[] }) {
  const [rows, setRows] = useState(initial);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [lastArchived, setLastArchived] = useState<ReviewRow[]>([]);

  const unused = useMemo(() => unusedIds(rows), [rows]);
  const groups = useMemo(() => {
    const map = new Map<string, ReviewRow[]>();
    for (const r of rows) map.set(r.category, [...(map.get(r.category) ?? []), r]);
    return Array.from(map.entries());
  }, [rows]);

  function toggle(id: string) {
    setConfirming(false);
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function send(ids: string[], action: "archive" | "unarchive") {
    const res = await fetch("/api/items/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, action }),
    });
    const body = (await res.json().catch(() => ({}))) as { updated?: number; error?: string };
    if (!res.ok) throw new Error(body.error ?? "Could not save");
    return body.updated ?? 0;
  }

  async function archiveTicked() {
    const ids = Array.from(ticked);
    setBusy(true);
    setMessage(null);
    try {
      const updated = await send(ids, "archive");
      const gone = rows.filter((r) => ticked.has(r.id));
      setRows(rows.filter((r) => !ticked.has(r.id)));
      setLastArchived(gone);
      setTicked(new Set());
      setMessage({ tone: "ok", text: `Archived ${updated} item${updated === 1 ? "" : "s"}. They are off the catalog and the order forms.` });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not archive" });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  async function undo() {
    setBusy(true);
    try {
      await send(lastArchived.map((r) => r.id), "unarchive");
      setRows((prev) => [...prev, ...lastArchived].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
      setLastArchived([]);
      setMessage({ tone: "ok", text: "Put back." });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not undo" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-farm-muted leading-relaxed">
        Tick what you no longer grow, then archive. An archived item leaves the catalog and the order forms; nothing is
        deleted, and it can be brought back from the catalog list (Show archived). Items with a note under them are still
        in use somewhere — read the note before ticking.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-secondary text-sm"
          disabled={unused.length === 0}
          onClick={() => { setConfirming(false); setTicked(new Set(unused)); }}
        >
          Tick the {unused.length} with no use found
        </button>
        <button type="button" className="btn-secondary text-sm" disabled={ticked.size === 0} onClick={() => { setConfirming(false); setTicked(new Set()); }}>
          Clear ticks
        </button>
      </div>

      {message && (
        <div className={`card p-3 text-sm flex items-center justify-between gap-3 ${message.tone === "ok" ? "text-farm-green" : "text-red-800"}`} role="status">
          <span>{message.text}</span>
          {message.tone === "ok" && lastArchived.length > 0 && (
            <button type="button" className="underline underline-offset-2 text-farm-dark flex-shrink-0 min-h-[44px]" disabled={busy} onClick={undo}>
              Undo
            </button>
          )}
        </div>
      )}

      {rows.length === 0 && <p className="card p-4 text-sm text-farm-muted">Every active item has been delivered at least once.</p>}

      {groups.map(([category, list]) => (
        <section key={category} aria-label={categoryLabel(category)}>
          <h2 className="text-xs font-bold uppercase tracking-wider text-farm-muted mb-2">
            {categoryLabel(category)} · {list.length}
          </h2>
          <ul className="card divide-y divide-farm-dark/5">
            {list.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                <input
                  id={`rv-${r.id}`}
                  type="checkbox"
                  className="mt-1 h-5 w-5 flex-shrink-0 accent-farm-green"
                  checked={ticked.has(r.id)}
                  onChange={() => toggle(r.id)}
                />
                <label htmlFor={`rv-${r.id}`} className="flex-1 min-w-0 cursor-pointer">
                  <span className="block text-sm text-farm-dark">{r.name}</span>
                  {r.reasons.length === 0 ? (
                    <span className="block text-xs text-farm-muted">No use found</span>
                  ) : (
                    r.reasons.map((reason) => (
                      <span key={reason.key} className="block text-xs text-amber-800">{reason.text}</span>
                    ))
                  )}
                </label>
                <Link href={`/admin/items/${r.id}`} className="text-xs text-farm-green underline underline-offset-2 flex-shrink-0 min-h-[44px] inline-flex items-center">
                  Open
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {ticked.size > 0 && (
        <div className="sticky bottom-20 z-10 card p-3 flex items-center justify-between gap-3 shadow-lg">
          <span className="text-sm text-farm-dark">{ticked.size} ticked</span>
          {confirming ? (
            <span className="flex items-center gap-2">
              <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn-primary text-sm" disabled={busy} onClick={archiveTicked}>
                {busy ? "Archiving…" : `Yes, archive ${ticked.size}`}
              </button>
            </span>
          ) : (
            <button type="button" className="btn-primary text-sm" onClick={() => setConfirming(true)}>
              Archive ticked…
            </button>
          )}
        </div>
      )}
    </div>
  );
}
