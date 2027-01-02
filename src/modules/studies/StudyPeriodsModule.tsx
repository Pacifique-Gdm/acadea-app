import { countLabel, plural } from "../../utils/plural";
import { useMemo, useState } from "react";
import type { AppUser, School, SchoolYear } from "../../types";
import { hasSectionSchoolDays, resolveAllAttendanceSchoolDays, resolveAttendanceSchoolDays } from "../../utils/attendance";
import { saveSchedulePeriod, saveStudyClassDayVacations, setSchedulePeriodActive } from "./studyService";
import { operationalClassLabel, periodTargetPairs, studyClassSchoolDays, studyDayVacation, studyVacationLabels } from "./studyScope";
import { DAY_LABELS } from "./studySchedule";
import type { SchedulePeriod, StudyClass, StudyDay, StudyDayVacation, StudyVacation } from "./studyTypes";
import type { useStudyData } from "./useStudyData";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { allClassesChoiceLabel } from "../../utils/allClassesChoice";
import { Notice } from "../../components/ui/Notice";
import { hourRangeText, hourText } from "../../utils/schoolTime.js";
import { plannedPeriod } from "./periodHours";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { HOUR_PAIR, HourMinuteSelect } from "../../components/ui/HourMinuteSelect";
import { avecCoupures } from "../../utils/coupureMots";
import { LateLimitAlerts, useLateLimits } from "../../components/discipline/LateLimitAlerts";

/** Cadre « Cette heure est utilisée… » : seul texte d'Acadéa dont les mots peuvent être coupés (Pacifique, 01/01/2027). */
const cut = (text: string) => avecCoupures(text, "heure uti-li-sée ho-raire pu-blié va-li-dé com-mune toute école cou-vre chan-ger pou-vez pro-chain pren-dra nou-velle gar-de an-cienne jus-qu pro-chaine pu-bli-ca-tion en-core de-vra gé-né-ré nou-veau");
const FIELD = "grid min-w-0 content-start gap-1 text-sm font-semibold";
const NO_CLASS = "Choisissez d’abord au moins une classe.";

const periodTypeLabel = (type: SchedulePeriod["type"]) => type === "course" ? "Cours" : type === "break" ? "Pause" : "Récréation";

export function StudyPeriodsModule({ user, school, year, data }: { user: AppUser; school: School; year: SchoolYear; data: ReturnType<typeof useStudyData> }) {
  // H3 (25/12/2026) : contradiction entre ses heures de cours et la limite de retard du Directeur de discipline.
  const limits = useLateLimits(school.id, year.id, `${data.attendanceSettings?.updatedAt ?? ""}|${data.periods.length}|${data.periods.map((item) => item.updatedAt ?? "").sort().at(-1) ?? ""}`);
  const [editing, setEditing] = useState<SchedulePeriod>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [deactivating, setDeactivating] = useState<SchedulePeriod>();
  const [deactivationConfirmation, setDeactivationConfirmation] = useState("");
  const [deactivationError, setDeactivationError] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState("");
  const [label, setLabel] = useState(""), [start, setStart] = useState(""), [end, setEnd] = useState(""), [order, setOrder] = useState("1");
  const [type, setType] = useState<SchedulePeriod["type"]>("course");
  const [vacation, setVacation] = useState<StudyVacation>("morning");
  const [dayScope, setDayScope] = useState<"weekdays" | "saturday">("weekdays");
  const [error, setError] = useState("");
  const [vacationError, setVacationError] = useState("");
  // Bouton « Ajouter une période » touché sans classe cochée : rien ne s'ouvre, la phrase le dit.
  const [addError, setAddError] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dayDraft, setDayDraft] = useState<Record<string, Partial<Record<StudyDay, StudyDayVacation>>>>({});
  const [vacationConfirmation, setVacationConfirmation] = useState("");
  const schoolDays = resolveAttendanceSchoolDays(data.attendanceSettings);
  // Lot R3 : une section peut avoir ses propres jours de cours. Sans cela, ces
  // valeurs sont exactement les jours de l'école (comportement inchangé).
  const allSchoolDays = resolveAllAttendanceSchoolDays(data.attendanceSettings);
  const classDays = (item: StudyClass) => studyClassSchoolDays(item, data.attendanceSettings);
  const sectionTargetPairs = (classes: StudyClass[], groupVacation: StudyVacation) => periodTargetPairs(classes, allSchoolDays, groupVacation)
    .filter((pair) => { const [classId, day] = pair.split("|"); const item = classes.find((row) => row.id === classId); return Boolean(item && classDays(item).includes(day as StudyDay)); });
  const sixDays = allSchoolDays.includes("saturday");
  const periodClasses = useMemo(() => data.classes, [data.classes]);
  const selectedClasses = periodClasses.filter((item) => selectedIds.includes(item.id));
  const selectedPairs = sectionTargetPairs(selectedClasses, vacation);
  const establishedScheduleIds = new Set(data.timetables.filter((item) => item.status === "VALID" || item.status === "PUBLISHED").map((item) => item.id));
  const establishedEntries = data.timetableEntries.filter((item) => establishedScheduleIds.has(item.scheduleId));
  const classHasEstablishedEntries = (id: string) => establishedEntries.some((item) => item.classId === id);
  const periodHasEstablishedEntries = (id: string) => establishedEntries.some((item) => item.periodId === id);
  // F3 (26/12/2026) : une période déjà utilisée peut changer d'heure, et d'heure seulement. L'horaire publié garde la sienne.
  const editingUsed = Boolean(editing && periodHasEstablishedEntries(editing.id));
  const usedWithStatus = (id: string, status: "VALID" | "PUBLISHED") => establishedEntries.some((item) => item.periodId === id && data.timetables.some((timetable) => timetable.id === item.scheduleId && timetable.status === status && (status === "VALID" || timetable.activePublished)));
  // 11/12/2026 : un compte limité à ses sections ne voit que les périodes de ses classes (ou les anciennes périodes
  // communes sans classes ciblées) et, dans une période, seulement ses classes. Toute l'école : rien ne change.
  const limitedScope = (data.sectionScope?.length ?? 0) > 0;
  // Toute l'école ou plusieurs sections : « Toutes les classes » (ses classes seulement) ; une section : rien.
  const allClassesLabel = allClassesChoiceLabel(data.sectionScope);
  const visibleClassIds = new Set(periodClasses.map((item) => item.id));
  const visiblePairs = (pairs: string[]) => limitedScope ? pairs.filter((pair) => visibleClassIds.has(pair.split("|")[0])) : pairs;
  const sorted = data.periods.filter((item) => !limitedScope || !item.targetPairs?.length || visiblePairs(item.targetPairs).length > 0).sort((a, b) => (a.vacation ?? "morning").localeCompare(b.vacation ?? "morning") || (a.dayScope ?? "weekdays").localeCompare(b.dayScope ?? "weekdays") || a.order - b.order || a.startTime.localeCompare(b.startTime));

  function selectClasses(next: string[]) {
    setSelectedIds(next);
    if (next.length) { setAddError(""); setVacationError((current) => current === NO_CLASS ? "" : current); }
  }

  function add() {
    if (busy) return;
    if (!selectedClasses.length) return setAddError(NO_CLASS);
    edit();
  }

  function edit(item?: SchedulePeriod) {
    setAddError("");
    setEditing(item); setLabel(item?.label ?? ""); const planned = item && plannedPeriod(item); setStart(planned?.startTime ?? ""); setEnd(planned?.endTime ?? "");
    setOrder(String(item?.order ?? sorted.filter((current) => (current.vacation ?? "morning") === vacation && (current.dayScope ?? "weekdays") === dayScope).length + 1));
    setType(item?.type ?? "course"); setVacation(item?.vacation ?? "morning"); setDayScope(item?.dayScope ?? "weekdays"); setError(""); setConfirmation(""); setSuccess(""); setDeactivating(undefined); setEditorOpen(true);
  }

  async function save() {
    if (busy) return;
    if (editing && editingUsed) {
      const planned = plannedPeriod(editing);
      if (start === planned.startTime && end === planned.endTime) return setError("Choisissez une nouvelle heure.");
    } else if (editing && !confirmationMatches(confirmation, "MODIFIER CETTE PÉRIODE")) return setError("Saisissez exactement « MODIFIER CETTE PÉRIODE ».");
    const now = new Date().toISOString();
    if (!editing && !selectedPairs.length) return setError("Choisissez des classes et une vacation avec au moins un jour de cours.");
    if (dayScope === "saturday" && !sixDays) return setError("Le samedi n’est pas disponible pour une école configurée sur 5 jours.");
    const id = editing?.id ?? `${school.id}__${year.id}__${vacation}__${dayScope}__${crypto.randomUUID()}`;
    setBusy(true); setError("");
    try {
      await saveSchedulePeriod({ user, item: { id, schoolId: school.id, schoolYearId: year.id, label: label.trim(), startTime: start, endTime: end, order: Number(order), type, vacation, dayScope: editing?.dayScope ?? "weekdays", ...(editing?.targetPairs ? { targetPairs: editing.targetPairs } : editing ? {} : { targetPairs: selectedPairs }), active: editing?.active ?? true, createdBy: editing?.createdBy ?? user.id, createdAt: editing?.createdAt ?? now, updatedAt: now }, existing: data.periods });
      setEditorOpen(false); setEditing(undefined); setConfirmation(""); setSuccess(editing && editingUsed ? "Heure enregistrée. Le prochain horaire prendra la nouvelle heure." : "Période enregistrée.");
    } catch (cause) { setError(userFacingError(cause, "Enregistrement impossible.")); }
    finally { setBusy(false); }
  }

  async function deactivate(item: SchedulePeriod) {
    if (busy) return;
    if (!confirmationMatches(deactivationConfirmation, "DÉSACTIVER CETTE PÉRIODE")) return setDeactivationError("Saisissez exactement « DÉSACTIVER CETTE PÉRIODE ».");
    if (periodHasEstablishedEntries(item.id)) return setDeactivationError("Cette période figure dans un horaire validé ou publié. Désactivation bloquée.");
    setBusy(true); setDeactivationError(""); setSuccess("");
    try {
      await setSchedulePeriodActive(user, item, false);
      setDeactivating(undefined); setDeactivationConfirmation(""); setSuccess("Période désactivée.");
    } catch (cause) { setDeactivationError(userFacingError(cause, "Désactivation impossible.")); }
    finally { setBusy(false); }
  }

  async function saveClassVacations() {
    if (busy) return;
    if (!selectedClasses.length) return setVacationError(NO_CLASS);
    const replacing = selectedClasses.some((item) => item.vacation || item.saturdayVacation || item.dayVacations && Object.keys(item.dayVacations).length > 0);
    if (replacing && vacationConfirmation !== "REMPLACER LES VACATIONS") return setVacationError("Saisissez exactement « REMPLACER LES VACATIONS » avant de remplacer une configuration particulière.");
    if (selectedClasses.some((item) => classHasEstablishedEntries(item.id))) return setVacationError("Un horaire validé ou publié utilise une classe sélectionnée. Ses vacations ne peuvent pas être modifiées ici.");
    setBusy(true); setVacationError(""); setSuccess("");
    try {
      const values = Object.fromEntries(selectedClasses.map((item) => [item.id, Object.fromEntries(classDays(item).map((day) => [day, dayDraft[item.id]?.[day] ?? studyDayVacation(item, day)]))])) as Record<string, Partial<Record<StudyDay, StudyDayVacation>>>;
      await saveStudyClassDayVacations({ user, classes: selectedClasses, sourceClasses: data.sourceClasses, students: data.students, days: schoolDays, classDays: Object.fromEntries(selectedClasses.map((item) => [item.id, classDays(item)])), values });
      setVacationConfirmation(""); setDayDraft({}); setSuccess("Vacations journalières enregistrées pour les classes sélectionnées.");
    } catch (cause) { setVacationError(userFacingError(cause, "Enregistrement impossible.")); }
    finally { setBusy(false); }
  }

  const commonHour = Boolean(editing && limitedScope && !editing.targetPairs);
  const hourEditor = editorOpen && editingUsed && editing && <form data-testid="period-hour-editor" className="grid min-w-0 gap-3 rounded border bg-white p-2 sm:p-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <Notice tone="wait">
      <p>{cut(usedWithStatus(editing.id, "PUBLISHED") ? "Cette heure est utilisée dans l’horaire publié." : "Cette heure est utilisée dans un horaire déjà validé ou publié.")}</p>
      {commonHour ? <p>{cut("Elle est commune à toute l’école : seul un compte qui couvre toute l’école peut la changer.")}</p> : <>
        {usedWithStatus(editing.id, "PUBLISHED") && <p>{cut("Vous pouvez la changer : le prochain horaire prendra la nouvelle heure. L’horaire publié garde l’ancienne jusqu’à la prochaine publication.")}</p>}
        {usedWithStatus(editing.id, "VALID") && <p>{cut("Un horaire validé mais pas encore publié devra être généré et validé de nouveau.")}</p>}
      </>}
    </Notice>
    <div className="grid grid-cols-2 gap-2">
      <label className="grid min-w-0 gap-1 text-sm font-semibold"><span className="whitespace-nowrap">Début actuel</span><output className="input min-w-0">{hourText(editing.startTime)}</output></label>
      <label className="grid min-w-0 gap-1 text-sm font-semibold"><span className="whitespace-nowrap">Fin actuelle</span><output className="input min-w-0">{hourText(editing.endTime)}</output></label>
    </div>
    <div className={`${HOUR_PAIR} pb-3`}>
      <HourMinuteSelect optional legend="Nouveau début" disabled={commonHour} value={start} onChange={(value) => { setError(""); setStart(value); }} />
      <HourMinuteSelect optional legend="Nouvelle fin" disabled={commonHour} value={end} onChange={(value) => { setError(""); setEnd(value); }} />
    </div>
    <ErrorNotice error={error} />
    <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => { setEditorOpen(false); setEditing(undefined); }}>Annuler</button><button type="submit" className="primary-button justify-center" disabled={busy || commonHour}><ButtonLoading busy={busy} label="Enregistrement de l’heure…" shortLabel="Enregistrement…">{"Changer l’heure"}</ButtonLoading></button></ButtonBar>
  </form>;

  const editor = editorOpen && <div data-testid="period-editor" className="grid min-w-0 gap-3 rounded border bg-white p-4">
    <div className="grid gap-3 sm:grid-cols-2"><label className={FIELD}>Vacation<select className="input font-normal" aria-label="Vacation" disabled={Boolean(editing)} value={vacation} onChange={(event) => setVacation(event.target.value as StudyVacation)}><option value="morning">Avant-midi</option><option value="afternoon">Après-midi</option></select></label>{editing && !editing.targetPairs ? <label className={FIELD}>Jours<select className="input font-normal" aria-label="Jours concernés" disabled value={dayScope} onChange={(event) => setDayScope(event.target.value as typeof dayScope)}><option value="weekdays">Lundi à vendredi</option>{sixDays && <option value="saturday">Samedi (configuration spéciale)</option>}</select></label> : <div className={FIELD}><span>Jours</span><p className="text-sm font-normal text-slate-600">{editing ? "Portée existante conservée" : `${countLabel(selectedPairs.length, "couple")} classe/jour ${plural(selectedPairs.length, "concerné")}.`}</p></div>}</div>
    {!editing && <p className="text-sm text-slate-600">Une seule période sera créée pour tout le groupe {studyVacationLabels[vacation]} sélectionné.</p>}
    <label className={FIELD}>Nom de la période<input className="input font-normal" placeholder="Ex. : Première heure" value={label} onChange={(event) => setLabel(event.target.value)} /></label>
    <div className={HOUR_PAIR}><HourMinuteSelect optional legend="Heure de début" value={start} onChange={setStart} /><HourMinuteSelect optional legend="Heure de fin" value={end} onChange={setEnd} /></div>
    <label className={FIELD}>Ordre dans la vacation<input className="input font-normal" type="number" min="1" value={order} onChange={(event) => setOrder(event.target.value)} /></label>
    <label className={FIELD}>Type<select className="input font-normal" value={type} onChange={(event) => setType(event.target.value as SchedulePeriod["type"])}><option value="course">Cours</option><option value="break">Pause</option><option value="recess">Récréation</option></select></label>
    {editing && <label className="grid gap-1 text-sm font-semibold">Saisissez exactement «&nbsp;MODIFIER CETTE PÉRIODE&nbsp;»<input className="input" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>}
    <ErrorNotice error={error} onRetry={() => void save()} />
    <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => { setEditorOpen(false); setEditing(undefined); }}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void save()}><ButtonLoading busy={busy} label="Enregistrement de la période…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading></button></ButtonBar>
  </div>;

  return <section className="grid gap-5">
    <LateLimitAlerts issues={limits?.issues} />
    <p className="note-titre">Configuration Discipline : {schoolDays.map((day) => DAY_LABELS[day]).join(", ")}{hasSectionSchoolDays(data.attendanceSettings) ? " (certaines sections ont leurs propres jours de cours)" : ""}. Les périodes historiques restent partagées ; les nouvelles périodes ciblent les classes et jours sélectionnés.</p>
    {success && <Notice tone="info" role="status">{success}</Notice>}
    <div className="grid gap-3 rounded border bg-white p-3">
      <h3>Classes et vacations par jour</h3>
      <ButtonBar className={`grid gap-2 ${allClassesLabel ? "grid-cols-2" : ""}`} data-period-class-choices>{allClassesLabel && <button type="button" className="secondary-button min-w-0 justify-center" onClick={() => selectClasses(periodClasses.map((item) => item.id))}><span>Toutes<span className="max-[429px]:sr-only"> les classes</span></span></button>}<button type="button" className="secondary-button min-w-0 justify-center" onClick={() => setSelectedIds([])}>Aucune classe</button></ButtonBar>
      <div className="grid gap-2 sm:grid-cols-2">{periodClasses.map((item) => <label key={item.id} className="flex items-center gap-2 rounded border p-2 text-sm"><input type="checkbox" checked={selectedIds.includes(item.id)} onChange={(event) => selectClasses(event.target.checked ? [...selectedIds, item.id] : selectedIds.filter((id) => id !== item.id))} />{operationalClassLabel(item)}</label>)}</div>
      {selectedClasses.map((item) => <div key={item.id} className="grid gap-2 rounded border border-slate-200 p-3"><p className="font-semibold">{operationalClassLabel(item)}</p><div className="grid gap-2 sm:grid-cols-2">{classDays(item).map((day) => <label key={day} className="grid gap-1 text-sm">{DAY_LABELS[day]}<select className="input" aria-label={`${operationalClassLabel(item)} — ${DAY_LABELS[day]}`} value={dayDraft[item.id]?.[day] ?? studyDayVacation(item, day)} onChange={(event) => setDayDraft((current) => ({ ...current, [item.id]: { ...current[item.id], [day]: event.target.value as StudyDayVacation } }))}><option value="morning">Avant-midi</option><option value="afternoon">Après-midi</option><option value="full">Journée complète</option><option value="none">Pas de cours</option></select></label>)}</div>{classHasEstablishedEntries(item.id) && <Notice tone="wait" role="alert">Horaire validé ou publié : classe non modifiable.</Notice>}</div>)}
      {selectedClasses.some((item) => item.vacation || item.saturdayVacation || item.dayVacations && Object.keys(item.dayVacations).length > 0) && <label className="grid gap-1 text-sm">Remplacement d’une configuration particulière : saisissez « REMPLACER LES VACATIONS »<input className="input" value={vacationConfirmation} onChange={(event) => setVacationConfirmation(event.target.value)} /></label>}
      <ErrorNotice error={vacationError} onRetry={vacationError === NO_CLASS ? undefined : () => void saveClassVacations()} />
      <ButtonBar phoneOnly><button type="button" className="primary-button w-full justify-center" data-deux-lignes="" disabled={busy} onClick={() => void saveClassVacations()}><ButtonLoading busy={busy} label="Enregistrement des vacations…" shortLabel="Enregistrement…">{"Enregistrer les vacations sélectionnées"}</ButtonLoading></button></ButtonBar>
    </div>
    {selectedClasses.length > 0 && <div className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3 text-sm">
      <h3>Groupes de périodes pour les classes sélectionnées</h3>
      {(["morning", "afternoon"] as const).map((groupVacation) => <p key={groupVacation}><strong>{studyVacationLabels[groupVacation]} :</strong> {sectionTargetPairs(selectedClasses, groupVacation).map((pair) => {
        const [classId, day] = pair.split("|");
        return `${operationalClassLabel(selectedClasses.find((item) => item.id === classId)!)} · ${DAY_LABELS[day as StudyDay]}`;
      }).join("\u00a0; ") || "Aucun couple classe/jour"}</p>)}
    </div>}
    {!editing && editor}
    <ErrorNotice error={addError} />
    <button type="button" className="primary-button w-full justify-center" disabled={busy} onClick={add}>Ajouter une période</button>
    <div className="grid gap-3">{sorted.map((item) => <article className="grid min-w-0 gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" key={item.id}>
      <p className="font-bold text-ink">{studyVacationLabels[item.vacation ?? "morning"]}</p>
      <p className="font-semibold">{item.label}</p>
      <p className="text-sm text-slate-600">{item.targetPairs ? visiblePairs(item.targetPairs).map((pair) => {
        const [classId, day] = pair.split("|");
        return `${operationalClassLabel(periodClasses.find((schoolClass) => schoolClass.id === classId) ?? { id: classId, schoolId: school.id, schoolYearId: year.id, name: classId })} · ${DAY_LABELS[day as StudyDay] ?? day}`;
      }).join("\u00a0; ") : (item.dayScope ?? "weekdays") === "saturday" ? "Samedi" : "Lundi–vendredi"}</p>
      <p className="text-sm text-slate-600">{periodTypeLabel(item.type)} — {hourRangeText(item.startTime, item.endTime)}</p>
      {item.nextHours && <p className="text-sm text-amber-800">Nouvelle heure à la prochaine publication de l’horaire&nbsp;: {hourRangeText(item.nextHours.startTime, item.nextHours.endTime)}. L’horaire publié garde l’heure actuelle jusque-là.</p>}
      <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={() => edit(item)}>Modifier</button>{item.active ? <button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={() => { setDeactivating(item); setDeactivationConfirmation(""); setDeactivationError(""); setEditorOpen(false); setEditing(undefined); setSuccess(""); }}>Désactiver</button> : <span className="flex items-center justify-center rounded bg-slate-100 text-sm text-slate-500">Désactivée</span>}</ButtonBar>
      {editorOpen && editing?.id === item.id && (hourEditor || editor)}
      {deactivating?.id === item.id && <div className="grid gap-3 rounded border border-red-200 bg-red-50 p-3"><p className="text-sm font-semibold">Désactiver «&nbsp;{item.label}&nbsp;»&nbsp;? Saisissez exactement « DÉSACTIVER CETTE PÉRIODE ».</p><input className="input" aria-label={`Confirmation de désactivation de ${item.label}`} autoComplete="off" value={deactivationConfirmation} onChange={(event) => setDeactivationConfirmation(event.target.value)} /><ErrorNotice error={deactivationError} /><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setDeactivating(undefined)}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void deactivate(item)}><ButtonLoading busy={busy} label="Désactivation de la période…" shortLabel="Désactivation…">{"Confirmer"}</ButtonLoading></button></ButtonBar></div>}
    </article>)}</div>
  </section>;
}
