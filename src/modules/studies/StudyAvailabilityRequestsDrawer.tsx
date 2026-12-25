import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AdminDrawer } from "../../components/ui";
import { WEEKLY_CLOSED_DIRECTOR } from "../../../api/_lib/unavailabilityCourses.js";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../../services/staffChildren";
import { listTeacherAvailabilityRequests, reviewTeacherAvailabilityRequest } from "../../services/teacherAvailabilityRequests";
import type { AppUser, School, SchoolYear } from "../../types";
import { userFacingError } from "../../utils/userFacingError";
import { AvailabilityStatusPill } from "./AvailabilityStatusPill";
import { directorNotice, isSingleDate, requestCourses, requestHours, requestLine, reviewedByText } from "./availabilityRequestTexts";
import { activePublishedTimetables, composePublishedEntries } from "./sectionTimetable";
import { operationalClassLabel } from "./studyScope";
import type { PedagogicalAssignment, SchedulePeriod, StudyClass, StudySubject, StudyTeacher, TeacherAvailability, Timetable, TimetableEntry } from "./studyTypes";
import type { AvailabilityRequestStatus, TeacherAvailabilityRequest } from "./teacherAvailabilityRequests";

const EMPTY: Record<AvailabilityRequestStatus, string> = { PENDING: "en attente", APPROVED: "validée", REJECTED: "refusée" };

/** Le filtre par section est fait par le serveur (lot B) : `user`, `assignments` et `availabilities` ne servent plus ici. */
export function StudyAvailabilityRequestsDrawer({ school, year, teachers, timetables, entries, periods, subjects, classes, sourceClasses, focusRequestId, onClose }: { user: AppUser; school: School; year: SchoolYear; teachers: StudyTeacher[]; availabilities: TeacherAvailability[]; timetables: Timetable[]; entries: TimetableEntry[]; periods: SchedulePeriod[]; subjects: StudySubject[]; classes: StudyClass[]; sourceClasses?: StudyClass[]; assignments?: PedagogicalAssignment[]; focusRequestId?: string; onClose: () => void }) {
  const [items, setItems] = useState<TeacherAvailabilityRequest[]>([]);
  const [filter, setFilter] = useState<AvailabilityRequestStatus>("PENDING");
  const [selected, setSelected] = useState<TeacherAvailabilityRequest>();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const headerRefresh = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh);
  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    try { const list = await listTeacherAvailabilityRequests<TeacherAvailabilityRequest>(year.id); if (isCurrent()) { setItems(list); setLoaded(true); } }
    catch (cause) { if (isCurrent()) setError(userFacingError(cause, "Chargement impossible. Veuillez réessayer.")); }
  }, [year.id]);
  useEffect(() => { let current = true; void load(() => current); return () => { current = false; }; }, [load, school.id, headerRefresh]);
  useEffect(() => {
    if (!focusRequestId) return;
    const target = items.find((item) => item.id === focusRequestId);
    if (target) { setFilter(target.status); setSelected(target); setComment(target.reviewComment ?? ""); }
  }, [focusRequestId, items]);
  const allClasses = useMemo(() => [...(sourceClasses ?? []), ...classes], [classes, sourceClasses]);
  // Lot R5 : horaire publié de l’école + horaires publiés des sections.
  const publishedEntries = useMemo(() => composePublishedEntries({ published: activePublishedTimetables(timetables), entries, classes: allClasses }), [allClasses, entries, timetables]);
  const coursesOf = useCallback((request: TeacherAvailabilityRequest) => requestCourses({ request, entries: publishedEntries, periods,
    className: (entry) => { const found = allClasses.find((item) => item.id === entry.classId); return found ? operationalClassLabel(found) : "Classe non renseignée"; },
    subject: (entry) => subjects.find((item) => item.id === entry.subjectId)?.name ?? "Matière non renseignée" }), [allClasses, periods, publishedEntries, subjects]);

  async function decide(action: "APPROVE" | "REJECT") {
    if (!selected || busy) return;
    if (action === "REJECT" && !comment.trim()) { setError("Le motif du refus est obligatoire : écrivez-le dans « Commentaire »."); return; }
    // Le bouton reste visible ; le serveur relit l'horaire et refuse aussi.
    if (action === "APPROVE" && selected.weeklyClosed) { setError(WEEKLY_CLOSED_DIRECTOR); return; }
    if (action === "APPROVE" && !window.confirm(isSingleDate(selected) ? "Valider cette indisponibilité ? L’enseignant ne sera pas attendu à ces heures, pour cette date seulement." : "Valider cette indisponibilité pour chaque semaine ? Elle servira à construire l’horaire.")) return;
    setBusy(true); setError("");
    try { await reviewTeacherAvailabilityRequest({ requestId: selected.id, action, reviewComment: comment }); setSelected(undefined); setComment(""); void load(); }
    catch (cause) { setError(userFacingError(cause, "Traitement impossible.")); } finally { setBusy(false); }
  }
  function toggle(item: TeacherAvailabilityRequest, open: boolean) { setError(""); setSelected(open ? undefined : item); setComment(item.reviewComment ?? ""); }
  const teacherName = (id: string) => teachers.find((item) => item.id === id)?.fullName ?? "Enseignant";
  const shown = items.filter((item) => item.status === filter);
  // Pendant une décision, le message reste à côté des boutons : au téléphone, le haut de la fenêtre n'est plus visible.
  const deciding = shown.some((item) => item.id === selected?.id && item.status === "PENDING");

  return <AdminDrawer title="Demandes d’indisponibilité" closeLabel="Fermer" onClose={() => !busy && onClose()}>
    <select className="input" aria-label="Demandes à afficher" value={filter} onChange={(e) => setFilter(e.target.value as AvailabilityRequestStatus)}><option value="PENDING">En attente</option><option value="APPROVED">Validées</option><option value="REJECTED">Refusées</option></select>
    {error && !deciding && <ErrorNotice error={error} />}
    {loaded && !error && !shown.length && <Notice tone="info" role="status">Aucune demande {EMPTY[filter]}.</Notice>}
    <div className="grid gap-2">{shown.map((item) => { const open = selected?.id === item.id, reviewed = reviewedByText(item, school.timeZone);
      // Cours touchés : visibles sans ouvrir la carte. Rien pour une demande refusée, ni pour « chaque semaine ».
      const single = isSingleDate(item), courses = single && item.status !== "REJECTED" ? coursesOf(item) : [];
      const notice = single ? item.status !== "REJECTED" : item.status === "PENDING"; return <article key={item.id} className="grid min-w-0 gap-3 rounded border border-slate-200 p-3 text-sm" data-availability-request={item.status}>
      <button type="button" aria-expanded={open} onClick={() => toggle(item, open)} className="flex min-w-0 items-start justify-between gap-2 text-left">
        <span className="min-w-0"><strong className="block break-words text-ink">{teacherName(item.teacherId)}</strong><span className="block text-slate-600">{requestLine(item)}</span><span className="block text-slate-600">{requestHours(item)}</span></span>
        <AvailabilityStatusPill status={item.status} />
      </button>
      <p className="break-words">{item.reason}</p>
      {notice && <Notice tone={courses.length || item.weeklyClosed ? "wait" : "info"}>{directorNotice(item, courses)}</Notice>}
      {courses.map((course) => <p key={course.id} className="break-words border-t border-slate-100 pt-2"><b className="block text-ink">{course.time} · {course.className}</b><span className="text-slate-600">{course.subject}</span></p>)}
      {!open && item.status === "PENDING" && <button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={() => toggle(item, false)}>Décider</button>}
      {open && <>
        {item.status === "PENDING" ? <>
          <label className="grid gap-1 font-semibold">Commentaire<textarea className="input min-h-20" value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          {error && <ErrorNotice error={error} />}
          <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => void decide("REJECT")}>Refuser</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void decide("APPROVE")}>Valider</button></ButtonBar>
        </> : item.reviewComment && <p className="break-words">Réponse : {item.reviewComment}</p>}
      </>}
      {reviewed && <p className="border-t border-slate-100 pt-2 text-xs text-slate-500">{reviewed}</p>}
    </article>; })}</div>
  </AdminDrawer>;
}
