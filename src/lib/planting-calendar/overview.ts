/** Read-side grouping; a planned planting is not an established crop. */
type OverviewPlanting = {
  status: string | null;
  harvest_start: string | null;
  harvest_end: string | null;
};

export function growingOverview<T extends OverviewPlanting>(rows: readonly T[], today: string) {
  const planned = rows.filter((p) => p.status === "planned");
  const established = rows.filter((p) => ["planted", "growing", "harvesting"].includes(p.status ?? ""));
  const harvesting = established.filter((p) => p.status === "harvesting");
  const expectedNow = established.filter((p) =>
    p.status !== "harvesting" && p.harvest_start && p.harvest_end &&
    p.harvest_start <= today && today <= p.harvest_end);
  const comingSoon = established.filter((p) => p.status !== "harvesting" &&
    p.harvest_start && p.harvest_start > today)
    .sort((a, b) => a.harvest_start!.localeCompare(b.harvest_start!));
  return { planned, established, harvesting, expectedNow, comingSoon };
}
