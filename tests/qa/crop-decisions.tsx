import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { CropDecisions } from "@/app/admin/meeting/decisions/CropDecisions";
import { SEASONS, type DecisionGroup } from "@/lib/meeting/crop-decisions";

/** Made-up crops, unless the test hands over the real groups. Saves are kept on window.saves. */
const made: DecisionGroup[] = SEASONS.map((s, g) => ({
  key: s.key, label: s.label, months: s.months,
  crops: Array.from({ length: 4 + g * 10 }, (_, i) => ({
    id: `${s.key}:crop ${i}`, crop: i === 2 ? "Crop 2 with a very long name (backup if there is none of the other)" : `Crop ${i}`,
    lines: Array.from({ length: 1 + (i % 3) }, (_, l) => ({ what: ["flowers", "or pods", "and LG tendrils"][l]!, week: 170, months: [400, 730, 0], year: 12345 })),
  })),
}));
const w = window as unknown as { groups?: DecisionGroup[]; notes?: string[]; saves: unknown[]; fail: boolean };
w.saves = [];
w.fail = false;
window.fetch = async (_url, init) => {
  w.saves.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify(w.fail ? { error: "no" } : { success: true }), { status: w.fail ? 500 : 200 });
};
createRoot(document.getElementById("root")!).render(
  <main className="min-h-screen pb-24"><CropDecisions groups={w.groups ?? made} startAnswers={{ "winter:crop 1": "no" }} notes={w.notes ?? ["A note."]} year={2027} asOf="Dec 27, 2026" /></main>,
);
