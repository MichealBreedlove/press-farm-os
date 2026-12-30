"use client";

import { WorkspaceGuide } from "@/components/shared/WorkspaceGuide";
import { Activity, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { HarvestDates } from "./HarvestDates";
import { CrewSubstitutions } from "./CrewSubstitutions";
import { harvestTab, harvestTabUrl, type HarvestTab } from "@/lib/harvest-days";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { purgeServiceWorkerCache } from "@/components/shared/sw-purge";
import { cn } from "@/lib/utils";
import { HarvestGrid } from "@/app/admin/orders/[date]/HarvestGrid";
import { FieldSync, useFieldSheet } from "./FieldSync";
import {
  type CrewSubstitution,
  type HarvestGridCategory,
  type HarvestGridContainer,
} from "@/lib/harvest";
import {
  HARVEST_STRINGS,
  formatSheetDate,
  type HarvestLang,
} from "@/lib/i18n/harvest";
import { FarmTasks, type FarmHandTask } from "./FarmTasks";
import { isForPerson } from "@/lib/tasks/assign";

export interface HarvestExtra {
  id: string;
  locked?: boolean;
  version?: string | null;
  itemName: string;
  quantity: number;
  unit: string;
}

interface CatalogItem {
  id: string;
  name: string;
  unit_type: string; // comma-separated unit codes
}

interface Props {
  date: string;
  dates: string[];
  orderDates: string[];
  datesUnavailable: boolean;
  invalidDate: boolean;
  ordersUnavailable: boolean;
  extrasUnavailable: boolean;
  catalogUnavailable: boolean;
  /** Restaurants with orders this date; orderId targets the extras API. */
  restaurants: { id: string; name: string; orderId: string | null }[];
  categories: HarvestGridCategory[];
  substitutions?: CrewSubstitution[];
  /** Where each ordered crop is picked (Planting Calendar), in both languages. */
  pickSources?: Record<string, { where: string[]; whereEs: string[] }>;
  containers: HarvestGridContainer[];
  itemCount: number;
  extrasByRestaurant: Record<string, HarvestExtra[]>;
  catalog: CatalogItem[];
  initialTab: HarvestTab;
  /** Pacific YYYY-MM-DD — "overdue" is measured against this. */
  today: string;
  todayTasks: FarmHandTask[];
  upcomingTasks: FarmHandTask[];
  doneTasks: FarmHandTask[];
  meId: string;
  preview?: boolean;
  revision?: string;
}

const LANG_KEY = "pf-harvest-lang";

function storedLanguage(): HarvestLang {
  try { return window.localStorage.getItem(LANG_KEY) === "en" ? "en" : "es"; }
  catch { return "es"; }
}

function subscribeLanguage(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === LANG_KEY) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

/**
 * Farm Hand portal client shell — holds the EN/ES language state (persisted
 * per device in localStorage; defaults to Spanish since the crew this portal
 * was built for works in Spanish) and switches between the two tabs: the
 * pick list + extras flow, and the farm task list.
 */
export function HarvestClient({
  date,
  dates,
  orderDates,
  datesUnavailable,
  invalidDate,
  ordersUnavailable,
  extrasUnavailable,
  catalogUnavailable,
  restaurants,
  categories,
  substitutions = [],
  pickSources,
  containers,
  itemCount,
  extrasByRestaurant,
  catalog,
  initialTab,
  today,
  todayTasks,
  upcomingTasks,
  doneTasks,
  meId, preview = false, revision,
}: Props) {
  const [tab, setTab] = useState<HarvestTab>(initialTab);
  const [openOnly, setOpenOnly] = useState(false);
  // Badge = what THIS person has to do now (theirs + anyone's).
  const myOpenCount = todayTasks.filter((x) => isForPerson(x.assignee_ids, meId)).length;
  function pickTab(next: HarvestTab) {
    setTab(next);
    // Keep the delivery day in both URLs. Refreshing Tasks or sharing a
    // bookmark must not move the user to a different kitchen delivery.
    const url = harvestTabUrl(window.location.href, next, invalidDate ? null : date);
    window.history.replaceState(null, "", url);
  }
  useEffect(() => {
    function onHistory() {
      const query = new URLSearchParams(window.location.search);
      setTab(harvestTab(query.get("tab"), query.get("date")));
    }
    window.addEventListener("popstate", onHistory);
    return () => window.removeEventListener("popstate", onHistory);
  }, []);

  // Hydrate with the server's Spanish default. A choice on this sheet also
  // works when the browser blocks storage, even if the saved language differs.
  const savedLang = useSyncExternalStore(subscribeLanguage, storedLanguage, () => "es" as const);
  const [chosenLang, setLang] = useState<HarvestLang | null>(null);
  const lang = chosenLang ?? savedLang;
  function pickLang(next: HarvestLang) {
    setLang(next);
    try { window.localStorage.setItem(LANG_KEY, next); } catch { /* Language still works in memory. */ }
  }

  const t = HARVEST_STRINGS[lang];
  const router = useRouter();

  const sheet = useFieldSheet({ actor:meId,date,categories,preview,revision,active:tab==="harvest" && !invalidDate });
  // Re-label containers + categories for the active language. The server
  // sends English labels (shared with the admin page); Spanish re-derives
  // from the unit / category keys.
  const localizedContainers: HarvestGridContainer[] = containers.map((c) => ({
    ...c,
    label: t.containerLabels[c.unit] ?? c.label,
  }));

  const orderable = restaurants.filter((r) => r.orderId);
  const showExtras = !invalidDate && !ordersUnavailable && (orderable.length > 0 || Object.keys(extrasByRestaurant).length > 0);
  const showReadError = datesUnavailable || (!invalidDate && ordersUnavailable) ||
    (showExtras && (extrasUnavailable || catalogUnavailable));

  // Extras are the last lines of the harvest list, one per kitchen.
  const extrasList = showExtras && !extrasUnavailable ? (
    <section aria-label={t.extrasHeading} className="divide-y divide-farm-dark/5 px-3">
      <h2 className="pt-3 pb-1 text-sm font-semibold text-farm-dark">{t.extrasHeading}</h2>
      {!sheet.online && !preview && <p role="status" className="py-2 text-sm text-amber-950">{t.extrasOffline}</p>}
      {restaurants.filter(r => r.orderId || extrasByRestaurant[r.id]?.length).map((r) => (
        <ExtrasForRestaurant
          key={date + ":" + r.id + ":" + r.orderId}
          online={sheet.online}
          restaurant={preview ? {...r,orderId:null} : r}
          catalogUnavailable={catalogUnavailable || preview}
          extras={extrasByRestaurant[r.id] ?? []}
          catalog={catalog}
          lang={lang}
        />
      ))}
    </section>
  ) : null;

  return (
    // lang follows the toggle so VoiceOver / TalkBack read the Spanish UI
    // with Spanish pronunciation instead of the root <html lang="en">.
    <main id="main" lang={lang} translate="no" className="pb-10">
      <header className="page-header sticky top-0 z-30">
        <div className="flex items-center justify-between gap-3">
          <h1 className="page-title">{tab === "tasks" ? t.tasksTitle : t.harvestList}</h1>
          <div className="flex rounded-lg overflow-hidden border border-white/25" role="group" aria-label={t.language}>
            {(["en", "es"] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => pickLang(code)}
                className={cn(
                  "min-h-[44px] min-w-[52px] px-3 text-sm font-bold uppercase tracking-wide transition-colors",
                  lang === code ? "bg-white text-farm-green" : "text-white/80 hover:text-white",
                )}
                aria-pressed={lang === code}
              >
                {code === "en" ? "EN" : "ES"}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="px-4 py-5 max-w-3xl mx-auto space-y-6">
        {/* Tabs — what to pick / what else needs doing */}
        <div className="grid grid-cols-2 gap-2" role="tablist">
          {(["tasks", "harvest"] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => pickTab(key)}
              className={cn(
                "min-h-[48px] rounded-xl border text-base font-semibold transition-colors flex items-center justify-center gap-2",
                tab === key
                  ? "bg-farm-green text-white border-farm-green shadow-sm"
                  : "bg-white text-farm-dark/80 border-farm-dark/10 hover:border-farm-green/40",
              )}
            >
              {key === "harvest" ? t.tabHarvest : t.tabTasks}
              {key === "tasks" && myOpenCount > 0 && (
                <span
                  className={cn(
                    "min-w-[24px] h-6 px-1.5 rounded-full text-xs font-bold tabular-nums flex items-center justify-center",
                    tab === key ? "bg-white text-farm-green" : "bg-farm-green text-white",
                  )}
                  aria-label={`${myOpenCount} ${t.taskOpenCount}`}
                >
                  {myOpenCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {tab==="tasks" && preview ? <p className="rounded-xl bg-sky-50 text-sky-950 px-3 py-2 text-sm">
          {lang==="es" ? "Solo lectura. Usa Práctica para ensayar una entrega." : "Tasks are read-only here. Use Practice to try a delivery."}
        </p> : <FieldSync sheet={sheet} es={lang==="es"}/>}
        <WorkspaceGuide key={tab} kind={tab} lang={lang} />

        {/* Preserve unsent notes in memory across tabs without writing to a shared device.
            A hidden Activity suspends the task list's refresh and network listeners. */}
        <Activity key={meId} mode={tab === "tasks" ? "visible" : "hidden"}>
          <FarmTasks
            lang={lang}
            today={today}
            todayTasks={todayTasks}
            upcomingTasks={upcomingTasks}
            doneTasks={doneTasks}
            meId={meId}
            preview={preview}
          />
        </Activity>

        {tab === "harvest" && (<>
        <HarvestDates {...{ date, dates, today, orderDates, invalidDate, lang }} />

        {showReadError && (
          <div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-950">
            {datesUnavailable && <p>{t.datesError}</p>}
            {!invalidDate && ordersUnavailable && <p>{t.orderError}</p>}
            {showExtras && extrasUnavailable && <p>{t.extrasError}</p>}
            {showExtras && catalogUnavailable && <p>{t.catalogError}</p>}
            <button type="button" className="min-h-11 underline" onClick={() => router.refresh()}>{t.retryLoad}</button>
          </div>
        )}

        {!ordersUnavailable && !invalidDate && <CrewSubstitutions notes={substitutions} lang={lang} />}
        {!ordersUnavailable && !invalidDate && (itemCount === 0 ? (
          <div className="text-center py-12">
            <Image src="/assets/pressfarm/flowers/pea-flower.png" alt="" aria-hidden="true" width={96} height={96} sizes="96px" className="mx-auto h-24 w-auto mb-4" />
            <h2 className="text-base font-semibold text-farm-dark">
              {restaurants.length ? t.noPickRows : t.noOrders + " " + formatSheetDate(date,today,lang)}
            </h2>
            <p className="text-sm text-farm-muted mt-1.5 max-w-sm mx-auto">
              {restaurants.length ? t.checkShortages : orderDates.some(d => d !== date) ? t.findOrder : t.noOrdersHint}
            </p>
          </div>
        ) : (
            <HarvestGrid
              footer={extrasList}
              captureDate={sheet.pending.length || sheet.badKeys.length || !sheet.online || preview ? undefined : date}
              lang={lang}
              openOnly={openOnly}
              onOpenOnlyChange={setOpenOnly}
              restaurants={restaurants}
              categories={sheet.display}
              containers={localizedContainers}
              sources={
                pickSources
                  ? Object.fromEntries(
                      Object.entries(pickSources).map(([id, s]) => [id, { where: lang === "es" ? s.whereEs : s.where, noneInHarvest: false }]),
                    )
                  : undefined
              }
              labels={{
                containersNeeded: t.containersNeeded,
                item: t.item,
                container: t.container,
                total: t.total,
                categoryLabels: t.categoryLabels,
              }}
              onToggleRow={sheet.toggle}
            />
        ))}

        {/* No list to hang the extras on: they get the box to themselves. */}
        {extrasList && (ordersUnavailable || itemCount === 0) && <div className="rounded-xl border border-farm-dark/15 bg-white">{extrasList}</div>}
        </>)}

        <HarvestSignOut lang={lang} />
      </div>
    </main>
  );
}

/** One restaurant's extras: existing bonus lines + the add form. */
function ExtrasForRestaurant({
  restaurant,
  online,
  catalogUnavailable,
  extras,
  catalog,
  lang,
}: {
  restaurant: { id: string; name: string; orderId: string | null };
  extras: HarvestExtra[];
  online: boolean;
  catalogUnavailable: boolean;
  catalog: CatalogItem[];
  lang: HarvestLang;
}) {
  const t = HARVEST_STRINGS[lang];
  const router = useRouter();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const busy = submitting ? "add" : removingId ? "remove" : null;
  const [notice, setNotice] = useState<{
    kind: "added" | "removed" | "removeFailed" | "extraChanged"; item: string;
  } | null>(null);

  async function handleRemove(extra: HarvestExtra) {
    if (!online || !navigator.onLine || !restaurant.orderId || busy || extra.locked) return;
    setRemovingId(extra.id);
    setNotice(null);
    try {
      const query = new URLSearchParams({ lineId: extra.id, version: extra.version ?? "initial" });
      const res = await fetch(`/api/orders/${restaurant.orderId}/extras?${query}`, {
        method: "DELETE",
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 409 || res.status === 404) {
        setNotice({ kind: "extraChanged", item: extra.itemName });
        return;
      }
      if (!res.ok || res.redirected || (await res.json())?.deleted !== true) throw new Error();
      setNotice({ kind: "removed", item: extra.itemName });
      router.refresh();
    } catch {
      setNotice({ kind: "removeFailed", item: extra.itemName });
    } finally {
      setRemovingId(null);
    }
  }

  const failed = notice?.kind === "extraChanged" || notice?.kind === "removeFailed";
  return (
    <div role="group" aria-label={restaurant.name} className="flex flex-wrap items-center gap-x-2 py-1">
      <p className="text-sm text-farm-dark">{restaurant.name}</p>
      {notice && (
        <div role={failed ? "alert" : "status"} className={cn("w-full text-sm break-words", failed ? "text-red-700" : "text-farm-green")}>
          <p>{restaurant.name} · {notice.item} — {t[notice.kind]}</p>
          {failed && <button type="button" className="min-h-11 underline" disabled={!online}
            onClick={() => router.refresh()}>{t.refreshExtras}</button>}
        </div>
      )}

      {extras.length > 0 && (
        <ul className="w-full divide-y divide-farm-dark/5">
          {extras.map((ex) => (
            <li key={ex.id} className="py-2 flex items-center justify-between gap-2">
              <span className="text-sm text-farm-dark min-w-0 truncate">
                {ex.itemName}
                <span className="text-farm-muted tabular-nums"> · {ex.quantity} {ex.unit}</span>
              </span>
              {restaurant.orderId && (ex.locked ?
                <span className="max-w-[55%] text-xs text-farm-muted">{t.extraLocked}</span> :
                <button
                  type="button"
                  onClick={() => handleRemove(ex)}
                  disabled={!!busy || !online}
                  className="flex-shrink-0 min-h-[44px] px-3 rounded-lg text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 disabled:opacity-50"
                >
                  {removingId === ex.id ? t.removing : t.remove}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {restaurant.orderId && !catalogUnavailable && (
        <AddExtraForm orderId={restaurant.orderId} catalog={catalog}
          lang={lang} online={online} busy={busy} setSubmitting={setSubmitting}
          onAdded={item => setNotice({ kind: "added", item })} clearNotice={() => setNotice(null)} />
      )}
    </div>
  );
}

/**
 * Bilingual add-extra form — same flow as the admin AddExtraRow but without
 * price context, translated, and pointing at one restaurant's order.
 */
function AddExtraForm({
  online,
  busy,
  setSubmitting,
  onAdded,
  clearNotice,
  orderId,
  catalog,
  lang,
}: {
  online: boolean;
  busy: "add" | "remove" | null;
  setSubmitting: (value: boolean) => void;
  onAdded: (item: string) => void;
  clearNotice: () => void;
  orderId: string;
  catalog: CatalogItem[];
  lang: HarvestLang;
}) {
  const t = HARVEST_STRINGS[lang];
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<CatalogItem | null>(null);
  const [unit, setUnit] = useState("");
  const [quantity, setQuantity] = useState("");
  const [error, setError] = useState<"qtyError" | "addFailed" | "extraChanged" | null>(null);

  const filtered = useMemo(() => {
    if (!search.trim()) return catalog.slice(0, 12);
    const q = search.toLowerCase().trim();
    return catalog.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 12);
  }, [search, catalog]);

  function pick(item: CatalogItem) {
    setSelected(item);
    const firstUnit = item.unit_type.split(",").map((u) => u.trim()).filter(Boolean)[0];
    setUnit(firstUnit ?? "ea");
    setSearch("");
  }

  // Retry the same submission after a lost response. A new addition gets a new ID.
  const attempt = useRef<{ key: string; id: string } | null>(null);

  function reset() {
    attempt.current = null;
    setSelected(null);
    setUnit("");
    setQuantity("");
    setError(null);
  }

  async function handleSubmit() {
    if (!selected || busy || !online || !navigator.onLine) return;
    clearNotice();
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 10_000) {
      setError("qtyError");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const key = JSON.stringify([orderId, selected.id, qty, unit]);
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      const res = await fetch(`/api/orders/${orderId}/extras`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: selected.id, quantity: qty, unit, request_id: attempt.current.id }),
      });
      if (res.status === 409 || res.status === 404) {
        setError("extraChanged");
        return;
      }
      if (!res.ok || res.redirected || !(await res.json())?.line?.id) throw new Error();
      onAdded(`${selected.name} · ${qty} ${unit.toUpperCase()}`);
      reset();
      router.refresh();
    } catch {
      // A timeout can follow a successful write. Keep the same ID on retry.
      setError("addFailed");
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return (
      <div className="ml-auto">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-[44px] rounded-lg px-2 text-sm font-medium text-farm-green hover:bg-farm-green/[0.04] transition-colors flex items-center gap-1.5"
        >
          <span className="text-base leading-none">+</span>
          {t.addExtra}
        </button>
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="w-full bg-farm-green/[0.04] border border-farm-green/20 rounded-xl p-3 space-y-2">
        <div className="flex items-baseline justify-between">
          <p className="text-xs font-semibold text-farm-dark">{t.addingExtra}</p>
          <button
            type="button"
            onClick={() => { setOpen(false); reset(); }}
            className="text-xs text-farm-muted hover:text-farm-dark min-h-[44px] min-w-[44px] px-2 -mr-2 -my-2"
          >
            {t.cancel}
          </button>
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t.searchItems}
          aria-label={t.searchItems}
          autoFocus
          className="w-full text-sm border border-farm-dark/10 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-farm-green"
        />
        <div className="max-h-64 overflow-y-auto rounded-lg border border-farm-dark/5 bg-white divide-y divide-farm-dark/5">
          {filtered.length === 0 && (
            <p className="px-3 py-4 text-xs text-farm-muted text-center">{t.noItemsMatch}</p>
          )}
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => pick(item)}
              className="w-full px-3 py-2 text-left text-sm text-farm-dark hover:bg-farm-cream/40 min-h-[44px] flex items-center justify-between gap-2"
            >
              <span className="truncate">{item.name}</span>
              <span className="text-[10px] text-farm-muted uppercase tracking-wider flex-shrink-0">
                {item.unit_type.split(",").map((u) => u.trim().toUpperCase()).join(" · ")}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const availableUnits = selected.unit_type.split(",").map((u) => u.trim()).filter(Boolean);

  return (
    <fieldset disabled={!!busy} className="min-w-0 bg-farm-green/[0.04] border border-farm-green/20 rounded-xl p-3 space-y-3">
      <div className="flex items-baseline justify-between">
        <div>
          <p className="text-xs text-farm-green font-semibold uppercase tracking-wider">{t.adding}</p>
          <p className="text-sm font-semibold text-farm-dark mt-0.5">{selected.name}</p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="text-xs text-farm-muted hover:text-farm-dark min-h-[44px] min-w-[44px] px-2 -mr-2 -my-2"
        >
          {t.change}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-1">
          <label htmlFor={`extra-qty-${orderId}`} className="block text-[10px] text-farm-muted uppercase tracking-wider mb-1">{t.qty}</label>
          <input
            id={`extra-qty-${orderId}`}
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={quantity}
            onChange={(e) => { setQuantity(e.target.value); setError(null); }}
            placeholder="0"
            className="w-full text-sm border border-farm-dark/10 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-farm-green"
          />
        </div>
        <div className="col-span-2">
          <p id={`extra-unit-${orderId}`} className="block text-[10px] text-farm-muted uppercase tracking-wider mb-1">{t.unit}</p>
          <div className="flex flex-wrap gap-1" role="group" aria-labelledby={`extra-unit-${orderId}`}>
            {availableUnits.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => { setUnit(u); setError(null); }}
                aria-pressed={unit === u}
                className={cn(
                  "px-3 rounded-lg text-xs font-medium min-h-[44px] min-w-[44px] transition-colors",
                  unit === u
                    ? "bg-farm-green text-white"
                    : "bg-white text-farm-dark/80 border border-farm-dark/10 hover:border-farm-green/30",
                )}
              >
                {u.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <div role="alert" className="text-sm text-red-700">
        <p>{t[error]}</p>
        {error === "extraChanged" && <button type="button" className="min-h-11 underline" disabled={!online}
          onClick={() => router.refresh()}>{t.refreshExtras}</button>}
      </div>}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={reset}
          className="flex-1 min-h-[44px] rounded-lg border border-farm-dark/10 text-sm font-medium text-farm-muted bg-white hover:bg-farm-cream/40"
        >
          {t.cancel}
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!!busy || !online || !quantity}
          className="flex-1 min-h-[44px] rounded-lg bg-farm-green text-white text-sm font-semibold disabled:opacity-50 hover:bg-farm-green/90"
        >
          {busy === "add" ? t.addingBusy : t.addToDelivery}
        </button>
      </div>
    </fieldset>
  );
}

/** Translated sign-out card (SignOutButton is English-only). */
function HarvestSignOut({ lang }: { lang: HarvestLang }) {
  const t = HARVEST_STRINGS[lang];
  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    purgeServiceWorkerCache();
    // Start a fresh document and remove this signed-in screen from history.
    window.location.replace("/login");
  }
  return (
    <button
      onClick={handleSignOut}
      className="flex items-center justify-between w-full card-interactive px-4 py-4 text-left"
    >
      <div>
        <p className="text-sm font-semibold text-red-600">{t.signOut}</p>
        <p className="text-xs text-farm-muted mt-0.5">{t.signOutHint}</p>
      </div>
      <LogOut className="w-5 h-5 text-red-400 flex-shrink-0" />
    </button>
  );
}
