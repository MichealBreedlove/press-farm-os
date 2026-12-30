"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { Check, NotebookPen } from "lucide-react";
import { HARVEST_STRINGS } from "@/lib/i18n/harvest";
import { changeDraft, draftKey, NOTE_LIMIT, parseDraft } from "@/lib/tasks/crew-mobile";
import { needsEarlyConfirmation } from "@/lib/tasks/workday";

type Props={
  actor:string; taskId:string; title:string; lang:"en"|"es"|"both"; startsOn:string; today:string;
  disabled?:boolean; busy?:boolean; sample?:boolean; onFinish:(note:string)=>Promise<boolean>;
};
const primary="min-h-12 w-full rounded-xl bg-farm-green px-3 py-3 font-semibold text-white disabled:opacity-50";
const secondary="min-h-11 rounded-xl border border-farm-dark/20 bg-white px-3 py-2 text-sm font-semibold text-farm-green-dark disabled:opacity-50";

function listenForConnection(notify:()=>void) {
  window.addEventListener("online",notify);
  window.addEventListener("offline",notify);
  return ()=>{
    window.removeEventListener("online",notify);
    window.removeEventListener("offline",notify);
  };
}
const connection=()=>navigator.onLine;
const serverConnection=():boolean|null=>null;

/** The device draft never joins the task request until the worker resumes,
 * reviews and explicitly confirms it. Practice only uses component state. */
export function CrewFinish({actor,taskId,title,lang,startsOn,today,disabled,busy,sample=false,onFinish}:Props) {
  const key=draftKey(actor,taskId);
  const online=useSyncExternalStore<boolean|null>(listenForConnection,connection,serverConnection);
  const ready=sample || online!==null;
  const offline=!sample && online===false;
  // Each card is keyed by person and task. Capture the reviewed version once,
  // including when React hides and reopens the Tasks tab. Never read practice drafts.
  const [stored,setStored]=useState<string|null>(()=>{
    if (sample || typeof window==="undefined") return null;
    try { return window.localStorage.getItem(key); } catch { return null; }
  });
  const [open,setOpen]=useState(false);
  const [note,setNote]=useState("");
  const [review,setReview]=useState(false);
  const [deleting,setDeleting]=useState(false);
  const [error,setError]=useState<"storage"|"changed"|"send"|null>(null);
  const lock=useRef(false);
  const say=(en:string,es:string)=>lang==="both"?en+" / "+es:lang==="es"?es:en;
  const strings=HARVEST_STRINGS[lang==="es"?"es":"en"];
  const early=needsEarlyConfirmation("complete",startsOn,today);
  // Match the server's disabled card until the browser supplies its connection state.
  const draft=ready ? parseDraft(stored) : null;
  const text=note.trim();
  const locked=disabled || busy || !ready;
  const finishLabel=say("Finished","Terminada");

  function keep(next:string|null) {
    if (!sample) {
      try {
        const status=changeDraft(window.localStorage,key,stored,next);
        if (status!=="saved") {
          setError(status==="changed"?"changed":"storage");
          return false;
        }
      } catch { setError("storage");return false; }
    }
    setStored(next);setError(null);setDeleting(false);setOpen(false);setNote("");
    return true;
  }

  async function finish() {
    if (locked || offline || lock.current || (draft && (!open || !text))) return;
    if ((early || text) && !review) {setReview(true);return;}
    if (!sample) {
      // A different tab can save a draft between opening this card and confirming it.
      try {
        if (window.localStorage.getItem(key)!==stored) {
          setError("changed");setReview(false);return;
        }
      } catch {
        // Ordinary completion remains available on devices with storage blocked.
        if (stored!==null) {setError("storage");setReview(false);return;}
      }
    }
    lock.current=true;
    setError(null);
    try {
      if (!await onFinish(text)) { setError("send");return; }
      if (draft) keep(null);
      setNote("");setOpen(false);
    } catch { setError("send"); }
    finally { lock.current=false;setReview(false); }
  }

  return <div className="mt-3 space-y-2 text-farm-dark">
    {review ? <div className="space-y-3 rounded-xl bg-farm-cream p-3 text-sm">
      <p className="font-semibold">{title}</p>
      {early && <p>{lang==="both" ? say("This task is scheduled for later. Is it really finished?","Esta tarea está programada para otra fecha. ¿Ya se terminó?") : strings.taskEarlyQuestion}</p>}
      {text && <>
        <p className="whitespace-pre-wrap rounded-lg bg-white p-3">{text}</p>
        <p>{sample?say("Practice only. Nothing will be sent.","Solo práctica. No se enviará nada."):
          say("This note goes on the completed task. Undo clears it.","La nota se guarda con la tarea terminada. Se borra al deshacer.")}</p>
      </>}
      <button type="button" className={primary} disabled={locked || offline} onClick={()=>void finish()}>
        {text?say("Confirm finish","Confirmar finalización"):lang==="both"?say("Yes, mark finished","Sí, marcar terminada"):strings.taskConfirmEarly}
      </button>
      <button type="button" disabled={locked} className={secondary+" w-full"} onClick={()=>setReview(false)}>{say("Cancel","Cancelar")}</button>
    </div> : <>
      {draft && !open ? <div className="space-y-2 rounded-xl bg-amber-50 p-3">
        <p className="text-sm font-semibold">{say("Draft here · not sent","Borrador aquí · sin enviar")}</p>
        <div className="flex flex-wrap gap-2">
          {!deleting && <button type="button" className={secondary} disabled={locked}
            onClick={()=>{setNote(note||draft);setOpen(true);setError(null);}}>{say("Resume draft","Retomar borrador")}</button>}
          <button type="button" className={secondary} disabled={locked}
            onClick={()=>deleting ? keep(null) : setDeleting(true)}>
            {deleting?say("Confirm deletion","Confirmar eliminación"):say("Discard draft","Eliminar borrador")}
          </button>
          {deleting && <button type="button" className={secondary} onClick={()=>setDeleting(false)}>{say("Cancel","Cancelar")}</button>}
        </div>
      </div> : <>
        <button type="button" aria-expanded={open} disabled={locked} onClick={()=>setOpen(!open)}
          className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-farm-green-dark">
          <NotebookPen className="h-5 w-5 shrink-0" aria-hidden="true"/>
          {say("Field note","Nota de campo")}{text?" · "+text.length:""}
        </button>
        {open && <div className="space-y-2 rounded-xl bg-farm-cream p-3">
          <label className="block text-sm font-semibold">{say("Observation","Observación")}
            <textarea rows={3} maxLength={NOTE_LIMIT} autoComplete="off" disabled={locked}
              className="mt-1 w-full rounded-xl border border-farm-dark/20 bg-white p-3 text-base font-normal"
              placeholder={say("What did you notice? Include the row.","¿Qué observó? Indique la hilera.")}
              value={note} onChange={e=>{setNote(e.target.value);setError(null);}}/>
          </label>
          <p className="text-xs text-farm-dark/80">{note.length} / {NOTE_LIMIT} · {sample?
            say("Practice drafts reset on reload.","Los borradores de práctica se borran al recargar."):
            say("Keep a draft only on a trusted device. It stays here until cleared. Nothing sends automatically.",
              "Guarde el borrador solo en un dispositivo de confianza. Queda aquí hasta que lo borre. No se envía automáticamente.")}</p>
          <button type="button" className={secondary} disabled={locked || !text}
            onClick={()=>keep(JSON.stringify({note:text}))}>
            {sample?say("Keep practice draft","Guardar borrador de práctica"):say("Keep draft on this device","Guardar borrador en este dispositivo")}
          </button>
        </div>}
      </>}
      <button type="button" disabled={locked || offline || (!!draft && !text) || (!!draft && !open)}
        aria-label={text || lang==="both" ? undefined : strings.taskDoneAria+": "+title}
        className={primary+" inline-flex items-center justify-center gap-2"}
        onClick={()=>void finish()}>
        <Check aria-hidden="true" className="h-5 w-5 shrink-0"/>
        {busy ? strings.taskSaving : text ? say("Finished with note","Terminada con nota") : finishLabel}
      </button>
    </>}
    {offline && <p className="text-sm text-amber-900" role="status">{say("Offline. Keep a draft and finish when connected.","Sin conexión. Guarde el borrador y termine al conectarse.")}</p>}
    {error && <p role="alert" className="text-sm text-red-800">
      {error==="storage"?say("Device storage unavailable. Copy your note before leaving.","No se pudo usar el almacenamiento. Copie la nota antes de salir."):
        error==="changed"?say("Draft changed elsewhere. Copy your note before reloading.","El borrador cambió. Copie su nota antes de recargar."):
          say("Finish not confirmed. Check the list before retrying.","No se confirmó. Revise la lista antes de volver a intentar.")}
    </p>}
    {!sample && <a className="flex min-h-11 items-center justify-center text-sm font-semibold text-farm-green-dark underline"
      href="#my-day-title">{say("Back to my day","Volver a mi día")}</a>}
  </div>;
}
