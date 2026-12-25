import { useEffect, useState } from "react";
import { AdminDrawer, ButtonLoading, LoadingSkeleton } from "../../components/ui";
import { WEEKLY_CLOSED_TEACHER } from "../../../api/_lib/unavailabilityCourses.js";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import type { AppUser, School, SchoolYear } from "../../types";
import { formatDateAtHour } from "../../utils/roleLabels";
import { userFacingError } from "../../utils/userFacingError";
import { AvailabilityStatusPill } from "../studies/AvailabilityStatusPill";
import { effectText, previewText, requestCourses, requestDay, requestHours, requestKind, reviewedByText } from "../studies/availabilityRequestTexts";
import type { SchedulePeriod, StudyTeacher, TimetableEntry } from "../studies/studyTypes";
import type { AvailabilityRecurrence, AvailabilityRequestType, TeacherAvailabilityRequest } from "../studies/teacherAvailabilityRequests";
import { availabilityToday, createAvailabilityRequest, subscribeToOwnAvailabilityRequests } from "./teacherAvailabilityRequestService";

/** Horaire publié de l'enseignant, pour lui dire l'effet de sa demande sur ses cours. */
type OwnTimetable = { entries: TimetableEntry[]; periods: SchedulePeriod[]; className: (entry: TimetableEntry) => string; subject: (entry: TimetableEntry) => string };
const KINDS: [AvailabilityRecurrence, string][] = [["WEEKLY", "Chaque semaine"], ["SINGLE_DATE", "Une seule date"]];

export function TeacherAvailabilityRequestsDrawer({ user, school, year, teacher, timetable, weeklyClosed, focusRequestId, onClose }: { /** Un horaire publié concerne cet enseignant : plus de « Chaque semaine ». */ weeklyClosed: boolean; user: AppUser; school: School; year: SchoolYear; teacher: StudyTeacher; timetable: OwnTimetable; focusRequestId?: string; onClose: () => void }) {
  const [items, setItems] = useState<TeacherAvailabilityRequest[]>([]);
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const [form, setForm] = useState(false);
  // Aucun choix au départ : l'enseignant dit lui-même si c'est pour toutes les semaines ou une seule fois.
  const [recurrence, setRecurrence] = useState<AvailabilityRecurrence>();
  const [closedNotice, setClosedNotice] = useState(false);
  const [date, setDate] = useState("");
  const [type, setType] = useState<AvailabilityRequestType>("FULL_DAY");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => subscribeToOwnAvailabilityRequests({ user, schoolId: school.id, schoolYearId: year.id, teacherId: teacher.id,
    onData: (next) => { setItemsLoaded(true); setItems(focusRequestId ? [...next].sort((a, b) => a.id === focusRequestId ? -1 : b.id === focusRequestId ? 1 : b.createdAt.localeCompare(a.createdAt)) : next); },
    onError: (cause) => setError(userFacingError(cause, "Chargement impossible. Veuillez réessayer.")) }), [focusRequestId, school.id, teacher.id, user, year.id]);

  const coursesOf = (request: Parameters<typeof requestHours>[0]) => requestCourses({ request: { ...request, teacherId: teacher.id }, ...timetable });
  const draft = { requestedDate: date, requestType: type, recurrence, startTime: start, endTime: end };
  const preview = recurrence && date ? previewText(draft, coursesOf(draft)) : "";

  /** « Chaque semaine » reste visible après la publication, mais son toucher explique quoi faire. */
  function choose(value: AvailabilityRecurrence) {
    const refused = value === "WEEKLY" && weeklyClosed;
    setClosedNotice(refused); setError("");
    if (!refused) setRecurrence(value);
  }
  function closeForm() {
    setForm(false); setRecurrence(undefined); setClosedNotice(false); setDate(""); setType("FULL_DAY"); setStart(""); setEnd(""); setReason(""); setError("");
  }
  async function submit() {
    if (busy) return;
    if (!recurrence) { setError("Choisissez « Chaque semaine » ou « Une seule date »."); return; }
    setBusy(true); setError("");
    try {
      await createAvailabilityRequest({ user, schoolId: school.id, schoolYearId: year.id, teacherId: teacher.id, timeZone: school.timeZone, recurrence, requestedDate: date, requestType: type, startTime: start, endTime: end, reason, existing: items });
      closeForm();
    } catch (cause) { setError(userFacingError(cause, "Création impossible.")); } finally { setBusy(false); }
  }

  if (form) return <AdminDrawer key="demande" title="Nouvelle demande" closeLabel="Fermer" onClose={() => !busy && closeForm()}>
    <div className="grid gap-3">
      {/* Sous 360 de large, le rond laisse sa place au texte : les deux choix tiennent à égalité, le cadre vert montre le choix. */}
      <ButtonBar className="grid grid-cols-2 gap-1 sm:gap-2" role="radiogroup" aria-label="Pour quand ?">
        {KINDS.map(([value, label]) => { const chosen = recurrence === value; return <button key={value} type="button" role="radio" aria-checked={chosen} onClick={() => choose(value)}
          className={`inline-flex min-h-[2.625rem] min-w-0 items-center justify-center gap-1 rounded border px-2 py-2 text-sm font-semibold sm:gap-2 ${chosen ? "border-mint bg-teal-50 text-ink ring-1 ring-mint" : "border-slate-200 bg-white text-slate-600"}`}>
          <span aria-hidden="true" className={`h-3 w-3 shrink-0 max-[359px]:hidden rounded-full bg-white sm:h-4 sm:w-4 ${chosen ? "border-4 border-mint sm:border-[5px]" : "border-2 border-slate-400"}`} />{label}</button>; })}
      </ButtonBar>
      {closedNotice && <Notice tone="wait" role="status">{WEEKLY_CLOSED_TEACHER}</Notice>}
      <label className="grid gap-1 text-sm font-semibold">Date<input className="input" type="date" min={availabilityToday(school.timeZone)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="grid gap-1 text-sm font-semibold">Type d’indisponibilité<select className="input" value={type} onChange={(e) => setType(e.target.value as AvailabilityRequestType)}><option value="FULL_DAY">Journée complète</option><option value="TIME_RANGE">Plage horaire</option></select></label>
      {type === "TIME_RANGE" && <div className="grid grid-cols-2 gap-2"><label className="grid gap-1 text-sm font-semibold">Heure de début<input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label><label className="grid gap-1 text-sm font-semibold">Heure de fin<input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></label></div>}
      <label className="grid gap-1 text-sm font-semibold">Motif<textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <p className="text-sm text-slate-600">Maladie, maternité, accident ou deuil : c’est un congé. Prévenez l’Administrateur ou le Secrétaire.</p>
      {preview && <Notice tone="info" role="status">{preview}</Notice>}
      {error && <ErrorNotice error={error} />}
      <ButtonBar className="grid grid-cols-2 gap-2"><button className="secondary-button justify-center" type="button" disabled={busy} onClick={closeForm}>Annuler</button><button className="primary-button justify-center" type="button" disabled={busy} onClick={() => void submit()}><ButtonLoading busy={busy} label="Envoi de la demande…" shortLabel="Envoi…">{"Envoyer"}</ButtonLoading></button></ButtonBar>
    </div>
  </AdminDrawer>;

  return <AdminDrawer key="liste" title="Mes demandes d’indisponibilité" closeLabel="Fermer" onClose={onClose}>
    <button className="primary-button w-full justify-center" type="button" onClick={() => { setError(""); setForm(true); }}>Nouvelle demande</button>
    {error && <ErrorNotice error={error} />}
    <div className="grid gap-3">
      {items.map((item) => { const reviewed = reviewedByText(item, school.timeZone); return <article key={item.id} data-availability-request={item.status} className="grid gap-2 rounded border border-slate-200 bg-white p-4 text-sm">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><strong className="block break-words text-ink">{requestDay(item)}</strong><span className="text-slate-600">{requestKind(item)} · {requestHours(item)}</span></div><AvailabilityStatusPill status={item.status} /></div>
        <p className="break-words">{effectText(item, coursesOf(item))}</p>
        {item.reviewComment && <p className="break-words">Réponse : {item.reviewComment}</p>}
        <p className="break-words text-slate-600">Motif : {item.reason}</p>
        <p className="border-t border-slate-100 pt-2 text-xs text-slate-500">{reviewed && <span className="block">{reviewed}</span>}<span className="block">Demandée le {formatDateAtHour(item.createdAt)}</span></p>
      </article>; })}
      {!itemsLoaded ? !error && <LoadingSkeleton label="Chargement de vos demandes…" shape="rows" count={2} /> : !items.length && <p className="text-sm text-slate-500">Aucune demande.</p>}
    </div>
  </AdminDrawer>;
}
