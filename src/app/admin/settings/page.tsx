import { AdminSections } from "@/components/admin/AdminSections";
import { sectionFor, type SectionProps } from "@/lib/admin-workspaces";
import UsersView from "@/app/admin/settings/users/View";
import EmailsView from "@/app/admin/settings/emails/View";
import DataCheckView from "@/app/admin/settings/data-check/View";
import SuggestionsView from "@/app/admin/settings/suggestions/View";
import { adminNavFor } from "@/lib/admin-nav";
import { PutAwayList } from "@/components/admin/PutAwayList";

const tools = adminNavFor("settings").flatMap(section =>
  section.key === "stored" ? section.links : section.links.filter(link => link.href.startsWith("/admin/items"))
);

export const dynamic = "force-dynamic";

// Render only the selected view. Each keeps its own access check and data reads.
export default async function SettingsPage({ searchParams }: SectionProps) {
  const query = await searchParams;
  const { view } = sectionFor("settings", query);

  function content() {
    switch (view.id) {
      case "emails": return <EmailsView />;
      case "data-check": return <DataCheckView />;
      case "suggestions": return <SuggestionsView />;
      default: return <UsersView />;
    }
  }

  return <>
    <header className="page-header print-hide print:hidden">
      <h1 className="page-title">Settings</h1>
    </header>
    <AdminSections name="settings" active={view.id} />
    <details className="mx-auto max-w-3xl px-4 pt-2">
      <summary className="cursor-pointer py-3 text-sm font-semibold text-farm-green-dark">Catalog and other tools</summary>
      <PutAwayList links={tools} />
    </details>
    {content()}
  </>;
}
