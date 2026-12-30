import directory from "./admin-workspaces.json";

export type Workspace = keyof typeof directory;
export type Params = Record<string, string | string[] | undefined>;
export type SectionProps = {searchParams: Promise<Params>};
type View = {id: string; label: string; from?: string};
type Group = {title: string; views: View[]};

export function sectionFor(name: Workspace, query: Params) {
  const {heading, param} = directory[name];
  const groups: Group[] = directory[name].groups;
  const requested = query[param];
  const group = groups.find(g => g.views.some(v => v.id === requested)) ?? groups[0];
  const view = group.views.find(v => v.id === requested) ?? group.views[0];
  const href = (item: View) => "/admin/" + name +
    (item === groups[0].views[0] ? "" : "?" + param + "=" + item.id);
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
