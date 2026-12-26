/** Text fitting for the SVG sheets: SVG does not wrap or shrink text itself. Widths are estimates on the wide side. */

const charWidth = (bold: boolean) => (bold ? 0.6 : 0.54);

export const textWidth = (text: string, size: number, bold = false) => text.length * size * charWidth(bold);

/** The largest size from `max` down to `min` that fits; shortened with "…" when even `min` does not. */
export function fitText(text: string, width: number, max: number, min: number, bold = false): { text: string; size: number } {
  if (textWidth(text, max, bold) <= width) return { text, size: max };
  const size = Math.floor((width / (text.length * charWidth(bold))) * 10) / 10;
  if (size >= min) return { text, size };
  const room = Math.floor(width / (min * charWidth(bold)));
  return { text: room < 2 ? "" : `${text.slice(0, room - 1).trimEnd()}…`, size: min };
}

/** Breaks text at spaces so each line fits; a single long word keeps its own line. */
export function wrapText(text: string, width: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && textWidth(`${last} ${word}`, size, bold) <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}
