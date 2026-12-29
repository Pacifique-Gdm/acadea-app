import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { AdminDrawer, ButtonLoading, FrenchDateField } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { scrollToShow } from "../../components/ui/buttonBarScroll";
import { Notice } from "../../components/ui/Notice";
import { countLabel } from "../../utils/plural";
import { userFacingError } from "../../utils/userFacingError";
import { dayBefore, departureError, departureOutsidePause, longDay, pauseAtDeparture, proposedDeparture, shortDay } from "../../../api/_lib/timetableChangeDates.js";
import type { SchoolLeaveView } from "../../services/provisioning";
import { timetableHourPlan } from "./blockedHours";
import { freeHourNotes, placeFreeHourText } from "./changeFreeHours";
import { leaveNotes } from "./changeNotes";
import type { FreeHourPlacementSetting } from "./freeHourPlacement";
import { scheduleHourRows } from "./hourPlanRows";
import { Sentences } from "./Sentences";
import { MoveCourseDrawer } from "./MoveCourseDrawer";
import { applyExchange, buildSessions, changedSessions, changesForStudents, checkChange, classesTouched, className, conflictsOf, exchangeFor, hoursToPlace, momentText, placeAll, placementsOf, placeSession, proposalsFor, readyToPublish, sameSlot, sessionEntries, sessionsToPlace, slotText, subjectName, teachersTouched, teacherName, timetableChanges, type ChangeContext, type CourseSession } from "./publishedChange";
import { assignmentAppliesToClass } from "./studyCourseScope";
import { studyDayLabel } from "./studySchedule";
import { TimetableLegend, TimetableWeekGrid, type TimetableGridCell } from "./TimetableWeekGrid";
import { publishTimetableChange, type ChangeResult } from "./timetableChangeClient";
import type { SchedulePeriod, StudyClass, StudyTeacher, Timetable, TimetableEntry } from "./studyTypes";

const STEPS = ["Changer", "Conflits", "À replacer", "Résumé"];
const CHECKED = (from: string) => ["Un enseignant n’est jamais pris deux fois, même dans une autre section", "Une classe n’a jamais deux cours à la même heure", "Une salle ne reçoit jamais deux cours à la même heure", "Jours de repos et indisponibilités de chaque semaine", "Heures réservées et récréations", "Jours de cours et vacation de chaque classe", "Nombre d’heures de chaque cours", "Cours doubles gardés ensemble", `Congés et absences d’une seule date, à partir du ${shortDay(from)}`];
const cards = "grid min-w-0 gap-3 lg:grid-cols-2 xl:grid-cols-3";

function Card({ children }: { children: ReactNode }) { return <div className="grid min-w-0 content-start gap-3 rounded border border-slate-200 bg-white p-3">{children}</div>; }
function CourseCard({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  return <article className="grid min-w-0 content-start gap-2 rounded border border-slate-200 bg-white p-3"><div className="min-w-0"><h4>{title}</h4><div className="text-sm text-slate-600">{detail}</div></div>{children}</article>;
}
/** Avant, puis à partir de la date. */
function BeforeAfter({ before, after, from }: { before: string; after: string; from: string }) {
  return <dl className="grid min-w-0 gap-1 text-sm sm:grid-cols-2 sm:gap-3"><div className="min-w-0"><dt className="text-xs text-slate-500">Avant</dt><dd className="text-slate-600">{before}</dd></div><div className="min-w-0"><dt className="text-xs text-slate-500">À partir du {shortDay(from)}</dt><dd className="font-semibold text-ink">{after}</dd></div></dl>;
}
const GoodNews = ({ children }: { children: ReactNode }) => <div role="status" className="rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800"><p>{children}</p></div>;

/**
 * Modifier l'horaire publié (F1, maquette acceptée le 26/12/2026) : changer, voir les conflits, replacer, résumer, publier à une date.
 * Tout reste dans cette fenêtre jusqu'à « Publier » : aucune écriture avant. Le serveur refait ensuite les mêmes contrôles.
 */
export function PublishedChangeDrawer({ base, source, sourceEntries, baseEntries, basePeriods, contextFor, timetables, sourceFingerprint, classes, scheduleClasses, teachers, sections, leave, placement, postponeError, yearEnd, onClose, onPublished }: {
  /** Horaire publié actif (deux documents pour CTEB + Secondaire). */
  base: readonly Timetable[];
  /** Ancienne version à reprendre ; absente = on part de l'horaire publié. */
  source?: Pick<Timetable, "version"> & { ids: string[] };
  sourceEntries: readonly TimetableEntry[];
  baseEntries: readonly TimetableEntry[];
  /** Heures de l'horaire publié. */
  basePeriods: SchedulePeriod[];
  contextFor: (from: string) => ChangeContext;
  timetables: readonly Timetable[];
  sourceFingerprint: string;
  classes: readonly StudyClass[];
  scheduleClasses: StudyClass[];
  teachers: readonly StudyTeacher[];
  /** Sections de cet horaire (toutes celles de l'école pour un horaire d'établissement). */
  sections: readonly string[];
  leave: SchoolLeaveView;
  /** Place choisie pour les heures libres : avertit seulement. */
  placement?: FreeHourPlacementSetting;
  /** Date qui laisserait trop longtemps l'ancien horaire en place, à cause d'une autre section. */
  postponeError?: (from: string) => string | null;
  yearEnd?: string;
  onClose: () => void;
  onPublished: (result: ChangeResult, from: string) => void;
}) {
  const [from, setFrom] = useState(() => proposedDeparture(leave.today, leave.pauses, sections));
  const [validDate, setValidDate] = useState(true);
  const [step, setStep] = useState(1);
  const [view, setView] = useState<"class" | "teacher">("class");
  const [selected, setSelected] = useState(classes[0]?.id ?? "");
  const [movingId, setMovingId] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [confirmReplace, setConfirmReplace] = useState(false), [confirmLeave, setConfirmLeave] = useState(false);
  const planned = base[0].nextChange;
  const context = useMemo(() => contextFor(from), [contextFor, from]);
  const { problem } = context;
  // Attributions ou disponibilités changées pendant le travail : on le dit, et l'on repart de l'état du jour.
  const [openedWith, setOpenedWith] = useState(sourceFingerprint);
  const start = useMemo(() => buildSessions(problem, sourceEntries), [problem, sourceEntries]);
  const [sessions, setSessions] = useState<CourseSession[]>(() => {
    if (!source) return start.sessions;
    // Reprise d'une ancienne version : « avant » reste l'horaire publié d'aujourd'hui.
    const today = buildSessions(problem, baseEntries).sessions;
    return start.sessions.map((item) => { const { origin: _old, ...rest } = item; void _old; const own = today.find((other) => other.id === item.id)?.origin; return own ? { ...rest, origin: own } : rest; });
  });
  const stale = openedWith !== sourceFingerprint;
  function restart() { setSessions(start.sessions); setOpenedWith(sourceFingerprint); setStep(1); }

  const report = useMemo(() => checkChange(context, sessions), [context, sessions]);
  const conflicts = useMemo(() => conflictsOf(context, sessions, report), [context, sessions, report]);
  const waiting = sessionsToPlace(sessions), waitingHours = hoursToPlace(sessions), changed = changedSessions(sessions);
  const entries = useMemo(() => sessionEntries(problem, sessions), [problem, sessions]);
  const changes = useMemo(() => timetableChanges({ before: baseEntries, after: entries, beforePeriods: basePeriods, afterPeriods: problem.periods }), [baseEntries, entries, basePeriods, problem.periods]);
  const publishedEntries = useMemo(() => sessionEntries(problem, sessions.map((item) => ({ ...item, slot: item.origin }))), [problem, sessions]);
  const notes = useMemo(() => [...(waitingHours ? [] : freeHourNotes(problem, publishedEntries, entries, placement)), ...leaveNotes({ leaves: leave.leaves, teachers, entries, periods: problem.periods, from })], [problem, waitingHours, publishedEntries, placement, leave.leaves, teachers, entries, from]);
  const solution = useMemo(() => step === 3 && waiting.length ? placeAll(context, sessions) : sessions, [step, waiting.length, context, sessions]);
  const dateError = validDate ? departureError(from, leave.today, yearEnd) ?? postponeError?.(from) ?? null : "Écrivez la date de départ.";
  const pause = dateError ? null : pauseAtDeparture(leave.pauses, sections, from), resume = pause ? departureOutsidePause(leave.pauses, sections, from) : from;
  const ready = readyToPublish(sessions, report) && !dateError && !stale && changes.length > 0;
  const moving = sessions.find((item) => item.id === movingId);
  const put = (id: string, slot?: CourseSession["slot"]) => setSessions((current) => placeSession(current, id, slot));
  const courseOf = (session: CourseSession) => problem.assignments.find((item) => item.id === session.assignmentId)!;
  const titleOf = (item: { subjectId: string; classId: string }) => `${subjectName(problem, item.subjectId)} · ${className(problem, item.classId)}`;
  // Nom complet, même pour un enseignant qui n'est plus actif.
  const nameOfTeacher = (id?: string) => id ? teachers.find((item) => item.id === id)?.fullName ?? teacherName(problem, id) : "";
  const listed = (names: string[]) => names.join(", ");

  // L'onglet de l'étape en cours se voit toujours en entier (demande de Pacifique, 26/12/2026) : seulement quand on change d'étape.
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = tabs.current?.querySelector<HTMLElement>("[data-button-bar]"), active = bar?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (bar && active && bar.scrollWidth > bar.clientWidth + 1) bar.scrollLeft += scrollToShow(bar.getBoundingClientRect(), active.getBoundingClientRect(), 2 * parseFloat(getComputedStyle(document.documentElement).fontSize));
    // Chaque étape commence en haut : l'avis rouge ou orange se voit tout de suite.
    tabs.current?.closest("[data-drawer-panel]")?.querySelector("[data-drawer-body]")?.scrollTo({ top: 0 });
  }, [step]);

  async function publish(confirmed = false) {
    if (!ready || busy) return;
    if (planned && !confirmed) { setConfirmReplace(true); return; }
    setBusy(true); setError("");
    try {
      const result = await publishTimetableChange({ base, timetables, placements: placementsOf(sessions), effectiveFrom: from, sourceFingerprint, ...(source ? { restoreIds: source.ids } : {}), ...(planned ? { replaceChangeId: planned.changeId } : {}) });
      onPublished(result, from);
    } catch (cause) { setError(userFacingError(cause, "Le changement n’a pas pu être publié. Réessayez.")); setConfirmReplace(false); setBusy(false); }
  }

  const toolbar = <div ref={tabs}><div className="mb-2 text-sm font-semibold text-ink">Étape {step} sur 4&nbsp;: {STEPS[step - 1]}</div>
    <ButtonBar className="grid grid-cols-4 gap-2">{STEPS.map((name, index) => { const count = index === 1 ? conflicts.length : index === 2 ? waitingHours : 0;
      return <button key={name} type="button" aria-pressed={index + 1 === step} disabled={busy} className={`secondary-button justify-center px-2 ${index + 1 === step ? "horaire-choisi" : ""}`} onClick={() => setStep(index + 1)}>{index + 1}. {name}{count ? ` (${count})` : ""}</button>; })}</ButtonBar></div>;
  const button = "justify-center disabled:cursor-not-allowed disabled:opacity-50";
  const footer = <ButtonBar className="grid grid-cols-2 gap-2">
    {step === 1 ? <button type="button" className={`secondary-button ${button}`} onClick={() => changed.length ? setConfirmLeave(true) : onClose()}>Abandonner</button>
      : step === 3 ? <button type="button" className={`secondary-button ${button}`} disabled={!waiting.length} onClick={() => setSessions(placeAll(context, sessions))}>Tout placer</button>
        : <button type="button" className={`secondary-button ${button}`} disabled={busy} onClick={() => setStep(step - 1)}>Retour</button>}
    {step === 1 ? <button type="button" className={`primary-button ${button}`} disabled={Boolean(dateError)} onClick={() => setStep(2)}>Voir les conflits</button>
      : step === 2 ? <button type="button" className={`primary-button ${button}`} onClick={() => setStep(waiting.length ? 3 : 4)}>Continuer</button>
        : step === 3 ? <button type="button" className={`primary-button ${button}`} disabled={waiting.length > 0} onClick={() => setStep(4)}>Continuer</button>
          : <button type="button" className={`primary-button ${button}`} disabled={!ready || busy} onClick={() => void publish()}><ButtonLoading busy={busy} label="Publication du changement…" shortLabel="Publication…">Publier</ButtonLoading></button>}
  </ButtonBar>;

  const cells = useMemo((): TimetableGridCell[] => {
    const schoolClass = classes.find((item) => item.id === selected), periods = new Map(problem.periods.map((item) => [item.id, item]));
    const shown = sessions.filter((session) => { const assignment = problem.assignments.find((item) => item.id === session.assignmentId); return session.slot && assignment && (view === "teacher" ? assignment.teacherId === selected : schoolClass && assignmentAppliesToClass(assignment, schoolClass, scheduleClasses)); });
    const courses = shown.flatMap((session): TimetableGridCell[] => { const assignment = problem.assignments.find((item) => item.id === session.assignmentId)!; return session.slot!.periodIds.flatMap((periodId) => { const period = periods.get(periodId);
      return period ? [{ kind: "course" as const, dayOfWeek: session.slot!.day, startTime: period.startTime, endTime: period.endTime, title: subjectName(problem, assignment.subjectId), subtitle: view === "class" ? teacherName(problem, assignment.teacherId) : className(problem, assignment.classId), ...(sameSlot(session.origin, session.slot) ? {} : { tag: session.origin ? "Déplacé" : "Nouveau" }), onPick: () => setMovingId(session.id) }] : []; }); });
    if (view === "teacher" || !schoolClass) return courses;
    const hours = scheduleHourRows({ plan: timetableHourPlan(problem, entries), classes: problem.classes ?? [], periods: problem.periods, entries, view: "class", selected, visibleClassIds: new Set(classes.map((item) => item.id)) });
    return [...courses, ...hours.map((row) => ({ kind: row.kind, dayOfWeek: row.dayOfWeek, startTime: row.startTime, endTime: row.endTime, title: row.label, subtitle: "" }))];
  }, [classes, selected, problem, sessions, view, scheduleClasses, entries]);
  const teacherChoices = teachers.filter((item) => problem.assignments.some((assignment) => assignment.teacherId === item.id));
  const choices = view === "class" ? classes.map((item) => ({ id: item.id, name: className(problem, item.id) })) : teacherChoices.map((item) => ({ id: item.id, name: item.fullName }));
  const pickView = (next: "class" | "teacher") => { setView(next); setSelected(next === "class" ? classes[0]?.id ?? "" : teacherChoices[0]?.id ?? ""); };

  const dateCard = <Card><h3>À partir de quelle date&nbsp;?</h3><div className="grid min-w-0 gap-3 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-end"><FrenchDateField label="Date de départ" value={from} onChange={(value) => { if (value) { setFrom(value); setValidDate(true); } else setValidDate(false); }} onValidityChange={setValidDate} />
    {!dateError && <p className="text-sm text-slate-600">Le nouvel horaire commence le {longDay(from)}. L’horaire actuel reste vrai jusqu’au {longDay(dayBefore(from))}.</p>}</div>
    {dateError && <Notice tone="error" role="alert"><Sentences text={dateError} /></Notice>}
    {pause && <Notice tone="wait" action={<button type="button" className="secondary-button" onClick={() => setFrom(resume)}>Choisir le {shortDay(resume)}</button>}><p>Cette date tombe pendant «&nbsp;{pause.name}&nbsp;». Les cours reprennent le {longDay(resume)}.</p></Notice>}</Card>;

  const changeCards = <div className="grid min-w-0 content-start gap-3"><h3>Vos changements ({changed.length})</h3>{changed.length === 0 && <p className="note-titre">Aucun cours déplacé pour le moment.</p>}
    {changed.map((session) => { const assignment = courseOf(session); return <CourseCard key={session.id} title={titleOf(assignment)} detail={teacherName(problem, assignment.teacherId)}>
      <BeforeAfter from={from} before={session.origin ? slotText(session.origin, basePeriods) : "Pas de cours"} after={session.slot ? slotText(session.slot, problem.periods) : "À replacer"} />
      <button type="button" className="secondary-button justify-center" onClick={() => put(session.id, session.origin)}>Remettre comme avant</button></CourseCard>; })}</div>;

  const conflictStep = <>{conflicts.length ? <Notice tone="error" role="status"><p>{countLabel(conflicts.length, "conflit")} à régler avant de publier.</p></Notice>
    : <GoodNews>Aucun conflit trouvé. {waiting.length ? "Il reste des cours à replacer." : "Vous pouvez passer au résumé."}</GoodNews>}
    {conflicts.length > 0 ? <div className={cards}>{conflicts.map(({ session, reasons }) => { const assignment = courseOf(session); return <CourseCard key={session.id} title={titleOf(assignment)} detail={`${teacherName(problem, assignment.teacherId)} · ${session.slot ? slotText(session.slot, problem.periods) : ""}`}>
      {reasons.map((reason) => <div key={reason.text} className="grid gap-1"><span className="block w-fit max-w-full break-words rounded bg-red-100 px-1.5 py-0.5 text-left text-xs font-semibold text-red-800">{reason.label}</span><p className="text-sm text-slate-600">{reason.text}</p></div>)}
      <ButtonBar className="mt-auto grid grid-cols-3 gap-2"><button type="button" className="secondary-button justify-center" onClick={() => setMovingId(session.id)}>Autre place</button><button type="button" className="secondary-button justify-center" onClick={() => put(session.id)}>À replacer</button><button type="button" className={`secondary-button whitespace-nowrap px-1 ${button}`} disabled={!session.origin || sameSlot(session.origin, session.slot)} onClick={() => put(session.id, session.origin)}>Comme avant</button></ButtonBar></CourseCard>; })}</div>
      : <Card><h3>Ce qui a été contrôlé</h3><ul className="grid gap-2 text-sm sm:grid-cols-2 xl:grid-cols-3">{CHECKED(from).map((text) => <li key={text} className="flex min-w-0 items-start gap-2"><Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-green-700" /><span className="min-w-0">{text}</span></li>)}</ul></Card>}
    {notes.length > 0 && <><div><h3>À savoir ({notes.length})</h3><p className="note-titre">Ces points n’empêchent pas de publier.</p></div>{notes.map((note) => <Notice key={note.id} tone="info"><p>{note.text}</p></Notice>)}</>}</>;

  const placeStep = waiting.length === 0 ? <GoodNews>Tous les cours ont une place.</GoodNews> : <><Notice tone="wait" role="status"><p>{waitingHours > 1 ? `${waitingHours} heures de cours n’ont pas encore de place.` : "1 heure de cours n’a pas encore de place."} L’horaire se publie seulement quand tout est placé.</p></Notice>
    <div className={cards}>{waiting.map((session) => { const assignment = courseOf(session), proposals = proposalsFor(context, sessions, session, solution), exchange = proposals.length ? undefined : exchangeFor(context, sessions, session);
      return <CourseCard key={session.id} title={titleOf(assignment)} detail={`${teacherName(problem, assignment.teacherId)} · ${countLabel(session.size, "heure")}`}>
        <div className="text-xs text-slate-500">{session.origin ? <>Place d’avant&nbsp;: {slotText(session.origin, basePeriods)}</> : "Nouvelle heure de l’attribution"}</div>
        <div className="grid min-w-0 gap-2">{proposals.length > 0 ? <><div className="text-sm font-semibold">Propositions</div><div className="grid gap-2">{proposals.map((slot) => { const warning = placeFreeHourText(problem, sessions, session, slot, placement); return <button key={`${slot.day}|${slot.periodIds[0]}`} type="button" className="secondary-button justify-start text-left" onClick={() => put(session.id, slot)}><span className="grid min-w-0"><span>{slotText(slot, problem.periods)}</span>{warning && <span className="text-xs font-normal text-amber-800 dark:text-amber-200">{warning}</span>}</span></button>; })}</div></>
          : exchange ? <><p className="text-sm text-slate-600">Aucune place libre pour la classe et l’enseignant ensemble. Un échange est possible&nbsp;:</p><button type="button" className="secondary-button justify-start text-left" onClick={() => setSessions(applyExchange(sessions, session, exchange))}><span className="grid min-w-0"><span>{slotText(exchange.slot, problem.periods)}</span><span className="text-xs font-normal">{titleOf(courseOf(exchange.moved))} ({teacherName(problem, courseOf(exchange.moved).teacherId)}) passe au {slotText(exchange.to, problem.periods).toLocaleLowerCase("fr")}.</span></span></button></>
            : <p className="text-sm text-slate-600">Aucune place libre et aucun échange simple. Déplacez d’abord un autre cours, ou changez les disponibilités de l’enseignant.</p>}
        <button type="button" className="secondary-button justify-center" onClick={() => setMovingId(session.id)}>Voir toutes les places</button></div></CourseCard>; })}</div></>;

  const touchedTeachers = teachersTouched(changes).map((id) => nameOfTeacher(id)).sort((left, right) => left.localeCompare(right, "fr")), touchedClasses = classesTouched(changes).map((id) => className(problem, id)).sort((left, right) => left.localeCompare(right, "fr", { numeric: true }));
  const restoredText = source ? ` Il reprend la version ${source.version}.` : "";
  const summaryStep = <>{changes.length === 0 ? <Notice tone="info" role="status"><p>Rien ne change encore. Déplacez au moins un cours pour publier.</p></Notice> : ready ? <GoodNews>Aucun conflit. Tous les cours ont une place.</GoodNews>
    : <Notice tone="error" role="status"><Sentences text={dateError || (stale ? "Les attributions ont changé." : [conflicts.length ? `${countLabel(conflicts.length, "conflit")} à régler.` : "", waitingHours ? `${countLabel(waitingHours, "heure")} à replacer.` : ""].filter(Boolean).join(" ") || "L’horaire ne peut pas encore être publié.")} /></Notice>}
    <div className="grid min-w-0 gap-3 lg:grid-cols-2"><Card><h3>Quand&nbsp;?</h3><p className="note-titre">Le nouvel horaire commence le {longDay(from)}.{restoredText} L’horaire actuel (version {base[0].version}) reste vrai jusqu’au {longDay(dayBefore(from))}.</p>
      {planned && <p className="text-sm text-slate-600">Il remplace le changement déjà prévu le {shortDay(planned.effectiveFrom)}.</p>}</Card>
      <Card><h3>Qui reçoit un message&nbsp;?</h3>{changes.length === 0 ? <p className="note-titre">Personne pour le moment.</p> : <><ul className="grid gap-1 text-sm"><li>{countLabel(touchedTeachers.length, "enseignant")}&nbsp;: {listed(touchedTeachers)}</li>{touchedClasses.length > 0 && <><li>{countLabel(touchedClasses.length, "classe")}&nbsp;: {listed(touchedClasses)}</li><li>Les parents de {touchedClasses.length > 1 ? "ces classes" : "cette classe"}</li></>}</ul><p className="text-sm text-slate-600">Les autres enseignants, classes et parents ne reçoivent rien.</p></>}</Card></div>
    {changes.length > 0 && <><div><h3>Cours qui changent ({changes.length})</h3><p className="note-titre">Tous les autres cours gardent leur place.</p></div>
      <div className={cards}>{changes.map((change, index) => <CourseCard key={index} title={titleOf(change)} detail={change.teacherBefore && change.teacherAfter && change.teacherBefore !== change.teacherAfter ? `${nameOfTeacher(change.teacherBefore)}, puis ${nameOfTeacher(change.teacherAfter)}` : nameOfTeacher(change.teacherAfter ?? change.teacherBefore)}><BeforeAfter from={from} before={change.before ? momentText(change.before) : "Pas de cours"} after={change.after ? momentText(change.after) : waiting.some((item) => { const own = courseOf(item); return own.classId === change.classId && own.subjectId === change.subjectId; }) ? "À replacer" : "Cours retiré"} /></CourseCard>)}</div></>}
    {changes.length > 0 && !changesForStudents(changes).length && <Notice tone="info"><p>Les heures ne changent pas pour les élèves&nbsp;: les parents ne reçoivent rien.</p></Notice>}
    {notes.map((note) => <Notice key={note.id} tone="info"><p>À savoir&nbsp;: {note.text}</p></Notice>)}
    {error && <Notice tone="error" role="alert"><Sentences text={error} /></Notice>}</>;

  return <><AdminDrawer title={source ? `Reprendre l’horaire de la version ${source.version}` : "Modifier l’horaire publié"} shortTitle={source ? `Reprendre la version ${source.version}` : undefined} closeLabel="Fermer la modification de l’horaire" width="full" onClose={onClose} dirty={changed.length > 0} locked={busy} toolbar={toolbar} footer={footer}>
    {stale && <Notice tone="wait" role="status" action={<button type="button" className="secondary-button" onClick={restart}>Recommencer</button>}><p>Une attribution, une disponibilité ou une période a changé pendant votre travail. Recommencez avec les données du jour.</p></Notice>}
    {step === 1 && <><p className="note-titre">Déplacez les cours, puis regardez les conflits. Rien ne change pour l’école avant la publication.</p>{dateCard}
      {planned && <Notice tone="wait"><p>Un changement est déjà prévu le {shortDay(planned.effectiveFrom)}. Si vous publiez, le nouveau le remplace et les personnes déjà prévenues reçoivent un message.</p></Notice>}
      {start.notices.map((notice) => <Notice key={notice.key} tone="wait"><p>{notice.text}</p></Notice>)}
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start"><div className="grid min-w-0 gap-3"><div><h3>{view === "class" ? "Horaire de la classe" : "Horaire de l’enseignant"}</h3><p className="note-titre">Touchez un cours pour le déplacer.</p></div>
        <ButtonBar className="grid grid-cols-2 gap-2"><select className="input min-w-0" aria-label="Mode d’affichage" value={view} onChange={(event) => pickView(event.target.value as "class" | "teacher")}><option value="class">Par classe</option><option value="teacher">Par enseignant</option></select>
          <select className="input min-w-0" aria-label={view === "class" ? "Classe" : "Enseignant"} value={selected} onChange={(event) => setSelected(event.target.value)}>{choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></ButtonBar>
        <TimetableLegend free={view === "class"} />
        {cells.length ? <TimetableWeekGrid cells={cells} days={(problem.days ?? []).filter((day) => cells.some((cell) => cell.dayOfWeek === day))} label={`Horaire de ${choices.find((item) => item.id === selected)?.name ?? studyDayLabel("monday")}`} /> : <p className="text-sm text-slate-600">Aucun cours dans cet horaire.</p>}</div>{changeCards}</div></>}
    {step === 2 && conflictStep}{step === 3 && placeStep}{step === 4 && summaryStep}
  </AdminDrawer>
    {moving && <MoveCourseDrawer placement={placement} key={moving.id} context={context} sessions={sessions} session={moving} onClose={() => setMovingId("")} onPlace={(slot) => { put(moving.id, slot); setMovingId(""); }} />}
    {confirmLeave && <AdminDrawer title="Abandonner les changements&nbsp;?" closeLabel="Fermer" onClose={() => setConfirmLeave(false)} footer={<ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" onClick={() => setConfirmLeave(false)}>Continuer</button><button type="button" className="primary-button justify-center" onClick={onClose}>Abandonner</button></ButtonBar>}><p className="note-titre">L’horaire publié reste comme il est. Les cours déplacés dans cette fenêtre reviennent à leur place.</p></AdminDrawer>}
    {confirmReplace && planned && <AdminDrawer title="Remplacer le changement prévu&nbsp;?" closeLabel="Fermer" onClose={() => setConfirmReplace(false)} locked={busy} footer={<ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setConfirmReplace(false)}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void publish(true)}><ButtonLoading busy={busy} label="Publication du changement…" shortLabel="Publication…">Remplacer</ButtonLoading></button></ButtonBar>}><p className="note-titre">Le changement prévu le {shortDay(planned.effectiveFrom)} ne commencera pas. Le nouveau commence le {longDay(from)}. Les personnes déjà prévenues reçoivent un message.</p></AdminDrawer>}
  </>;
}
