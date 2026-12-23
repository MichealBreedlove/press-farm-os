import { FirstShift } from "./FirstShift";
import Link from "next/link";
import { workspaceGuide, type GuideKind, type GuideLanguage } from "@/lib/workspace-guide";

/** Native expandable help: no form state, storage, API calls, or modal to dismiss. */
export function WorkspaceGuide({ kind, lang = "en", bilingual = false, sample = false }: {
  kind: GuideKind; lang?: GuideLanguage; bilingual?: boolean; sample?: boolean;
}) {
  const guide = workspaceGuide(kind, lang);
  const translations = bilingual && lang === "en" ? workspaceGuide(kind, "es") : null;
  const secondary = translations && translations !== guide ? translations : null;
  const instructions = (g: typeof guide, language: GuideLanguage) => (
    <div lang={language} className="space-y-3">
      <ol className="list-decimal pl-5 space-y-2 text-sm leading-relaxed text-farm-dark">
        {g.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900">{g.warning}</p>
      <FirstShift key={kind + language} kind={kind} lang={language} />
    </div>
  );
  return (
    <details className="rounded-xl border border-farm-green/25 bg-white text-farm-dark">
      <summary className="min-h-[48px] cursor-pointer px-4 py-3 text-sm font-semibold text-farm-green focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
        {guide.title}{secondary ? " / Ayuda en español" : ""}
      </summary>
      <div className="px-4 pb-4 space-y-4">
        {instructions(guide, lang)}
        {secondary && <div className="border-t border-farm-dark/10 pt-4">{instructions(secondary, "es")}</div>}
        {!sample && !!guide.links?.length && (
          <nav aria-label="Quick links" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {guide.links.map((l) => <Link key={l.href} href={l.href} prefetch={false} className="rounded-lg border border-farm-dark/15 min-h-[44px] px-3 py-2 flex items-center font-semibold text-sm text-farm-green hover:bg-farm-cream">{l.label} →</Link>)}
          </nav>
        )}
      </div>
    </details>
  );
}
