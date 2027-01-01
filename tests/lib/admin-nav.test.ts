import { describe, it, expect } from "vitest";
import { ADMIN_NAV_SECTIONS, adminNavFor, resolveActiveHref, resolveBottomNavHref, ADMIN_TABS, adminSheetSections } from "@/lib/admin-nav";

describe("resolveActiveHref", () => {
  it("picks the most specific href", () => {
    expect(resolveActiveHref("/admin/reports")).toBe("/admin/reports");
    expect(resolveActiveHref("/admin/reports/executive")).toBe("/admin/reports");
    expect(resolveActiveHref("/admin/items/audit")).toBe("/admin/items/tools");
    expect(resolveActiveHref("/admin/items/abc-123")).toBe("/admin/items");
  });

  it("maps Growing's member pages back to the Growing entry", () => {
    expect(resolveActiveHref("/admin/growing")).toBe("/admin/growing");
    for (const route of ["field-guide","supplies","reconciliation","farm-plan"]) {
      expect(resolveActiveHref("/admin/"+route)).toBe("/admin/growing");
    }
    expect(resolveActiveHref("/admin/crop-plan")).toBe("/admin/growing");
    expect(resolveActiveHref("/admin/microgreens/trays/abc")).toBe("/admin/growing");
    expect(resolveActiveHref("/admin/planter-boxes/new")).toBe("/admin/growing");
  });

  it("does not prefix-match unrelated paths", () => {
    expect(resolveActiveHref("/admin/ordersx")).toBeNull();
    expect(resolveActiveHref("/order")).toBeNull();
  });
});

describe("bottom navigation after consolidation", () => {
  it("selects a visible parent without changing the detailed directory", () => {
    for (const tool of ["tools", "review", "photos", "data", "audit", "bulk-fill"]) {
      const path = "/admin/items/" + tool;
      expect(resolveActiveHref(path)).toBe("/admin/items/tools");
      expect(resolveBottomNavHref(path)).toBe("/admin/items");
    }
    expect(resolveBottomNavHref("/admin/reports/labor-efficiency")).toBe("/admin/reports");
    expect(resolveBottomNavHref("/admin/settings/emails")).toBe("/admin/settings");
    expect(resolveBottomNavHref("/admin/inbox/archived")).toBe("/admin/tasks");
    expect(resolveBottomNavHref("/admin/notes")).toBe("/admin/settings");
    expect(resolveBottomNavHref("/admin/deliveries/2026-11-30")).toBe("/admin/orders");
    expect(resolveBottomNavHref("/admin/items-other")).toBeNull();
  });

  it("keeps every directory entry reachable from the five tabs or five More links", () => {
    const visible = [...ADMIN_TABS, ...adminSheetSections().flatMap(s => s.links)].map(l => l.href);
    for (const link of ADMIN_NAV_SECTIONS.flatMap(s => s.links)) {
      expect(visible).toContain(resolveBottomNavHref(link.href));
    }
  });
});

describe("adminNavFor", () => {
  it("honours hideFrom per surface", () => {
    const sheet = adminNavFor("sheet").flatMap((s) => s.links.map((l) => l.href));
    const settings = adminNavFor("settings").flatMap((s) => s.links.map((l) => l.href));
    expect(sheet).toContain("/admin/settings");
    expect(sheet).not.toContain("/admin/settings/emails");
    expect(settings).toContain("/admin/settings/emails");
    expect(settings).not.toContain("/admin/settings");
  });

  it("keeps the menu to nine links and puts unused pages away without losing them", () => {
    const sheet = adminNavFor("sheet").flatMap((s) => s.links.map((l) => l.href));
    expect(sheet).toHaveLength(9);
    expect(sheet).toContain("/admin/items"); // Micheal 2026-12-20: editing an item must be one tap from More
    expect(adminNavFor("sheet").map((s) => s.title)).toEqual(["Kitchen", "Farm", "Finances", "Setup"]);
    expect(sheet).not.toContain("/admin/labor");
    const settings = adminNavFor("settings").flatMap((s) => s.links.map((l) => l.href));
    for (const href of ["/admin/labor", "/admin/inbox", "/admin/notes", "/admin/forecast", "/admin/foraging-calendar", "/admin/event-requests", "/admin/items"]) {
      expect(settings).toContain(href);
    }
  });

  it("keeps Growing on the bar and lists nothing twice in the More sheet", () => {
    expect(ADMIN_TABS.map((t) => t.label)).toEqual(["Today", "Tasks", "Orders", "Availability", "Growing"]);
    const sheet = adminSheetSections().flatMap((s) => s.links.map((l) => l.href));
    expect(sheet).toEqual(["/admin/calendar", "/admin/expenses", "/admin/reports", "/admin/settings", "/admin/items"]);
    for (const t of ADMIN_TABS) expect(sheet).not.toContain(t.href);
  });

  it("keeps the owner highlighted on bookmarked and detail screens", () => {
    expect(resolveActiveHref("/admin/briefing")).toBe("/admin/dashboard");
    expect(resolveActiveHref("/admin/deliveries/2026-12-30")).toBe("/admin/orders");
    expect(resolveActiveHref("/admin/weekly-update")).toBe("/admin/availability");
    expect(resolveActiveHref("/admin/forecast-review")).toBe("/admin/growing");
    expect(resolveActiveHref("/admin/meeting/print")).toBe("/admin/reports");
  });

  it("has no duplicate hrefs across sections", () => {
    const all = ADMIN_NAV_SECTIONS.flatMap((s) => s.links.map((l) => l.href));
    expect(new Set(all).size).toBe(all.length);
  });
});
