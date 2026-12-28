"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";

/** Edit and Delete for one task on the board (delete asks once more, in place). */
export function TaskManageButtons({ taskId, title, editHref, canDelete, bilingual = false }: { taskId: string; title: string; editHref: string; canDelete: boolean; bilingual?: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setAsking(false);
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const button = "min-h-[44px] px-3 rounded-lg text-sm font-medium border bg-white inline-flex items-center gap-1.5 disabled:opacity-50";
  return (
    <div className="mt-2">
      {asking ? (
        <div className="rounded-xl bg-farm-cream p-3 space-y-2">
          <p className="text-sm font-medium">Delete this task for everyone?{bilingual && <span lang="es" className="block">¿Borrar esta tarea para todos?</span>}</p>
          <div className="flex gap-2">
            <button type="button" onClick={remove} disabled={busy} className={`${button} border-red-200 text-red-700`}>{busy ? "Deleting…" : "Yes, delete"}</button>
            <button type="button" onClick={() => setAsking(false)} disabled={busy} className={`${button} border-farm-dark/15 text-farm-dark`}>Keep it</button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Link href={editHref} aria-label={`Edit ${title}`} className={`${button} border-farm-dark/15 text-farm-dark`}>
            <Pencil className="w-4 h-4" aria-hidden="true" /> Edit
          </Link>
          {canDelete && (
            <button type="button" onClick={() => setAsking(true)} aria-label={`Delete ${title}`} className={`${button} border-red-200 text-red-700`}>
              <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete
            </button>
          )}
        </div>
      )}
      {failed && <p role="alert" className="text-sm text-red-700 mt-1.5">Couldn&apos;t delete — try again.</p>}
    </div>
  );
}
