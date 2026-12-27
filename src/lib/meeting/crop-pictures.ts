/**
 * The crop picture sheet (/admin/meeting/crop-pictures): one picture for each
 * part of a crop that is harvested, with a tick for "print this one".
 *
 * The list is DATA in farm_settings `crop_pictures`, never in this public
 * repo; what is ticked is kept apart in `crop_picture_picks`, so ticking can
 * never damage the list.
 */

export const CROP_PICTURES_KEY = "crop_pictures";
export const CROP_PICKS_KEY = "crop_picture_picks";

export interface CropPicture {
  id: string;
  name: string;
  /** What is picked: "Flower", "Leaves", "Pods, 1 to 3 inches". */
  part: string;
  /** One more line under the part: an estimated size, or which plant it comes from. */
  detail?: string;
  group: string;
  photo: string | null;
  /** Who took it and under which licence, printed under the picture. */
  credit?: string;
  /** Why the picture is only a close match ("Same species, not this variety"). */
  close?: string;
  /** Not known yet whether this is harvested: the page asks. */
  ask?: boolean;
}

export interface CropPicks {
  /** Ticked: prints. */
  on: string[];
  /** Answered "not harvested": off the sheet until put back. */
  no: string[];
}

const PHOTO_PREFIXES = ["/assets/pressfarm/", "https://rxdfjaseilmjvcwamqyk.supabase.co/storage/v1/object/public/item-photos/"];
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function isSheetPhoto(url: unknown): url is string {
  return typeof url === "string" && !url.includes("..") && PHOTO_PREFIXES.some((p) => url.startsWith(p));
}

/**
 * Photos shown from the site that owns them, for in-house printing only: this
 * site keeps no copy, so none can sit at a public address here. They are put
 * on the list by hand, never through the page, and must skip next/image's
 * optimizer, which would serve a copy to anyone.
 */
const LINKED_PREFIXES = ["https://i0.wp.com/marylandgrows.umd.edu/", "https://blogger.googleusercontent.com/img/"];
export function isLinkedPhoto(url: unknown): url is string {
  return typeof url === "string" && !url.includes("..") && LINKED_PREFIXES.some((p) => url.startsWith(p));
}

/** Throws on a value that is not a list, so a damaged list is never shown as an empty one. */
export function parseCropPictures(value: string | null | undefined): CropPicture[] {
  if (!value) return [];
  const raw: unknown = JSON.parse(value);
  if (!Array.isArray(raw)) throw new Error("The crop picture list is not a list");
  const seen = new Set<string>();
  return raw.flatMap((r): CropPicture[] => {
    const id = text(r?.id, 40);
    const name = text(r?.name, 80);
    if (!id || !name || seen.has(id)) return [];
    seen.add(id);
    return [{
      id,
      name,
      part: text(r.part, 80),
      group: text(r.group, 60) || "Other",
      photo: isSheetPhoto(r.photo) || isLinkedPhoto(r.photo) ? r.photo : null,
      ...(text(r.detail, 60) ? { detail: text(r.detail, 60) } : {}),
      ...(text(r.credit, 160) ? { credit: text(r.credit, 160) } : {}),
      ...(text(r.close, 120) ? { close: text(r.close, 120) } : {}),
      ...(r.ask === true ? { ask: true } : {}),
    }];
  });
}

/** Until something is ticked by hand, everything known to be harvested that has a picture is ticked. Unknown ids are dropped. */
export function parseCropPicks(value: string | null | undefined, list: CropPicture[]): CropPicks {
  const start = { on: list.filter((c) => !c.ask && c.photo).map((c) => c.id), no: [] };
  if (!value) return start;
  try {
    return cleanCropPicks(JSON.parse(value), list) ?? start;
  } catch {
    return start;
  }
}

/** Null when the shape is wrong. An id in both lists counts as not harvested. */
export function cleanCropPicks(value: unknown, list: CropPicture[]): CropPicks | null {
  const v = value as Partial<CropPicks> | null;
  if (!v || !Array.isArray(v.on) || !Array.isArray(v.no)) return null;
  const on = new Set<unknown>(v.on);
  const no = new Set<unknown>(v.no);
  return {
    on: list.filter((c) => on.has(c.id) && !no.has(c.id)).map((c) => c.id),
    no: list.filter((c) => no.has(c.id)).map((c) => c.id),
  };
}

export interface CropGroup { name: string; crops: CropPicture[] }

/** Groups in the order the list first names them. */
export function groupCrops(list: CropPicture[]): CropGroup[] {
  const groups = new Map<string, CropPicture[]>();
  for (const c of list) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  return Array.from(groups, ([name, crops]) => ({ name, crops }));
}

/** Pictures across, and heights in inches, of the two sizes on a letter page. */
export const SHEET_SIZES = {
  small: { label: "12 to a page", across: 3, photo: 1.68, row: 2.36 },
  large: { label: "6 to a page", across: 2, photo: 2.36, row: 3.04 },
} as const;
export type SheetSize = keyof typeof SHEET_SIZES;

/** Printable height for pictures and headings, in inches, below the page's own title line. */
export const PAGE_ROOM = 9.9;
export const HEADING_ROOM = 0.36;

export interface SheetRow { heading: string | null; crops: CropPicture[] }

/** Rows of pictures laid onto pages. A heading stays with its first row, and is repeated when its group runs on. */
export function cropPages(list: CropPicture[], size: SheetSize): SheetRow[][] {
  const { across, row } = SHEET_SIZES[size];
  const pages: SheetRow[][] = [];
  let left = 0;
  for (const group of groupCrops(list)) {
    for (let i = 0; i < group.crops.length; i += across) {
      const first = i === 0;
      if (left < row + (first ? HEADING_ROOM : 0)) {
        pages.push([]);
        left = PAGE_ROOM;
      }
      const page = pages[pages.length - 1];
      const heading = first ? group.name : page.length === 0 ? `${group.name}, continued` : null;
      page.push({ heading, crops: group.crops.slice(i, i + across) });
      left -= row + (heading ? HEADING_ROOM : 0);
    }
  }
  return pages;
}
