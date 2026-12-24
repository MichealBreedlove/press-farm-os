"use client";

import { useState } from "react";
import { KitchenChoice } from "@/app/signup/KitchenChoice";
import { WorkspaceGuide } from "@/components/shared/WorkspaceGuide";
import type { GuideKind } from "@/lib/workspace-guide";

const roles: Record<GuideKind, string> = {
  chef: "Chef", harvest: "Harvest crew", tasks: "Farm hand", head: "Head farm hand",
  receiver: "Receiver", events: "Events", liaison: "Liaison", manager: "Farm manager",
};
const kitchens = [
  { id: "press", name: "PRESS" }, { id: "understudy", name: "Understudy" },
  { id: "bar", name: "PRESS Bar" }, { id: "events", name: "Events" },
];

export function Orientation() {
  const [role, setRole] = useState<GuideKind>("chef");
  const [kitchen, setKitchen] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  return <main id="main" className="mx-auto max-w-2xl space-y-5 px-4 py-6 text-farm-dark">
    <h1 className="font-serif text-4xl">First shift</h1>
    <label className="block font-semibold">Practice a role
      <select className="mt-2 block min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3"
        value={role} onChange={e => {
          setRole(e.target.value as GuideKind);
          setKitchen("");
          setConfirmed(false);
        }}>
        {Object.entries(roles).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select>
    </label>
    <p className="text-sm">Practice here without creating an account. Your manager sets your actual access.</p>
    {role === "chef" && <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="text-xl font-semibold">Choose your kitchen</h2>
      <p className="text-sm">Each chef signs in separately. Everyone in the kitchen adds to the same order for that delivery day.</p>
      <KitchenChoice sample restaurants={kitchens} restaurantId={kitchen} confirmed={confirmed}
        onKitchen={id => { setKitchen(id); setConfirmed(false); }} onConfirm={setConfirmed} />
      {confirmed && <p role="status" className="font-semibold text-farm-green-dark">
        Ready for {kitchens.find(k => k.id === kitchen)?.name}. Check the delivery date before adding items.
      </p>}
    </section>}
    <WorkspaceGuide key={role} kind={role} bilingual sample />
  </main>;
}
