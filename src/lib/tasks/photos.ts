/**
 * Task photo URL validation. A task's `photo_urls` may only hold public
 * objects in this project's storage bucket (what the upload flow returns),
 * so a crafted request can't make the Farm Hand page load an arbitrary URL.
 */

export const MAX_TASK_PHOTOS = 4;

// "notes" = pictures taken with a field-walk note; a task made from such a
// note carries the note's pictures, so a task may point at either folder.
const TASK_PHOTO_URL =
  /^https:\/\/rxdfjaseilmjvcwamqyk\.supabase\.co\/storage\/v1\/object\/public\/item-photos\/(?:tasks|notes)\/[A-Za-z0-9._-]+$/;
const NOTE_PHOTO_URL =
  /^https:\/\/rxdfjaseilmjvcwamqyk\.supabase\.co\/storage\/v1\/object\/public\/item-photos\/notes\/[A-Za-z0-9._-]+$/;

function clean(input: unknown, allowed: RegExp, max: number): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const v of input) {
    if (typeof v !== "string" || !allowed.test(v) || out.includes(v)) continue;
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

export function sanitizeTaskPhotoUrls(input: unknown): string[] {
  return clean(input, TASK_PHOTO_URL, MAX_TASK_PHOTOS);
}

export const MAX_NOTE_PHOTOS = 4;

/** A farm note's `photo_urls`: only pictures uploaded to the notes folder. */
export function sanitizeNotePhotoUrls(input: unknown): string[] {
  return clean(input, NOTE_PHOTO_URL, MAX_NOTE_PHOTOS);
}
