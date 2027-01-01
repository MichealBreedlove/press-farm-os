import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminSections } from "@/components/admin/AdminSections";
import { filters, sectionFor, type Workspace } from "@/lib/admin-workspaces";
import directory from "@/lib/admin-workspaces.json";

const config = createRequire(import.meta.url)("../next.config.js");

describe("admin sections", () => {
  it("maps all former pages to reachable views and leaves detail routes intact", async () => {
    const aliases: {source:string; destination:string; permanent:boolean}[] = await config.redirects();
    expect(new Set(aliases.map(rule => rule.source)).size).toBe(26);
    for (const rule of aliases) {
      expect(rule.permanent).toBe(false);
      expect(rule.source).toMatch(/^\/admin\/[a-z/-]+$/);
      expect(existsSync("src/app" + rule.source + "/View.tsx")).toBe(true);
      expect(existsSync("src/app" + rule.source + "/page.tsx")).toBe(false);
      const url = new URL(rule.destination,"https://example.org");
      expect(existsSync("src/app" + url.pathname + "/page.tsx")).toBe(true);
      const name = url.pathname.split("/")[2] as Workspace;
      const {view} = sectionFor(name,Object.fromEntries(url.searchParams));
      expect("/admin/" + view.from).toEqual(rule.source);
    }
    for (const path of ["deliveries/[date]","meeting/print","meeting/decisions","orders/[date]"]) {
      expect(existsSync("src/app/admin/"+path+"/page.tsx")).toBe(true);
    }
  });

  it("links every view to the right content, with one current page", () => {
    for (const name of Object.keys(directory) as Workspace[]) {
      const {groups, href} = sectionFor(name,{});
      for (const item of groups.flatMap(group => group.views)) {
        const target = new URL(href(item), "https://example.org");
        expect(sectionFor(name,Object.fromEntries(target.searchParams)).view.id).toBe(item.id);
        const html = renderToStaticMarkup(<AdminSections name={name} active={item.id} />);
        expect(html.match(/aria-current="page"/g)).toHaveLength(1);
        expect(html).toContain('href="' + href(item) + '"');
      }
    }
  });

  it("keeps filters on the current section and group without passing them to siblings", () => {
    const query = { period: "2026-11", view: "activity", page: "2", print: "1" };
    const html = renderToStaticMarkup(<AdminSections name="reports" active="operations" query={query} />);
    const filtered = 'href="/admin/reports?section=operations&amp;period=2026-11&amp;view=activity&amp;page=2"';
    expect(html.split(filtered)).toHaveLength(3);
    expect(html).toContain('href="/admin/reports?section=performance"');
    expect(html).not.toContain("print=1");
    const stock = renderToStaticMarkup(<AdminSections name="growing" active="supplies" query={{view:"sowings"}} />);
    expect(stock).toContain('href="/admin/growing?section=supplies&amp;view=sowings"');
    expect(stock).toContain('href="/admin/growing?section=counts"');
  });

  it("uses the first repeated search filter consistently on the active Explore link", () => {
    const query = { q: ["peas & mint", "pepper"], period: ["custom", "week"], month: "2026-11" };
    const html = renderToStaticMarkup(<AdminSections name="orders" active="explore" query={query} />);
    expect(html).toContain('href="/admin/orders?view=explore&amp;period=custom&amp;q=peas+%26+mint"');
    expect(html).not.toContain("month=");
    expect(html).not.toContain("pepper");
  });

  it("keeps report and planting filters separate from the chosen section", async () => {
    const query = {period:"2026-10",view:"activity",page:"2",print:"1"};
    expect(await filters({...query,section:"operations"})).toEqual(query);
    expect(sectionFor("growing",{section:"supplies",view:"sowings"}).view.id).toBe("supplies");
    expect(sectionFor("reports",{section:["items","weekly"]}).view.id).toBe("overview");
    expect(sectionFor("settings",{section:"unknown"}).view.id).toBe("users");
    expect(sectionFor("orders",{view:"deliveries",month:"2026-12"}).view.id).toBe("deliveries");
  });
});
