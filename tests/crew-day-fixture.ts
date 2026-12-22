import type { BoardTask } from "@/lib/tasks/board";

export const demoDay = "2026-12-22";
export function crewTask(id: string, patch: Partial<BoardTask> = {}): BoardTask {
  return {
    id, title: "Pick carrots", title_es: "Cosechar zanahorias",
    type: "harvest", priority: 2, assignee_ids: ["crew"], assignee_names: ["Sam"],
    description: null, description_es: null, completed_at: null, completed_by_name: null,
    photo_urls: [], is_microgreen: false, subject: "Carrots", stage_index: null, stage_count: null,
    location_place: "farm", location_quadrant: 2, location_rows: "3", due_date: demoDay,
    due_time: "08:00:00", crop: { photo: null, unit: "bu" }, ...patch,
  };
}
