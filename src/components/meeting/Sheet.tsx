import type { ReactNode } from "react";

/**
 * One landscape letter page, drawn as SVG so it looks the same on a phone and
 * on paper, and its colours print without turning on "background graphics".
 * Units are points: 792 × 612, y down.
 */

export const PAGE_W = 792;
export const PAGE_H = 612;
export const INK = {
  green: "#2F4F2F",
  grey: "#666666",
  paleGreen: "#E8EFE6",
  path: "#E0D6C2",
  building: "#BDBDBD",
  gold: "#8A6D1E",
};

interface TextProps {
  x: number;
  y: number;
  size: number;
  children: string;
  bold?: boolean;
  fill?: string;
  anchor?: "start" | "middle" | "end";
  /** Turned a quarter so it reads upward. */
  up?: boolean;
}

export function T({ x, y, size, children, bold, fill = "#000", anchor = "start", up }: TextProps) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={bold ? 700 : 400} fill={fill} textAnchor={anchor} transform={up ? `rotate(-90 ${x} ${y})` : undefined}>
      {children}
    </text>
  );
}

export function Sheet({ title, subtitle, page, footer, children }: { title: string; subtitle: string; page: string; footer: string; children: ReactNode }) {
  return (
    <svg
      viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
      role="img"
      aria-label={`${title}. ${subtitle}`}
      className="meeting-sheet block h-auto w-full bg-white shadow-sm"
      fontFamily="Arial, Helvetica, sans-serif"
    >
      <rect width={PAGE_W} height={58} fill={INK.green} />
      <T x={30} y={35} size={22} bold fill="#fff">{title}</T>
      <T x={30} y={51} size={11} fill="#fff">{subtitle}</T>
      <T x={PAGE_W - 30} y={35} size={9} anchor="end" fill="#fff">{page}</T>
      {children}
      <T x={30} y={PAGE_H - 14} size={8} fill={INK.grey}>{footer}</T>
    </svg>
  );
}

/** Page size and one-sheet-per-page rules. Rendered only with sheets, so other pages keep the portrait default. */
export function SheetPrintStyle() {
  return (
    <style>{`
@media print {
  @page { size: letter landscape; margin: 0.3in; }
  .pb-20 { padding-bottom: 0 !important; }
  .min-h-screen { min-height: 0 !important; }
  .meeting-sheets { max-width: none !important; padding: 0 !important; }
  .meeting-sheets > * + * { margin-top: 0 !important; }
  .meeting-sheet { box-shadow: none !important; width: 100% !important; height: 7.8in !important; break-inside: avoid; }
  .meeting-sheet + .meeting-sheet { break-before: page; }
}`}</style>
  );
}
