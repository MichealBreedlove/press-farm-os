/** Match the seed ledger's numeric(10,2) precision. Shift decimal digits
 * before rounding so a value like 1.005 stays on the half-cent boundary. */
export function seedLogAmount(amount: number): number | null {
  if (!Number.isFinite(amount) || amount < 0.005 || amount >= 100_000_000) return null;
  const cents = Math.round(Number(String(amount) + "e2"));
  return cents > 0 && cents < 10_000_000_000 ? cents / 100 : null;
}
