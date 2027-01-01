import directory from "./admin-workspaces.json";
import { exploreQuery } from "./admin-order-links";

export type Workspace = keyof typeof directory;
export type Params = Record<string, string | string[] | undefined>;
export type SectionProps = {searchParams: Promise<Params>};
type View = {id: string; label: string; from?: string};
type Group = {title: string; views: View[]};

// Only the current section owns these filters. A link to another section starts clean.
const filterKeys: Partial<Record<Workspace, string[]>> = {
  growing: ["panel", "view", "run", "week", "start", "basis", "option"],
  reports: ["period", "view", "page", "days", "week", "live", "year", "quarter", "window", "category"],
  orders: ["month"],
};

export function sectionFor(name: Workspace, query: Params, active?: string) {
  const {heading, param} = directory[name];
  const groups: Group[] = directory[name].groups;
  const requested = active ?? query[param];
  const group = groups.find(g => g.views.some(v => v.id === requested)) ?? groups[0];
  const view = group.views.find(v => v.id === requested) ?? group.views[0];
  const href = (item: View) => {
    if (item === view && name === "orders" && view.id === "explore") {
      return "/admin/orders?" + exploreQuery(query);
    }
    const params = new URLSearchParams();
    if (item !== groups[0].views[0]) params.set(param, item.id);
    if (item === view) {
      for (const key of filterKeys[name] ?? []) {
        const value = query[key];
        if (typeof value === "string" && value) params.set(key, value);
      }
    }
    return "/admin/" + name + (params.size ? "?" + params.toString() : "");
  };
  return {heading, groups, group, view, href};
}

// Forward only scalar values to a view. Repeated selector keys fall back to the overview.
export function filters(query: Params) {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string" && key !== "section") result[key] = value;
  }
  return Promise.resolve(result);
}
