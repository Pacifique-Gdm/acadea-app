import { useMemo, useState, type CSSProperties } from "react";
import { AdminDrawer, ButtonLoading, FrenchDateField } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { Notice } from "../../components/ui/Notice";
import { countLabel } from "../../utils/plural";
import { userFacingError } from "../../utils/userFacingError";
import { dayBefore, departureError, departureOutsidePause, longDay, pauseAtDeparture, proposedDeparture, shortDay } from "../../../api/_lib/timetableChangeDates.js";
import type { SchoolLeaveView } from "../../services/provisioning";
import { buildSessions, checkChange, classesTouched, className, conflictsOf, hoursToPlace, momentText, placementsOf, readyToPublish, sessionEntries, subjectName, teachersTouched, teacherName, timetableChanges, type ChangeContext } from "./publishedChange";
import { Sentences } from "./Sentences";
import { publishTimetableChange, TimetableChangeError, type ChangeResult } from "./timetableChangeClient";
import type { SchedulePeriod, StudyTeacher, Timetable, TimetableEntry } from "./studyTypes";

/** Les deux boutons gardent la même largeur dès 320 px. */
const EVEN_ROOM = { "--bar-room": "-0.375rem" } as CSSProperties;
const FIRST_CHANGES = 6;
const card = "grid min-w-0 content-start gap-3 rounded border border-slate-200 bg-white p-3";
const listed = (names: string[]) => names.sort((left, right) => left.localeCompare(right, "fr", { numeric: true })).join(" ; ");

/**
 * Publier un horaire préparé, ou revenir à un ancien, à une date (maquette acceptée le 31/12/2026).
 * L'horaire en cours reste valable jusqu'à la veille. Rien n'est écrit avant « Oui » ; le serveur refait les mêmes contrôles.
 */
export function PublishAtDateDrawer({ kind, base, source, sourceEntries, baseEntries, basePeriods, contextFor, timetables, sourceFingerprint, teachers, sections, leave, postponeError, yearEnd, onAdjust, onStale, onClose, onPublished }: {
  kind: "publier" | "revenir";
  /** Horaire suivi aujourd'hui (deux documents pour CTEB + Secondaire). */
  base: readonly Timetable[];
  source: { version: number; ids: string[] };
  sourceEntries: readonly TimetableEntry[];
  baseEntries: readonly TimetableEntry[];
  basePeriods: SchedulePeriod[];
  contextFor: (from: string) => ChangeContext;
  timetables: readonly Timetable[];
  sourceFingerprint: string;
  teachers: readonly StudyTeacher[];
  sections: readonly string[];
  leave: SchoolLeaveView;
  postponeError?: (from: string) => string | null;
  yearEnd?: string;
  /** Des conflits ou des cours sans place : ouvrir la fenêtre qui les règle. */
  onAdjust: () => void;
  /** Le serveur a refusé : des données ont changé depuis « Valider ». L'écran repasse en « À revérifier ». */
  onStale?: () => void;
  onClose: () => void;
  onPublished: (result: ChangeResult, from: string) => void;
}) {
  const [from, setFrom] = useState(() => proposedDeparture(leave.today, leave.pauses, sections));
  const [validDate, setValidDate] = useState(true);
  const [all, setAll] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const planned = base[0].nextChange;
  const context = useMemo(() => contextFor(from), [contextFor, from]);
  const { problem } = context;
  const start = useMemo(() => buildSessions(problem, sourceEntries), [problem, sourceEntries]);
  const report = useMemo(() => checkChange(context, start.sessions), [context, start]);
  const conflicts = useMemo(() => conflictsOf(context, start.sessions, report), [context, start, report]);
  const waitingHours = hoursToPlace(start.sessions);
  const entries = useMemo(() => sessionEntries(problem, start.sessions), [problem, start]);
  const changes = useMemo(() => timetableChanges({ before: baseEntries, after: entries, beforePeriods: basePeriods, afterPeriods: problem.periods }), [baseEntries, entries, basePeriods, problem.periods]);
  const dateError = validDate ? departureError(from, leave.today, yearEnd) || postponeError?.(from) || "" : "Écrivez la date de départ.";
  const pause = dateError ? null : pauseAtDeparture(leave.pauses, sections, from), resume = pause ? departureOutsidePause(leave.pauses, sections, from) : from;
  const checked = readyToPublish(start.sessions, report), ready = checked && !dateError && changes.length > 0;
  const nameOf = (id: string) => teachers.find((item) => item.id === id)?.fullName ?? teacherName(problem, id);
  const back = kind === "revenir", until = dateError ? "jusqu’à la veille" : `jusqu’au ${longDay(dayBefore(from))}`;

  async function publish() {
    if (!ready || busy) return;
    setBusy(true); setError("");
    try {
      onPublished(await publishTimetableChange({ base, timetables, placements: placementsOf(start.sessions), effectiveFrom: from, sourceFingerprint, restoreIds: source.ids, ...(planned ? { replaceChangeId: planned.changeId } : {}) }), from);
    } catch (cause) { if (cause instanceof TimetableChangeError && cause.code === "stale-timetable") onStale?.(); setError(userFacingError(cause, "L’horaire n’a pas pu être publié. Réessayez.")); setBusy(false); }
  }

  const problems = [conflicts.length ? `${countLabel(conflicts.length, "conflit")} à régler.` : "", waitingHours ? `${countLabel(waitingHours, "heure")} de cours sans place.` : ""].filter(Boolean).join(" ") || "Cet horaire ne peut pas encore être publié.";
  const classIds = classesTouched(changes), teacherIds = teachersTouched(changes), shown = all ? changes : changes.slice(0, FIRST_CHANGES);
  const button = "justify-center disabled:cursor-not-allowed disabled:opacity-50";

  return <AdminDrawer title={back ? "Revenir à l’ancien horaire\u00a0?" : "Publier cet horaire\u00a0?"} closeLabel="Fermer" onClose={onClose} locked={busy}
    footer={<ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className={`secondary-button ${button}`} style={EVEN_ROOM} disabled={busy} onClick={onClose}>Non</button><button type="button" className={`primary-button ${button}`} style={EVEN_ROOM} disabled={!ready || busy} onClick={() => void publish()}><ButtonLoading busy={busy} label="Publication de l’horaire…" shortLabel="Publication…">{back ? "Oui, revenir" : "Oui, publier"}</ButtonLoading></button></ButtonBar>}>
    {error && <Notice tone="error" role="alert"><Sentences text={error} /></Notice>}
    <div className={card}><h3>À partir de quelle date&nbsp;?</h3>
      <FrenchDateField label="Date de départ" value={from} onChange={(value) => { if (value) { setFrom(value); setValidDate(true); } else setValidDate(false); }} onValidityChange={setValidDate} />
      {!dateError && <p className="text-sm text-slate-600">{back ? "L’ancien horaire recommence" : "Le nouvel horaire commence"} le {longDay(from)}. Demain au plus tôt.</p>}
      {dateError && <Notice tone="error" role="alert"><Sentences text={dateError} /></Notice>}
      {pause && <Notice tone="wait" action={<button type="button" className="secondary-button" onClick={() => setFrom(resume)}>Choisir le {shortDay(resume)}</button>}><p>Cette date tombe pendant «&nbsp;{pause.name}&nbsp;». Les cours reprennent le {longDay(resume)}.</p></Notice>}</div>
    {!checked && <Notice tone="error" role="status" action={<button type="button" className="secondary-button" onClick={onAdjust}>Régler</button>}><Sentences text={problems} /></Notice>}
    {checked && !changes.length && <Notice tone="info" role="status"><p>Cet horaire est le même que l’horaire en cours. Il n’y a rien à changer.</p></Notice>}
    {planned && <Notice tone="wait"><p>Un nouvel horaire est déjà prévu le {shortDay(planned.effectiveFrom)}. Si vous dites oui, celui-ci prend sa place et les personnes déjà prévenues reçoivent un message.</p></Notice>}
    {start.notices.map((notice) => <Notice key={notice.key} tone="wait"><p>{notice.text}</p></Notice>)}
    {changes.length > 0 && <div className={card} data-what-changes><h3>Ce qui change</h3>
      <ul className="grid list-disc gap-1 pl-5 text-sm">{classIds.length > 0 && <li><strong>{countLabel(classIds.length, "classe")}</strong>&nbsp;: {listed(classIds.map((id) => className(problem, id)))}</li>}
        {teacherIds.length > 0 && <li><strong>{countLabel(teacherIds.length, "enseignant")}</strong>&nbsp;: {listed(teacherIds.map(nameOf))}</li>}<li><strong>{countLabel(changes.length, "heure de cours", "heures de cours")}</strong></li></ul>
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">{shown.map((change, index) => <div key={index} className="grid min-w-0 content-start gap-1 border-t border-slate-200 pt-2 text-sm"><h4>{subjectName(problem, change.subjectId)}</h4><span className="text-slate-600">{className(problem, change.classId)}</span>
        <dl className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1"><dt className="text-slate-500">Avant</dt><dd>{change.before ? momentText(change.before) : "Pas de cours"}</dd><dt className="text-slate-500">Après</dt><dd className="font-semibold">{change.after ? momentText(change.after) : "Pas de cours"}</dd></dl></div>)}</div>
      {changes.length > FIRST_CHANGES && <button type="button" className="secondary-button justify-center" onClick={() => setAll(!all)}>{all ? "Montrer moins" : `Voir les ${changes.length} heures`}</button>}</div>}
    <Notice tone="info">{back ? <><h3>Ce qui se passe</h3><p>L’horaire en cours reste valable {until}.</p><p>Un message part aux personnes concernées.</p></>
      : <><h3>L’ancien horaire est gardé</h3><p>Il reste valable {until}. Vous pourrez y revenir.</p><p>Un message part aux personnes concernées.</p></>}</Notice>
  </AdminDrawer>;
}
