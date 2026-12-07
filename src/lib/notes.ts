/**
 * Farm notes — turning a note into a task. Pure; tested in
 * tests/lib/notes.test.ts.
 */

import { sanitizeLocation } from "@/lib/tasks/location";
import { sanitizeTaskPhotoUrls } from "@/lib/tasks/photos";

export interface NoteForTask {
  text: string;
  location_place: string | null;
  location_quadrant: number | null;
  location_rows: string | null;
  photo_urls: string[] | null;
}

const TITLE_MAX = 90;

/**
 * The task a note becomes: its first line (or first sentence) is the title,
 * the whole note the detail when there is more to it; same place, same
 * pictures. A hand-made task with nobody picked — it is for anyone.
 */
export function taskFromNote(note: NoteForTask, dueDate: string) {
  const text = note.text.trim();
  const firstLine = text.split(/\r?\n/)[0]!.trim();
  const sentence = /^(.{12,}?[.!?])\s/.exec(firstLine)?.[1] ?? firstLine;
  let title = sentence.length <= TITLE_MAX ? sentence : `${sentence.slice(0, TITLE_MAX - 1).replace(/\s+\S*$/, "")}…`;
  title = title.replace(/[.]$/, "") || "Note from the field walk";
  return {
    title,
    description: text === title || text === `${title}.` ? null : text,
    type: "custom" as const,
    source: "manual" as const,
    due_date: dueDate,
    priority: 2,
    ...sanitizeLocation(note),
    photo_urls: sanitizeTaskPhotoUrls(note.photo_urls),
    assignee_ids: [] as string[],
    assigned_to: null,
  };
}
