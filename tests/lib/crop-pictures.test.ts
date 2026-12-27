import { describe, expect, it } from "vitest";
import { cleanCropPicks, cropPages, HEADING_ROOM, isLinkedPhoto, isSheetPhoto, PAGE_ROOM, parseCropPicks, parseCropPictures, SHEET_SIZES, type CropPicture } from "@/lib/meeting/crop-pictures";

const PHOTO = "/assets/pressfarm/items/a.jpg";
const crop = (id: string, over: Partial<CropPicture> = {}): CropPicture => ({ id, name: id, part: "Flowers", group: "Flowers", photo: PHOTO, ...over });
const many = (n: number, group: string) => Array.from({ length: n }, (_, i) => crop(`${group}-${i}`, { group }));

describe("parseCropPictures", () => {
  it("keeps good entries once and drops pictures from other sites", () => {
    const list = parseCropPictures(JSON.stringify([
      crop("a"), crop("a"), { id: "b" }, crop("c", { photo: "https://evil.example/x.jpg" }), crop("d", { ask: true, detail: "About 4 in across", close: "Not this variety" }),
    ]));
    expect(list.map((c) => c.id)).toEqual(["a", "c", "d"]);
    expect(list[1].photo).toBeNull();
    expect(list[2]).toMatchObject({ ask: true, detail: "About 4 in across", close: "Not this variety" });
  });
  it("keeps a linked photo, which the page itself can't add", () => {
    const linked = "https://blogger.googleusercontent.com/img/b/x/s1000/a.JPG";
    expect(parseCropPictures(JSON.stringify([crop("a", { photo: linked })]))[0].photo).toBe(linked);
    expect(isLinkedPhoto(PHOTO)).toBe(false);
    expect(isLinkedPhoto("https://i0.wp.com/evil.example/a.jpg")).toBe(false);
    expect(isSheetPhoto(linked)).toBe(false);
  });
  it("throws on a damaged list instead of showing an empty one", () => {
    expect(() => parseCropPictures("{oops")).toThrow();
    expect(() => parseCropPictures("{}")).toThrow();
    expect(parseCropPictures(null)).toEqual([]);
  });
});

describe("picks", () => {
  const list = [crop("a"), crop("b", { ask: true }), crop("c", { photo: null })];
  it("starts with what is harvested and has a picture", () => {
    expect(parseCropPicks(null, list)).toEqual({ on: ["a"], no: [] });
  });
  it("keeps an empty choice empty, drops unknown ids, and lets a No win", () => {
    expect(parseCropPicks('{"on":[],"no":[]}', list)).toEqual({ on: [], no: [] });
    expect(cleanCropPicks({ on: ["b", "a", "zzz"], no: ["b"] }, list)).toEqual({ on: ["a"], no: ["b"] });
    expect(cleanCropPicks({ on: "a" }, list)).toBeNull();
  });
});

describe("cropPages", () => {
  it.each(["small", "large"] as const)("never overfills a %s page and prints every crop once", (size) => {
    const list = [...many(7, "One"), ...many(1, "Two"), ...many(29, "Three")];
    const pages = cropPages(list, size);
    for (const page of pages) {
      expect(page.reduce((h, r) => h + SHEET_SIZES[size].row + (r.heading ? HEADING_ROOM : 0), 0)).toBeLessThanOrEqual(PAGE_ROOM);
      expect(page[0].heading).toBeTruthy();
    }
    expect(pages.flat().flatMap((r) => r.crops)).toEqual(list);
  });
  it("fits 12 small or 6 large pictures on a page", () => {
    expect(cropPages(many(12, "One"), "small")).toHaveLength(1);
    expect(cropPages(many(6, "One"), "large")).toHaveLength(1);
    expect(cropPages([], "small")).toEqual([]);
  });
});
