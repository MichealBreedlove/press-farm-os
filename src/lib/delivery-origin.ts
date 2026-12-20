/** UUIDv8 PFEX marks an explicitly added delivery extra. Older/unmarked rows
 * may be reclassified order rows; their quantity belongs to the delivery log. */
export function isAddedExtra(row: { id?: string; is_bonus?: boolean | null; added_as_extra?: boolean | null }): boolean {
  return row.is_bonus === true && (row.added_as_extra ?? /^50464558-[a-f0-9]{4}-8[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/i.test(row.id ?? ""));
}
