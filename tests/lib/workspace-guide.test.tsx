import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { workspaceGuide, type GuideKind } from "@/lib/workspace-guide";
import { WorkspaceGuide } from "@/components/shared/WorkspaceGuide";

describe("role-specific onboarding", () => {
  it("gives every portal meaningful steps and a clear caution", () => {
    const kinds: GuideKind[] = ["manager","harvest","tasks","head","receiver","chef","events","liaison"];
    for (const kind of kinds) {
      const guide = workspaceGuide(kind);
      expect(guide.steps.length).toBeGreaterThanOrEqual(3);
      expect(guide.warning.length).toBeGreaterThan(20);
      expect(guide.title).toBeTruthy();
    }
  });
  it("preserves order additions and distinct kitchen portions, plus shortages and extras", () => {
    expect(workspaceGuide("chef").steps.join(" ")).toContain("Add to order");
    const harvest = workspaceGuide("harvest");
    expect(harvest.steps.join(" ")).toContain("each kitchen");
    expect(harvest.steps.join(" ")).toContain("Extra Items");
    expect(harvest.warning).toContain("shortages");
    expect(workspaceGuide("receiver").warning).toContain("locks");
    expect(workspaceGuide("manager").warning).toContain("Monday at 4 PM Pacific");
  });
  it("uses translated instructions for farm hands and bilingual head farm hand help", () => {
    expect(workspaceGuide("harvest", "es").steps.join(" ")).toContain("cada cocina");
    expect(workspaceGuide("tasks", "es").steps.join(" ")).toContain("Deshacer");
    const html = renderToStaticMarkup(<WorkspaceGuide kind="head" bilingual />);
    expect(html).toContain('lang="es"');
    expect(html).toContain("Ayuda en español");
  });
  it("uses non-mutating disclosure, not a form or navigation trap", () => {
    const html = renderToStaticMarkup(<WorkspaceGuide kind="chef" />);
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("href=");
  });
  it("keeps shortcut access scoped to the existing portal", () => {
    for (const kind of ["harvest","tasks","head","receiver","chef","events","liaison"] as const) {
      expect(renderToStaticMarkup(<WorkspaceGuide kind={kind} />)).not.toContain('href="/admin/');
    }
    expect(renderToStaticMarkup(<WorkspaceGuide kind="manager" />)).toContain('href="/admin/orders"');
    expect(renderToStaticMarkup(<WorkspaceGuide kind="receiver" />)).toContain('href="/receiver/archive"');
  });
});
