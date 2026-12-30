// « Absence justifiée » du parent (décisions de Pacifique, 28 et 29/12/2026) : demander pour ses enfants, suivre et annuler tant que c'est en attente.
import { useCallback, useEffect, useState } from "react";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { BackLevel, useDrawerLevel } from "../../components/ui/drawerLevel";
import { DrawerTabs } from "../../components/ui/DrawerTabs";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { requestStudentAbsences, saveStudentAbsenceRequest, type StudentAbsence, type StudentAbsenceView } from "../../services/provisioning";
import { publicServerMessage } from "../../services/requestFailure";
import type { School } from "../../types";
import { AbsenceCard } from "./AbsenceCard";
import { AbsenceFields, type AbsenceInput } from "./AbsenceFields";

export type ParentAbsenceTab = "new" | "mine";
const TABS: { key: ParentAbsenceTab; label: string }[] = [{ key: "new", label: "Nouvelle demande" }, { key: "mine", label: "Mes demandes" }];

function RequestForm({ view, busy, error, onCancel, onSubmit }: { view: StudentAbsenceView; busy: boolean; error: unknown; onCancel: () => void; onSubmit: (studentIds: string[], value: AbsenceInput, requestId: string) => void }) {
  const children = view.children ?? [];
  const [chosen, setChosen] = useState<string[]>(children.length === 1 ? [children[0].id] : []);
  const [touched, setTouched] = useState(false);
  useDrawerLevel({ dirty: touched, locked: busy });
  return <div onChange={() => setTouched(true)}>
    <AbsenceFields today={view.today} chosen={chosen.join()} missing={chosen.length ? "" : "Choisissez au moins un enfant."} busy={busy} error={error} submitLabel="Soumettre" busyLabel="Envoi…" onCancel={onCancel} onSubmit={(value, requestId) => onSubmit(chosen, value, requestId)}
      reasonNote="Le motif est lu seulement par vous, le Directeur de discipline, l'Administrateur et le Directeur des études.">
      <p className="note-titre">Le Directeur de discipline ou l'Administrateur répond à votre demande. Vous êtes prévenu de la réponse.</p>
      <fieldset className="grid min-w-0 gap-2"><legend className="mb-1 text-sm font-semibold">Enfants concernés</legend>
        {children.map((child) => <label key={child.id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded border border-slate-300 bg-white px-3 py-2 text-sm">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-mint" checked={chosen.includes(child.id)} onChange={(event) => setChosen((current) => children.map(({ id }) => id).filter((id) => (id === child.id ? event.target.checked : current.includes(id))))} />
          <span className="min-w-0 break-words font-semibold text-ink">{child.name}<span className="block text-xs font-normal text-slate-600">{child.className}</span></span>
        </label>)}
        {chosen.length > 1 && <p className="text-xs text-slate-600">{chosen.length} enfants choisis : {chosen.length} demandes séparées, chacune avec sa réponse.</p>}
      </fieldset>
    </AbsenceFields>
  </div>;
}

function CancelRequest({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="secondary-button w-full justify-center" onClick={() => setAsking(true)}>Annuler la demande</button>;
  return <div className="grid min-w-0 gap-2"><BackLevel close={() => setAsking(false)} />
    <p className="font-semibold text-ink">Annuler cette demande ?</p>
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setAsking(false)}>Garder</button>
      <button type="button" className="inline-flex items-center justify-center rounded bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={onConfirm}><ButtonLoading busy={busy} label="Annulation…" shortLabel="Annulation…">Annuler la demande</ButtonLoading></button>
    </ButtonBar>
  </div>;
}

export function ParentAbsenceDrawer({ school, initialTab = "new", onClose }: { school: School; initialTab?: ParentAbsenceTab; onClose: () => void }) {
  const [view, setView] = useState<StudentAbsenceView | null>(null);
  const [tab, setTab] = useState<ParentAbsenceTab>(initialTab);
  const [loadError, setLoadError] = useState<unknown>(null), [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(""), [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setLoadError(null);
    try { setView(await requestStudentAbsences(school.id)); } catch (failure) { setLoadError(failure); }
  }, [school.id]);
  useEffect(() => { void load(); }, [load]);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key); setError(null); setNotice("");
    try { await action(); await load(); } catch (failure) { setError(publicServerMessage(failure) || failure); } finally { setBusy(""); }
  }
  const submit = (studentIds: string[], value: AbsenceInput, requestId: string) => void run("send", async () => {
    await saveStudentAbsenceRequest({ schoolId: school.id, operation: "request", studentIds, requestId, ...value });
    setTab("mine"); setNotice(studentIds.length > 1 ? `${studentIds.length} demandes envoyées.` : "Demande envoyée.");
  });
  const cancel = (item: StudentAbsence) => void run(item.id, async () => {
    const reply = await saveStudentAbsenceRequest({ schoolId: school.id, operation: "cancel", id: item.id });
    if (reply.already) setNotice("L'école a déjà répondu à cette demande.");
  });
  const timeZone = school.timeZone || "Africa/Kinshasa", items = view?.items ?? [];
  return <AdminDrawer title="Absence justifiée" phoneEdge onClose={onClose} closeLabel="Fermer Absence justifiée" toolbar={<DrawerTabs label="Absence justifiée" tabs={TABS} value={tab} onChange={(next) => { setTab(next); setError(null); setNotice(""); }} />}>
    {!view ? loadError ? <ErrorNotice error={loadError} load="Vos demandes n'ont pas pu être chargées" onRetry={load} /> : <LoadingSkeleton label="Chargement de vos demandes…" shape="cards" count={3} />
      : tab === "new" ? view.children?.length ? <RequestForm view={view} busy={busy === "send"} error={error} onCancel={onClose} onSubmit={submit} /> : <p className="text-sm text-slate-600">Aucun enfant inscrit cette année sur votre compte.</p>
      : <div className="grid min-w-0 gap-3" data-absence-list>
        {notice && <Notice tone="info" role="status">{notice}</Notice>}
        <ErrorNotice error={error} />
        {loadError ? <ErrorNotice error={loadError} load="Vos demandes n'ont pas pu être rechargées" onRetry={load} /> : null}
        {!items.length && <p className="text-sm text-slate-600">Aucune demande pour le moment.</p>}
        {items.map((item) => <AbsenceCard key={item.id} item={item} parent timeZone={timeZone}>
          {item.status === "pending" && <CancelRequest busy={busy === item.id} onConfirm={() => cancel(item)} />}
        </AbsenceCard>)}
      </div>}
  </AdminDrawer>;
}
