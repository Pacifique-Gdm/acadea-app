// « Absences justifiées » de l'école (décisions de Pacifique, 28 et 29/12/2026). Directeur de discipline (ses sections) et Administrateur
// (toute l'école) : répondre, enregistrer en personne, annuler une validation. Directeur des études : lecture seule. Le serveur vérifie tout.
import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { REFUSAL_MAX } from "../../../api/_lib/studentAbsenceRules.js";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { BackLevel, useDrawerLevel } from "../../components/ui/drawerLevel";
import { DrawerTabs } from "../../components/ui/DrawerTabs";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import type { MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { requestStudentAbsences, saveStudentAbsenceRequest, type StudentAbsence, type StudentAbsenceView } from "../../services/provisioning";
import { publicServerMessage } from "../../services/requestFailure";
import type { AppUser, School, Student } from "../../types";
import { formatStudentClassName } from "../../utils/studentClasses";
import { AbsenceCard, CARD_GRID } from "./AbsenceCard";
import { AbsenceFields, type AbsenceInput } from "./AbsenceFields";
import { alreadyText, filterAbsences, WEEK_CHOICES, type ListedStatus, type WeekChoice } from "./absenceView";
import { absencesChanged, setPendingAbsences } from "./pendingAbsences";

type Tab = "pending" | "validated" | "refused";
const TITLE = "Absences justifiées";
const EMPTY: Record<Tab, string> = { pending: "Aucune demande en attente.", validated: "Aucune absence validée.", refused: "Aucune demande refusée." };
const RED_BUTTON = "inline-flex items-center justify-center rounded bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const nameOf = (student: Student) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ");

function PendingActions({ item, busy, onValidate, onRefuse }: { item: StudentAbsence; busy: boolean; onValidate: () => void; onRefuse: (refusal: string) => void }) {
  const [refusing, setRefusing] = useState(false), [refusal, setRefusal] = useState(""), [problem, setProblem] = useState("");
  if (refusing) return <form className="grid min-w-0 gap-2" noValidate onSubmit={(event) => { event.preventDefault(); if (refusal.trim()) onRefuse(refusal.trim()); else setProblem("Écrivez la raison du refus."); }}>
    <BackLevel close={() => setRefusing(false)} />
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Raison du refus (obligatoire)<textarea className="input min-h-20" maxLength={REFUSAL_MAX} value={refusal} onChange={(event) => { setRefusal(event.target.value); setProblem(""); }} /></label>
    <p className="text-xs text-slate-600">Le parent lit cette raison dans « Mes demandes ».</p>
    {problem && <Notice tone="error" role="alert">{problem}</Notice>}
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setRefusing(false)}>Retour</button>
      <button type="submit" className={RED_BUTTON} disabled={busy}><ButtonLoading busy={busy} label="Refus…" shortLabel="Refus…">Refuser la demande</ButtonLoading></button>
    </ButtonBar>
  </form>;
  return <>
    {Boolean(item.toldAbsent?.length) && <Notice tone="wait">L'élève est compté{item.sex === "F" ? "e" : ""} absent{item.sex === "F" ? "e" : ""} et le parent a déjà reçu le message. Si vous validez, l'affichage est corrigé et le parent est prévenu.</Notice>}
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setRefusing(true)}>Refuser</button>
      <button type="button" className="primary-button justify-center" disabled={busy} onClick={onValidate}><ButtonLoading busy={busy} label="Validation…" shortLabel="Validation…">Valider</ButtonLoading></button>
    </ButtonBar>
  </>;
}
function RevokeAction({ item, busy, onRevoke }: { item: StudentAbsence; busy: boolean; onRevoke: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="secondary-button w-full justify-center" onClick={() => setAsking(true)}>Annuler la validation</button>;
  return <div className="grid min-w-0 gap-2"><BackLevel close={() => setAsking(false)} />
    <p className="font-semibold text-ink">Annuler cette validation ?</p>
    <p className="text-slate-600">L'élève redevient « {item.sex === "F" ? "Absente" : "Absent"} » pour ces jours. Le parent est prévenu.</p>
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setAsking(false)}>Garder</button>
      <button type="button" className={RED_BUTTON} disabled={busy} onClick={onRevoke}><ButtonLoading busy={busy} label="Annulation…" shortLabel="Annulation…">Annuler la validation</ButtonLoading></button>
    </ButtonBar>
  </div>;
}

function InPersonForm({ today, students, busy, error, onCancel, onSubmit }: { today: string; students: Student[]; busy: boolean; error: unknown; onCancel: () => void; onSubmit: (studentId: string, value: AbsenceInput, requestId: string) => void }) {
  const [className, setClassName] = useState(""), [studentId, setStudentId] = useState(""), [touched, setTouched] = useState(false);
  useDrawerLevel({ back: onCancel, dirty: touched, locked: busy });
  const active = useMemo(() => students.filter((student) => (student.status ?? "ACTIVE") === "ACTIVE"), [students]);
  const classes = useMemo(() => [...new Set(active.map(formatStudentClassName))].filter(Boolean).sort(new Intl.Collator("fr", { numeric: true }).compare), [active]);
  const pupils = active.filter((student) => formatStudentClassName(student) === className).sort((left, right) => nameOf(left).localeCompare(nameOf(right), "fr"));
  return <div className="max-w-2xl" onChange={() => setTouched(true)}>
    <AbsenceFields today={today} chosen={studentId} missing={className ? studentId ? "" : "Choisissez l'élève." : "Choisissez la classe."} busy={busy} error={error} submitLabel="Enregistrer" busyLabel="Enregistrement…" onCancel={onCancel} onSubmit={(value, requestId) => onSubmit(studentId, value, requestId)}
      reasonNote="Votre nom et l'heure sont gardés. Le motif n'est jamais écrit dans un message.">
      <p className="note-titre">Le parent est venu ou a appelé. L'absence est validée tout de suite, et le parent est prévenu.</p>
      <label className="grid min-w-0 gap-1 text-sm font-semibold">Classe<select className="input" value={className} onChange={(event) => { setClassName(event.target.value); setStudentId(""); }}><option value="">Choisir la classe</option>{classes.map((name) => <option key={name}>{name}</option>)}</select></label>
      <label className="grid min-w-0 gap-1 text-sm font-semibold">Élève<select className="input" value={studentId} disabled={!className} onChange={(event) => setStudentId(event.target.value)}><option value="">Choisir l'élève</option>{pupils.map((student) => <option key={student.id} value={student.id}>{nameOf(student)}</option>)}</select></label>
    </AbsenceFields>
  </div>;
}

export function SchoolAbsencesDrawer({ user, school, students, onClose }: { user: Pick<AppUser, "id" | "role">; school: School; students: Student[]; onClose: () => void }) {
  const [view, setView] = useState<StudentAbsenceView | null>(null);
  const [tab, setTab] = useState<Tab>("pending"), [recording, setRecording] = useState(false), [year, setYear] = useState(false);
  const [status, setStatus] = useState<ListedStatus>(""), [className, setClassName] = useState(""), [week, setWeek] = useState<WeekChoice>("");
  const [loadError, setLoadError] = useState<unknown>(null), [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(""), [notice, setNotice] = useState("");
  const decides = user.role !== "study_director", timeZone = school.timeZone || "Africa/Kinshasa";
  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await requestStudentAbsences(school.id, year ? { period: "year" } : {});
      setView(next); setPendingAbsences(school.id, user.id, next.items?.filter((item) => item.status === "pending").length ?? 0);
    } catch (failure) { setLoadError(failure); }
  }, [school.id, user.id, year]);
  useEffect(() => { void load(); }, [load]);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key); setError(null); setNotice("");
    try { await action(); absencesChanged(); await load(); }
    catch (failure) { setError(publicServerMessage(failure) || failure); if (/not-found/.test(String(failure))) await load(); } finally { setBusy(""); }
  }
  const answer = (item: StudentAbsence, operation: "validate" | "refuse" | "revoke", refusal?: string) => void run(item.id, async () => {
    const reply = await saveStudentAbsenceRequest({ schoolId: school.id, operation, id: item.id, ...(refusal ? { refusal } : {}) });
    if (reply.already && reply.status) setNotice(alreadyText(item.studentName, { status: reply.status, by: reply.by ?? null }));
  });
  const record = (studentId: string, value: AbsenceInput, requestId: string) => void run("record", async () => {
    await saveStudentAbsenceRequest({ schoolId: school.id, operation: "record", studentId, requestId, ...value });
    setRecording(false); setTab("validated"); setNotice("Absence enregistrée et validée. Le parent est prévenu.");
  });

  const items = view?.items ?? [], pending = items.filter((item) => item.status === "pending");
  // « Validées » garde aussi une validation annulée ensuite, avec sa pastille « Annulée ».
  const shown = !decides ? filterAbsences(items, { status, className, week, today: view?.today ?? "" }) : tab === "pending" ? pending : items.filter((item) => (tab === "validated" ? ["validated", "revoked"] : ["refused"]).includes(item.status));
  const scope = !view ? "" : view.wholeSchool ? "Toute l'école." : view.sections?.length ? `Vos sections : ${view.sections.join(", ")}.` : "Aucune section n'est encore liée à votre compte.";
  const choose = (next: Tab) => { setTab(next); setError(null); setNotice(""); };
  const classes = [...new Set(items.map((item) => item.className))].filter(Boolean).sort(new Intl.Collator("fr", { numeric: true }).compare);
  const list = "input min-w-0 truncate max-sm:px-1 max-sm:text-center max-sm:appearance-none";
  const toolbar = recording ? undefined : decides
    ? <DrawerTabs label={TITLE} value={tab} onChange={choose} tabs={[{ key: "pending", label: `En attente (${view ? pending.length : "…"})` }, { key: "validated", label: "Validées" }, { key: "refused", label: "Refusées" }]} />
    : <ButtonBar className="grid grid-cols-3 gap-2" data-absence-filters>
      <select aria-label="États" className={list} value={status} onChange={(event) => setStatus(event.target.value as ListedStatus)}><option value="">États</option><option value="pending">En attente</option><option value="validated">Validées</option><option value="refused">Refusées</option><option value="revoked">Annulées</option></select>
      <select aria-label="Classes" className={list} value={className} onChange={(event) => setClassName(event.target.value)}><option value="">Classes</option>{classes.map((name) => <option key={name}>{name}</option>)}</select>
      <select aria-label="Semaine" className={list} value={week} onChange={(event) => { const next = event.target.value as WeekChoice; setWeek(next); setYear(next === "year"); }}>{WEEK_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select>
    </ButtonBar>;

  return <AdminDrawer title={recording ? "Enregistrer une absence" : TITLE} width="full" phoneEdge onClose={onClose} closeLabel={`Fermer ${TITLE}`} toolbar={toolbar}>
    {!view ? loadError ? <ErrorNotice error={loadError} load="Les absences justifiées n'ont pas pu être chargées" onRetry={load} /> : <LoadingSkeleton label="Chargement des absences justifiées…" shape="cards" count={3} />
      : recording ? <InPersonForm today={view.today} students={students} busy={busy === "record"} error={error} onCancel={() => { setRecording(false); setError(null); }} onSubmit={record} />
      : <div className="grid min-w-0 gap-3" data-absence-list>
        <p className="note-titre">{scope} {decides ? "La première réponse compte." : "Lecture seule."}</p>
        {view.canDecide && <button type="button" className="primary-button w-full justify-center" onClick={() => { setRecording(true); setError(null); setNotice(""); }}><Plus className="h-4 w-4" aria-hidden="true" /> Enregistrer une absence</button>}
        {notice && <Notice tone="info" role="status">{notice}</Notice>}
        <ErrorNotice error={error} />
        {loadError ? <ErrorNotice error={loadError} load="Les absences justifiées n'ont pas pu être rechargées" onRetry={load} /> : null}
        {!shown.length && <p className="text-sm text-slate-600">{decides ? EMPTY[tab] : "Aucune demande pour ce choix."}</p>}
        <div className={CARD_GRID}>{shown.map((item) => <AbsenceCard key={item.id} item={item} timeZone={timeZone}>
          {view.canDecide && item.status === "pending" && <PendingActions item={item} busy={busy === item.id} onValidate={() => answer(item, "validate")} onRefuse={(refusal) => answer(item, "refuse", refusal)} />}
          {view.canDecide && item.status === "validated" && <RevokeAction item={item} busy={busy === item.id} onRevoke={() => answer(item, "revoke")} />}
        </AbsenceCard>)}</div>
        {decides && tab !== "pending" && !year && <button type="button" className="secondary-button w-full justify-center" onClick={() => setYear(true)}>Voir toute l'année</button>}
      </div>}
  </AdminDrawer>;
}

type EntryProps = { user: Pick<AppUser, "id" | "role">; school: School; students: Student[] };
export function SchoolAbsencesEntry({ trigger, ...props }: EntryProps & { trigger: MenuToolTrigger }) {
  const [open, setOpen] = useState(false);
  return <>{trigger(() => setOpen(true))}{open && <SchoolAbsencesDrawer {...props} onClose={() => setOpen(false)} />}</>;
}
/** Page « Présence » : rappel des demandes qui attendent ; rien s'il n'y en a pas. */
export function PendingAbsencesNotice({ count, ...props }: EntryProps & { count: number }) {
  const [open, setOpen] = useState(false);
  return <>
    {count > 0 && <Notice tone="wait" className="mb-4" data-absences-en-attente action={<button type="button" className="secondary-button w-full justify-center" onClick={() => setOpen(true)}>Voir les demandes</button>}>
      {count > 1 ? `${count} demandes d'absence attendent votre réponse.` : "1 demande d'absence attend votre réponse."}</Notice>}
    {open && <SchoolAbsencesDrawer {...props} onClose={() => setOpen(false)} />}
  </>;
}
