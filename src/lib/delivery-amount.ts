/** DECIMAL(10,2) columns. A blank entry must never become zero. */
export function validDeliveryAmount(value: unknown, allowZero: boolean): boolean {
  if (typeof value !== "number" && typeof value !== "string") return false;
  const s = String(value).trim();
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(s) &&
    Number(s) < 100_000_000 && (allowZero || Number(s) > 0);
}
