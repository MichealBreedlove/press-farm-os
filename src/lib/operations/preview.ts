/** The preview and local app can use the same database as production.
 * Keep all new operational saves server-side and opt in only on the live release.
 */
export function previewOnly(): boolean {
  return process.env.VERCEL_ENV !== "production";
}
