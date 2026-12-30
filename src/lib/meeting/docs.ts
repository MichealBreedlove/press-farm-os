/**
 * The documents on the Meeting Documents page (/admin/meeting). To add one,
 * add an entry here; if it is drawn by /admin/meeting/print, also add its key
 * to SHEET_KEYS and a case on that page.
 */

/** Documents drawn as landscape sheets by /admin/meeting/print. */
export const SHEET_KEYS = ["farm-map", "planter-boxes", "planting-calendar"] as const;
export type SheetKey = (typeof SHEET_KEYS)[number];

export interface MeetingDoc {
  key: string;
  title: string;
  description: string;
  /** Page that shows the document. The Print button opens it with ?print=1. */
  href: string;
  paper: "landscape" | "portrait";
}

export const sheetHref = (...keys: SheetKey[]) => `/admin/meeting/print?doc=${keys.join(",")}`;

export const MEETING_DOCS: MeetingDoc[] = [
  { key: "executive", title: "Executive summary", description: "Yearly P&L, revenue by restaurant, expenses and top items on one page", href: "/admin/reports?section=executive", paper: "portrait" },
  { key: "income", title: "Income statement (P&L)", description: "The latest quarter: revenue, expenses, farmer pay and net income", href: "/admin/reports?section=income", paper: "portrait" },
  { key: "farm-map", title: "Farm map", description: "Overview and one page per quadrant, with what is in each row now", href: sheetHref("farm-map"), paper: "landscape" },
  { key: "farm-map-summer", title: "Farm map, summer plan", description: "The same map with what is planned to be in each row on July 20", href: `${sheetHref("farm-map")}&map=summer`, paper: "landscape" },
  { key: "planter-boxes", title: "Planter box maps", description: "PRESS back garden and Under-Study, with what is in each box now", href: sheetHref("planter-boxes"), paper: "landscape" },
  { key: "planting-calendar", title: "Planting calendar", description: "Every row from January to December, one page per quadrant, then every planter box, with each row’s estimated yield, then a table of each crop’s estimated yield by month and week", href: sheetHref("planting-calendar"), paper: "landscape" },
  { key: "decisions", title: "Crop decisions", description: "What each crop should give in each season, by week, by month and for the year, with a Yes or No box for each", href: "/admin/meeting/decisions", paper: "landscape" },
  { key: "crop-pictures", title: "Crop pictures", description: "A picture of each item you harvest. Tick the ones to print", href: "/admin/meeting/crop-pictures", paper: "portrait" },
];

/** Adds ?print=1, which opens the print window once the page has loaded. */
export function printHref(href: string): string {
  return `${href}${href.includes("?") ? "&" : "?"}print=1`;
}

/** "farm-map,planter-boxes" → known sheets, in page order, each once. */
export function parseSheetKeys(value: string | string[] | undefined): SheetKey[] {
  const wanted = new Set((Array.isArray(value) ? value.join(",") : (value ?? "")).split(","));
  return SHEET_KEYS.filter((k) => wanted.has(k));
}
