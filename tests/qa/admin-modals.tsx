import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { PhotoPicker } from "@/components/admin/PhotoPicker";
import { MatchPhotosDialog } from "@/app/admin/items/photos/MatchPhotosDialog";
import { LostReasonModal } from "@/components/admin/microgreens/LostReasonModal";
import { TerminateDistributeModal } from "@/components/admin/microgreens/TerminateDistributeModal";
import { RestaurantWordmark } from "@/components/shared/RestaurantWordmark";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";

function Sample() {
  const [modal, setModal] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [result, setResult] = useState("");
  const close = () => setModal("");
  return (
    <main>
      <RestaurantWordmark name="Press Bar" size="sm" />
      <PhotoPicker value={photo} onChange={setPhoto} />
      <output>{photo}</output>
      <button onClick={() => setModal("matches")}>Review photos</button>
      <button onClick={() => setModal("loss")}>Report loss</button>
      <button onClick={() => setModal("terminate")}>End tray</button>
      <p>{result}</p>
      <MatchPhotosDialog
        open={modal === "matches"} onClose={close}
        onApplied={(n) => setResult(`Matched ${n}`)}
      />
      <LostReasonModal
        open={modal === "loss"} trayCount={2} onClose={close}
        onConfirm={async (reason) => setResult(`Reported ${reason}`)}
      />
      <TerminateDistributeModal
        open={modal === "terminate"} onClose={close} onDone={() => setResult("Tray ended")}
        trayId="fixture" trayLabel="T1" cropName="Pea" hasItemLink
        defaultMonth="2026-11" defaultValue={12}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Sample />);
