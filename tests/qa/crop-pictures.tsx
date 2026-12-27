import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { CropPictureSheet } from "@/app/admin/meeting/crop-pictures/CropPictureSheet";
import { parseCropPicks, type CropPicture } from "@/lib/meeting/crop-pictures";

/** Made-up crops, unless the test hands over a list. Saves are kept on window.saves. */
const photo = "/assets/pressfarm/items/moonshadow.jpg";
const made: CropPicture[] = Array.from({ length: 16 }, (_, i) => ({
  id: `c${i}`, name: `Crop ${i}`, part: i % 2 ? "Leaves" : "Flowers", group: i < 7 ? "Flowers" : "Leaves", photo: i === 9 ? null : photo, ...(i === 8 ? { ask: true } : {}),
}));
const w = window as unknown as { crops?: CropPicture[]; saves: unknown[]; prints: number; showPictures: boolean };
w.saves = [];
w.prints = 0;
w.showPictures = true;
window.print = () => { w.prints++; };
window.fetch = async (_url, init) => {
  w.saves.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({ success: true }), { status: 200 });
};
const list = w.crops ?? made;
createRoot(document.getElementById("root")!).render(
  <main className="min-h-screen pb-24"><CropPictureSheet crops={list} startPicks={parseCropPicks(null, list)} /></main>,
);
