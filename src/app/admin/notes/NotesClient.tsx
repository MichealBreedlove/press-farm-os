"use client";

import Image from "next/image";
import Link from "next/link";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, CheckSquare } from "lucide-react";
import { formatLocation, sanitizeLocation } from "@/lib/tasks/location";
import { todayPacific } from "@/lib/utils";

interface Note {
  id: string;
  date: string;
  text: string;
  category: string;
  /** Where it was taken — set by notes from the Planting Calendar's field walk. */
  location_place?: string | null;
  location_quadrant?: number | null;
  location_rows?: string | null;
  photo_urls?: string[] | null;
  /** The task made from the note, when there is one. */
  task_id?: string | null;
}

/** "Farm · Quadrant 1 · Rows 4" for a note that was taken somewhere; null for one that was not. */
function whereOf(note: Note): string | null {
  // The stored place is one of the four the tasks use; `sanitizeLocation` narrows the type.
  return formatLocation(sanitizeLocation(note));
}

const NOTE_CATEGORIES = [
  { value: "observation", label: "Observation" },
  { value: "season_update", label: "Season Update" },
  { value: "task", label: "To-Do" },
  { value: "harvest_note", label: "Harvest Note" },
  { value: "general", label: "General" },
];

export function NotesClient({ initialNotes }: { initialNotes: Note[] }) {
  const router = useRouter();
  const [notes, setNotes] = useState<Note[]>(initialNotes);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [text, setText] = useState("");
  const [category, setCategory] = useState("observation");
  const [date, setDate] = useState(todayPacific());
  const [filter, setFilter] = useState("all");

  async function addNote() {
    if (!text.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, text: text.trim(), category }),
      });
      if (res.ok) {
        const { data } = await res.json();
        setNotes((prev) => [data, ...prev]);
        setText("");
        setShowForm(false);
        router.refresh();
      }
    } catch {
      // Silently fail
    } finally {
      setSaving(false);
    }
  }

  async function deleteNote(id: string) {
    if (!confirm("Delete this note?")) return;
    try {
      const res = await fetch(`/api/notes/${id}`, { method: "DELETE" });
      if (res.ok) {
        setNotes((prev) => prev.filter((n) => n.id !== id));
        router.refresh();
      }
    } catch {
      // Silently fail
    }
  }

  const filtered = filter === "all" ? notes : notes.filter((n) => n.category === filter);

  // Note → task: one tap turns an observation into an open farm task.
  const [tasked, setTasked] = useState<Record<string, "pending" | "done" | "error">>({});
  async function makeTask(note: Note) {
    setTasked((prev) => ({ ...prev, [note.id]: "pending" }));
    try {
      // The note's own route: the task keeps the note's place and pictures, and is only made once.
      const res = await fetch(`/api/notes/${note.id}/task`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      const taskId: string | undefined = json.task?.id ?? json.task_id;
      if (taskId) {
        setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, task_id: taskId } : n)));
        if (res.ok) void fetch(`/api/tasks/${taskId}/translate`, { method: "POST", keepalive: true }).catch(() => {});
      }
      setTasked((prev) => ({ ...prev, [note.id]: taskId ? "done" : "error" }));
    } catch {
      setTasked((prev) => ({ ...prev, [note.id]: "error" }));
    }
  }

  const categoryColors: Record<string, string> = {
    observation: "badge-blue",
    season_update: "badge-orange",
    task: "badge-gold",
    harvest_note: "badge-green",
    general: "badge-gray",
  };

  return (
    <div className="space-y-4">
      {/* Filter pills */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          onClick={() => setFilter("all")}
          className={`text-xs px-3 py-1.5 rounded-full font-medium min-h-0 min-w-0 whitespace-nowrap transition-colors ${
            filter === "all" ? "bg-farm-green text-white" : "bg-farm-cream/60 text-farm-muted"
          }`}
        >
          All ({notes.length})
        </button>
        {NOTE_CATEGORIES.map((cat) => {
          const count = notes.filter((n) => n.category === cat.value).length;
          return (
            <button
              key={cat.value}
              onClick={() => setFilter(cat.value)}
              className={`text-xs px-3 py-1.5 rounded-full font-medium min-h-0 min-w-0 whitespace-nowrap transition-colors ${
                filter === cat.value ? "bg-farm-green text-white" : "bg-farm-cream/60 text-farm-muted"
              }`}
            >
              {cat.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Add button */}
      {!showForm && (
        <button
          onClick={() => setShowForm(true)}
          className="btn-primary w-full flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" />
          Add Note
        </button>
      )}

      {/* Add form */}
      {showForm && (
        <div className="card p-4 space-y-3">
          <h3 className="font-display text-sm text-farm-dark">New Note</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="form-label">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="form-label">Type</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="input-field"
              >
                {NOTE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="form-label">Note</label>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. Broccoli shoots are starting to bolt, 2-3 weeks left..."
              rows={3}
              className="input-field resize-none"
              autoFocus
            />
          </div>
          <div className="flex gap-2">
            <button onClick={addNote} disabled={saving} className="btn-primary flex-1">
              {saving ? "Saving..." : "Save"}
            </button>
            <button onClick={() => setShowForm(false)} className="btn-ghost flex-1">Cancel</button>
          </div>
        </div>
      )}

      {/* Notes list */}
      {filtered.length === 0 ? (
        notes.length === 0 ? (
          <div className="text-center py-10">
            <Image width={96} height={96} src="/assets/pressfarm/flowers/pansy.png" alt="" aria-hidden="true" className="mx-auto h-24 w-auto mb-4" />
            <h3 className="text-base font-semibold text-farm-dark">Start your field journal</h3>
            <p className="text-sm text-farm-muted mt-1.5 max-w-sm mx-auto">
              Quick observations save hours later. &ldquo;Mustard frills bolting&rdquo; or &ldquo;Borage flowering early&rdquo; — anything worth remembering.
            </p>
          </div>
        ) : (
          <p className="text-center text-farm-muted text-sm py-8">
            No notes match this filter.
          </p>
        )
      ) : (
        <div className="space-y-2">
          {filtered.map((note) => (
            <div key={note.id} className="card px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs text-farm-muted">
                      {new Date(note.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </span>
                    <span className={categoryColors[note.category] ?? "badge-gray"}>
                      {NOTE_CATEGORIES.find((c) => c.value === note.category)?.label ?? note.category}
                    </span>
                  </div>
                  <p className="text-sm text-farm-dark whitespace-pre-wrap break-words">{note.text}</p>
                  {whereOf(note) && <p className="text-[11px] text-farm-green mt-1">{whereOf(note)}</p>}
                  {(note.photo_urls ?? []).length > 0 && (
                    <ul className="flex flex-wrap gap-2 mt-2">
                      {(note.photo_urls ?? []).map((url) => (
                        <li key={url}>
                          <a href={url} target="_blank" rel="noreferrer" className="block relative w-16 h-16 rounded-lg overflow-hidden border border-farm-dark/10 bg-farm-cream">
                            <Image src={url} alt="Photo taken with the note" fill sizes="64px" className="object-cover" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {tasked[note.id] === "done" || note.task_id ? (
                  <Link href={note.task_id ? `/admin/tasks/${note.task_id}/edit` : "/admin/tasks"} className="text-[11px] font-medium text-farm-green hover:underline min-h-[44px] inline-flex items-center px-1 flex-shrink-0">
                    Task created ✓
                  </Link>
                ) : (
                  <button
                    onClick={() => makeTask(note)}
                    disabled={tasked[note.id] === "pending"}
                    className="text-farm-muted/70 hover:text-farm-green transition-colors min-h-[44px] min-w-[44px] inline-flex items-center justify-center disabled:opacity-50 flex-shrink-0"
                    title="Make a task from this note"
                    aria-label="Make a task from this note"
                  >
                    <CheckSquare className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={() => deleteNote(note.id)}
                  className="text-farm-muted/60 hover:text-red-500 transition-colors min-h-[44px] min-w-[44px] inline-flex items-center justify-center flex-shrink-0"
                  aria-label="Delete note"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
