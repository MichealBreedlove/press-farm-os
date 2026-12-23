"use client";

import { Pencil } from "lucide-react";

/**
 * "Edit" on an admin order card.
 *
 * Opens the editor with a full page load and a one-off `?v=` stamp, so the
 * editor can never be handed a remembered copy of the order (client router
 * cache, prefetch, data cache). A remembered copy is what made a second edit
 * open without the lines the first edit had just saved (2026-11-30).
 */
export function EditOrderLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      onClick={(event) => {
        // Stamp at activation time and let the browser follow the link.
        const target = new URL(event.currentTarget.href);
        target.searchParams.set("v", String(Date.now()));
        event.currentTarget.href = target.href;
      }}
      className="flex items-center gap-1.5 text-xs text-pf-master-blue hover:text-pf-master-blue/80 transition-colors min-h-0"
    >
      <Pencil className="w-3.5 h-3.5" />
      Edit
    </a>
  );
}
