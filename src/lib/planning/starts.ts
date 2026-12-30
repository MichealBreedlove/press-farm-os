/** A manager enters the transplant target for one sowing. Divide it among
 * occupied row segments, never across dates. Tenths keep manual drafts exact.
 * Largest remainders win the last plants, with ties in field planning order. */
type Placement = { label: string; feet: number };
export function validStarts(n: number) {
  return Number.isInteger(n) && n >= 1 && n <= 1_000_000;
}

export function splitStarts(starts: number, locations: readonly Pick<Placement,"feet">[]): number[] | null {
  if (!validStarts(starts) || !locations.length || starts < locations.length) return null;
  const lengths = locations.map(l => Math.round(l.feet * 10));
  if (lengths.some(n => !Number.isSafeInteger(n) || n <= 0)) return null;
  const total = lengths.reduce((sum, n) => sum + n, 0);
  const counts = lengths.map(n => Math.floor(starts * n / total));
  const extra = starts - counts.reduce((sum, n) => sum + n, 0);
  const order = lengths.map((n,i) => ({ i, remainder: (starts * n) % total }))
    .sort((a,b) => b.remainder - a.remainder || a.i - b.i);
  for (const { i } of order.slice(0, extra)) counts[i]++;
  // Do not silently claim a strip of field space that receives no plants.
  return counts.every(n => n > 0) ? counts : null;
}

export const splitProblem = "This split leaves a row without a start. Check the plant count, weekly target or row choice.";
export const startsLabel = (n: number) => n.toLocaleString("en-US") + (n === 1 ? " start" : " starts");

export function rowLabels(locations: readonly Placement[], counts?: number[] | null) {
  return locations.map((l,i) => l.label + " · " + l.feet + " ft" +
    (counts ? " · " + startsLabel(counts[i]) : "")).join(", ");
}
