import Link from "next/link";
import { CalendarDays, ChartNoAxesCombined, ClipboardList, FileText, HandCoins,
  Mail, Map, MessageSquare, Package, Printer, Search, ShieldCheck,
  Sprout, Sunrise, Truck, Users, Wheat, type LucideIcon } from "lucide-react";
import { sectionFor, type Params, type Workspace } from "@/lib/admin-workspaces";

const icons: Record<Workspace, LucideIcon[]> = {
  growing: [Sprout, Map, CalendarDays, Package],
  reports: [HandCoins, ChartNoAxesCombined, Wheat, Printer],
  settings: [Users, Mail, ShieldCheck, MessageSquare],
  availability: [CalendarDays, Mail],
  dashboard: [Sunrise, FileText],
  orders: [ClipboardList, Search, Truck],
};

/** One compact row per workspace, then only the choices for the active group.
 * Links keep Back, reload, deep links and printing usable without client state. */
export function AdminSections({name, active, date, query = {}}: {name: Workspace; active: string; date?: string; query?: Params}) {
  const {heading, groups, group, view, href} = sectionFor(name, query, active);
  const grid = groups.length===4 ? "grid-cols-4" : groups.length===3 ? "grid-cols-3" : "grid-cols-2";
  const button = "flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-center text-xs font-semibold leading-tight transition-colors sm:text-sm";
  return <div className="border-b border-farm-dark/10 bg-white print-hide print:hidden">
    <div className="mx-auto max-w-3xl space-y-1 px-3 py-2 sm:px-5">
      <nav aria-label={heading+" sections"} className={"grid gap-1 rounded-xl bg-farm-cream p-1 "+grid}>
        {groups.map((item,index)=>{
          const Icon = icons[name][index];
          const selected = item===group && active!=="pending";
          const target = item===group && selected ? view : item.views[0];
          const byDate = name==="orders" && target.id==="date" && date;
          return <Link key={item.title} href={byDate ? "/admin/orders?date="+encodeURIComponent(date ?? "") : href(target)}
            prefetch={false} aria-current={selected ? item.views.length>1 ? "true" : "page" : undefined}
            className={button+" flex-col gap-y-0.5 sm:flex-row "+(selected ?
              "bg-farm-green-dark text-white shadow-sm" : "text-farm-dark hover:bg-white")}>
            <Icon size={17} strokeWidth={1.8} aria-hidden />{item.title}
          </Link>;
        })}
      </nav>
      {group.views.length>1 && <nav aria-label={group.title+" views"} className="flex items-stretch gap-1">
        {group.views.map(item=><Link key={item.id} href={href(item)} prefetch={false}
          aria-current={item===view?"page":undefined} className={button+" flex-1 "+(item===view ?
            "bg-farm-green-light text-farm-green-dark underline decoration-2 underline-offset-4" :
            "text-stone-600 hover:bg-farm-cream")}>{item.label}</Link>)}
      </nav>}
    </div>
  </div>;
}
