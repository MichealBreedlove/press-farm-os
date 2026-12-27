"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Camera, Check, Loader2, Printer } from "lucide-react";
import { cropPages, groupCrops, isLinkedPhoto, SHEET_SIZES, type CropPicks, type CropPicture, type SheetSize } from "@/lib/meeting/crop-pictures";
import { uploadNotePhoto } from "@/lib/photo-upload";

async function post(body: unknown, keepalive = false): Promise<void> {
  const res = await fetch("/api/meeting/crop-pictures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive,
  });
  const json = await res.json().catch(() => ({}));
  // A signed-out session answers 200 with the login page, not JSON.
  if (!res.ok || !json.success) throw new Error(json.error ?? "That didn't save. Sign in again if this keeps happening.");
}

/** Saves the ticks a moment after the last one, one save at a time, newest last. */
function useSavedPicks(start: CropPicks) {
  const [picks, setPicks] = useState(start);
  const [status, setStatus] = useState<"saved" | "saving" | "failed">("saved");
  const waiting = useRef<CropPicks | null>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    while (waiting.current) {
      const next = waiting.current;
      waiting.current = null;
      try {
        await post({ picks: next });
        if (!waiting.current) setStatus("saved");
      } catch {
        waiting.current ??= next;
        setStatus("failed");
        break;
      }
    }
    busy.current = false;
  }, []);

  const change = useCallback((update: (p: CropPicks) => CropPicks) => {
    setPicks((old) => {
      const next = update(old);
      waiting.current = next;
      return next;
    });
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }, [flush]);

  useEffect(() => {
    const leave = () => {
      if (waiting.current) void post({ picks: waiting.current }, true).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  return { picks, change, status, retry: flush };
}

const without = (ids: string[], drop: string[]) => ids.filter((i) => !drop.includes(i));

export function CropPictureSheet({ crops, startPicks }: { crops: CropPicture[]; startPicks: CropPicks }) {
  const [list, setList] = useState(crops);
  const { picks, change, status, retry } = useSavedPicks(startPicks);
  const [size, setSize] = useState<SheetSize>("small");
  const [preparing, setPreparing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const paper = useRef<HTMLDivElement>(null);

  const on = useMemo(() => new Set(picks.on), [picks.on]);
  const no = useMemo(() => new Set(picks.no), [picks.no]);
  const shown = list.filter((c) => !no.has(c.id));
  const pages = cropPages(list.filter((c) => on.has(c.id)), size);
  const asking = shown.filter((c) => c.ask && !on.has(c.id)).length;

  const tick = (ids: string[], yes: boolean) =>
    change((p) => ({ on: yes ? [...without(p.on, ids), ...ids] : without(p.on, ids), no: without(p.no, ids) }));
  const notHarvested = (id: string) => change((p) => ({ on: without(p.on, [id]), no: [...without(p.no, [id]), id] }));

  /** The print window takes what is on the page at that moment, so every picture has to be in first. */
  const print = useCallback(async () => {
    setPreparing(true);
    setNotice(null);
    const images = Array.from(paper.current?.querySelectorAll("img") ?? []);
    const loaded = Promise.all(images.map((img) =>
      img.complete ? null : new Promise((done) => {
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      })));
    await Promise.race([loaded, new Promise((done) => setTimeout(done, 30_000))]);
    const missing = images.filter((img) => !img.complete || img.naturalWidth === 0).length;
    setPreparing(false);
    if (missing > 0) {
      setNotice(`${missing} picture${missing === 1 ? "" : "s"} did not load. Check your connection, refresh and print again.`);
      return;
    }
    window.print();
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("print") !== "1") return;
    url.searchParams.delete("print");
    window.history.replaceState(window.history.state, "", url);
    void document.fonts.ready.then(print);
  }, [print]);

  async function replacePhoto(id: string, file: File) {
    const url = await uploadNotePhoto(file);
    await post({ photo: { id, url } });
    setList((l) => l.map((c) => (c.id === id ? { ...c, photo: url, credit: undefined, close: undefined } : c)));
    tick([id], true);
  }

  return (
    <>
      <div className="print-hide mx-auto max-w-5xl px-4">
        <p className="text-sm text-farm-muted">Tap a picture to tick it. Only ticked pictures print.</p>
        <div className="sticky top-0 z-10 -mx-4 mt-2 flex flex-wrap items-center gap-2 border-b border-farm-dark/10 bg-farm-cream px-4 py-2">
          <button type="button" onClick={print} disabled={preparing || on.size === 0} className="btn-primary inline-flex min-h-[44px] items-center gap-2 disabled:opacity-50">
            {preparing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Printer className="h-4 w-4" aria-hidden />}
            {preparing ? "Loading pictures" : `Print ${on.size}`}
          </button>
          <label className="sr-only" htmlFor="sheet-size">Picture size on paper</label>
          <select id="sheet-size" value={size} onChange={(e) => setSize(e.target.value as SheetSize)} className="min-h-[44px] rounded-lg border border-farm-dark/20 bg-white px-3 text-sm">
            {Object.entries(SHEET_SIZES).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
          </select>
          <span className="text-sm text-farm-muted">{pages.length} page{pages.length === 1 ? "" : "s"}</span>
          <span role="status" className="ml-auto text-sm text-farm-muted">
            {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : (
              <button type="button" onClick={retry} className="min-h-[44px] font-medium text-red-700 underline">Not saved. Try again</button>
            )}
          </span>
        </div>
        {notice && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{notice}</p>}
        {asking > 0 && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {asking} item{asking === 1 ? " has" : "s have"} a question: do you harvest {asking === 1 ? "it" : "them"}? Yes ticks the picture, No takes it off this page.
          </p>
        )}

        {groupCrops(shown).map((g) => {
          const known = g.crops.filter((c) => !c.ask || on.has(c.id)).map((c) => c.id);
          const all = known.every((id) => on.has(id));
          return (
            <section key={g.name} aria-label={g.name} className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl text-farm-dark">{g.name}</h2>
                {known.length > 0 && (
                  <button type="button" onClick={() => tick(known, !all)} className="min-h-[44px] px-2 text-sm font-medium text-farm-green">
                    {all ? "Untick all" : "Tick all"}
                  </button>
                )}
              </div>
              <ul className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {g.crops.map((c) => (
                  <CropCard key={c.id} crop={c} ticked={on.has(c.id)} onTick={(yes) => tick([c.id], yes)} onNo={() => notHarvested(c.id)} onPhoto={(f) => replacePhoto(c.id, f)} />
                ))}
              </ul>
            </section>
          );
        })}

        {picks.no.length > 0 && (
          <details className="card mt-6 p-4">
            <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-medium text-farm-dark">Not harvested ({picks.no.length})</summary>
            <ul>
              {list.filter((c) => no.has(c.id)).map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>{c.name}, {c.part.toLowerCase()}</span>
                  <button type="button" onClick={() => tick([c.id], true)} className="min-h-[44px] px-2 font-medium text-farm-green">Put back</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <CropPaper innerRef={paper} pages={pages} size={size} />
    </>
  );
}

function CropCard({ crop, ticked, onTick, onNo, onPhoto }: { crop: CropPicture; ticked: boolean; onTick: (yes: boolean) => void; onNo: () => void; onPhoto: (file: File) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await onPhoto(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The picture didn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`flex flex-col overflow-hidden rounded-xl border-2 bg-white ${ticked ? "border-farm-green" : "border-transparent"}`}>
      <label className="relative block cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-farm-green">
        <input type="checkbox" className="sr-only" checked={ticked} onChange={(e) => onTick(e.target.checked)} />
        <span className="relative block aspect-[4/3] bg-farm-cream">
          {crop.photo ? (
            <Image src={crop.photo} alt="" unoptimized={isLinkedPhoto(crop.photo)} referrerPolicy="no-referrer" fill sizes="(max-width: 640px) 50vw, 256px" className={`object-contain ${ticked ? "" : "opacity-60"}`} />
          ) : (
            <span className="flex h-full items-center justify-center text-sm text-farm-muted">No picture yet</span>
          )}
          <span aria-hidden className={`absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded border-2 ${ticked ? "border-farm-green bg-farm-green text-white" : "border-farm-dark/40 bg-white"}`}>
            {ticked && <Check className="h-5 w-5" />}
          </span>
        </span>
        <span className="block px-3 pt-2 font-semibold leading-tight text-farm-dark">{crop.name}</span>
        <span className="block px-3 text-sm text-farm-muted">{crop.part}</span>
        {crop.detail && <span className="block px-3 text-sm text-farm-muted">{crop.detail}</span>}
        {crop.close && <span className="block px-3 pt-1 text-xs text-amber-800">{crop.close}</span>}
      </label>
      <div className="mt-auto flex flex-wrap items-center gap-x-3 px-3 pb-1">
        {crop.ask && !ticked && (
          <>
            <button type="button" onClick={() => onTick(true)} aria-label={`Yes, I harvest ${crop.name}`} className="min-h-[44px] text-sm font-medium text-farm-green">Yes</button>
            <button type="button" onClick={onNo} aria-label={`No, I don't harvest ${crop.name}`} className="min-h-[44px] text-sm font-medium text-farm-dark">No</button>
          </>
        )}
        <label className="relative ml-auto inline-flex min-h-[44px] cursor-pointer items-center gap-1 text-xs text-farm-green">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Camera className="h-4 w-4" aria-hidden />}
          My photo
          <input type="file" accept="image/*" className="sr-only" aria-label={`Use my own photo for ${crop.name}, ${crop.part}`} disabled={busy} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {error && <p role="alert" className="w-full pb-1 text-xs text-red-700">{error}</p>}
      </div>
    </li>
  );
}

/** What comes out of the printer. Off screen until then, with its pictures loaded ahead. */
function CropPaper({ innerRef, pages, size }: { innerRef: React.RefObject<HTMLDivElement | null>; pages: ReturnType<typeof cropPages>; size: SheetSize }) {
  const { across, photo, row } = SHEET_SIZES[size];
  return (
    <div ref={innerRef} className="crop-paper hidden print:block" aria-hidden>
      <style>{`
@media print {
  @page { size: letter portrait; margin: 0.25in 0.4in; }
  .pb-20 { padding-bottom: 0 !important; }
  .min-h-screen { min-height: 0 !important; }
  .crop-page { break-inside: avoid; }
  .crop-page + .crop-page { break-before: page; }
}`}</style>
      {pages.map((rows, i) => (
        <div key={i} className="crop-page text-black" style={{ fontFamily: "Arial, Helvetica, sans-serif" }}>
          <div className="flex items-end justify-between border-b border-black" style={{ height: "0.32in", paddingBottom: "0.04in" }}>
            <b style={{ fontSize: "13pt" }}>Press Farm crop pictures</b>
            <span style={{ fontSize: "9pt" }}>Page {i + 1} of {pages.length}</span>
          </div>
          {rows.map((r) => (
            <div key={r.crops[0].id}>
              {r.heading && <div className="flex items-end font-bold" style={{ height: "0.36in", paddingBottom: "0.06in", fontSize: "12pt" }}>{r.heading}</div>}
              <div className="grid" style={{ height: `${row}in`, gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))`, columnGap: "0.15in" }}>
                {r.crops.map((c) => (
                  <div key={c.id} className="overflow-hidden" style={{ paddingTop: "0.08in" }}>
                    <div className="relative overflow-hidden border border-black/30" style={{ height: `${photo}in` }}>
                      {c.photo
                        ? <Image src={c.photo} alt="" unoptimized={isLinkedPhoto(c.photo)} referrerPolicy="no-referrer" width={640} height={480} loading="eager" className="h-full w-full object-contain" />
                        : <div className="flex h-full items-center justify-center" style={{ fontSize: "9pt" }}>No picture yet</div>}
                    </div>
                    <div className="truncate font-bold" style={{ fontSize: "10.5pt", lineHeight: 1.25 }}>{c.name}</div>
                    <div className="truncate" style={{ fontSize: "9pt", lineHeight: 1.2 }}>{c.part}</div>
                    {c.detail && <div className="truncate" style={{ fontSize: "9pt", lineHeight: 1.2 }}>{c.detail}</div>}
                    {[c.close, c.credit && `Photo: ${c.credit}`].filter(Boolean).map((line) => (
                      <div key={line} className="truncate" style={{ fontSize: "5.5pt", lineHeight: 1.25, color: "#555" }}>{line}</div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
