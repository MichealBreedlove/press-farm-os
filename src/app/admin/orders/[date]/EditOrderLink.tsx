"use client";

import Link from "next/link";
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
    <Link
      href={href}
      prefetch={false}
      onClick={(e) => {
        e.preventDefault();
        window.location.assign(`${href}?v=${Date.now()}`);
      }}
      className="flex items-center gap-1.5 text-xs text-pf-master-blue hover:text-pf-master-blue/80 transition-colors min-h-0"
    >
      <Pencil className="w-3.5 h-3.5" />
      Edit
    </Link>
  );
}
