import { ErrorNotice } from "../ui/ErrorNotice";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";
import type { AppUser, AttendanceDaySchedule, AttendanceSchoolDay, AttendanceSettings, School, SchoolClass, SchoolSection, SchoolYear, Student } from "../../types";
import { CLASSES } from "../../types";
import { attendanceClassRuleKey, attendanceSchoolDayLabels, attendanceSchoolDays, attendanceSettingsId, defaultFiveSchoolDays, defaultSixSchoolDays, resolveAttendanceSchoolDays } from "../../utils/attendance";
import { getSchoolSections, schoolSectionLabels, schoolSectionOrder } from "../../utils/schoolConfig";
import { getClassSection } from "../../utils/studentClasses";
import { userSectionIds } from "../../utils/userSections";
import { userFacingError } from "../../utils/userFacingError";
import { ModifiedBy } from "../ui/ModifiedBy";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../../services/staffChildren";
import { LateLimitAlerts, courseHours, useLateLimits } from "./LateLimitAlerts";
import { attendanceSettingsScopeNeedsLoad, cachedAttendanceSettingsScope, loadAttendanceSettingsScope, saveAttendanceSettingsOnServer, type AttendanceSettingsScope } from "../../services/attendanceSettingsScope";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../ui/Notice";
import { LoadingSkeleton } from "../ui/Skeleton";
import { ButtonLoading } from "../ui";
import { ButtonBar } from "../ui/ButtonBar";
import { HourMinuteSelect } from "../ui/HourMinuteSelect";

const resetConfirmationPhrase = "REINITIALISER LES HORAIRES";
const schoolDaysConfirmationPhrase = "MODIFIER LES JOURS SCOLAIRES";
const shortDayLabels: Record<AttendanceSchoolDay, string> = {
  monday: "Lun",
  tuesday: "Mar",
  wednesday: "Mer",
  thursday: "Jeu",
  friday: "Ven",
  saturday: "Sam",
};

type SchoolVacation = "morning" | "afternoon";
type VacationSchedule = NonNullable<AttendanceSettings["vacationSchedule"]>;
const VACATIONS: [SchoolVacation, string][] = [["morning", "Avant-midi"], ["afternoon", "Après-midi"]];
type SectionSchoolDays = Partial<Record<SchoolSection, AttendanceSchoolDay[]>>;

type ResetTarget =
  | { scope: "default"; day: AttendanceSchoolDay; label: string }
  | { scope: "section"; day: AttendanceSchoolDay; section: SchoolSection; label: string }
  | { scope: "vacation"; day: AttendanceSchoolDay; vacation: SchoolVacation; label: string }
  | { scope: "class"; day: AttendanceSchoolDay; classKey: string; label: string };

export function AttendanceSettingsDrawer({
  school,
  year,
  user,
  students,
  settings,
  onSave,
  onServerSaved,
}: {
  school: School;
  year: SchoolYear;
  user: AppUser;
  students: Student[];
  settings?: AttendanceSettings;
  onSave: (settings: AttendanceSettings) => Promise<void>;
  /** Réglages enregistrés par le serveur (compte avec sections) : mise à jour de l'écran sans réécriture. */
  onServerSaved?: (settings: AttendanceSettings) => void;
}) {
  const [schoolDays, setSchoolDays] = useState<AttendanceSchoolDay[]>(() => resolveAttendanceSchoolDays(settings));
  const [defaultSchedule, setDefaultSchedule] = useState<Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>(() => buildDefaultSchedule(settings));
  const [sectionSchedule, setSectionSchedule] = useState<Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>>(
    () => buildSectionSchedule(settings),
  );
  const [classSchedule, setClassSchedule] = useState<Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>(() => buildClassSchedule(settings));
  const [sectionSchoolDays, setSectionSchoolDays] = useState<SectionSchoolDays>(() => buildSectionSchoolDays(settings));
  // H2 (Pacifique, 25/12/2026) : une limite pour l'avant-midi et une pour l'après-midi.
  const [vacationSchedule, setVacationSchedule] = useState<VacationSchedule>(() => settings?.vacationSchedule ?? {});
  const limits = useLateLimits(school.id, year.id, settings?.updatedAt);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [resetTarget, setResetTarget] = useState<ResetTarget | null>(null);
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [schoolDaysChangeTarget, setSchoolDaysChangeTarget] = useState<AttendanceSchoolDay[] | null>(null);
  const [schoolDaysConfirmation, setSchoolDaysConfirmation] = useState("");

  useEffect(() => {
    setSchoolDays(resolveAttendanceSchoolDays(settings));
    setDefaultSchedule(buildDefaultSchedule(settings));
    setSectionSchedule(buildSectionSchedule(settings));
    setClassSchedule(buildClassSchedule(settings));
    setSectionSchoolDays(buildSectionSchoolDays(settings));
    setVacationSchedule(settings?.vacationSchedule ?? {});
  }, [settings]);

  useEffect(() => {
    if (!feedback) return undefined;
    const timer = window.setTimeout(() => setFeedback(""), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Lot R3 : un Directeur sans section enregistre directement, comme avant. Un Directeur avec
  // sections passe par le serveur, qui dit s'il est « limité » à ses sections (elles ne couvrent
  // pas toutes les sections de l'école) ou non (droits d'aujourd'hui).
  const ownSections = useMemo(() => userSectionIds(user), [user]);
  const usesServer = ownSections.length > 0;
  const headerRefresh = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh);
  const [scope, setScope] = useState<AttendanceSettingsScope | undefined>(() => (usesServer ? cachedAttendanceSettingsScope(user.id, school.id) : undefined));
  const [scopeError, setScopeError] = useState("");

  useEffect(() => {
    if (!usesServer) return undefined;
    const cached = cachedAttendanceSettingsScope(user.id, school.id);
    if (cached && !attendanceSettingsScopeNeedsLoad(user.id, school.id, headerRefresh)) {
      setScope(cached);
      return undefined;
    }
    let active = true;
    setScopeError("");
    loadAttendanceSettingsScope(user.id, school.id, { headerRefresh })
      .then((value) => { if (active) setScope(value); })
      .catch((error: unknown) => { if (active) setScopeError(loadErrorMessage(error)); });
    return () => { active = false; };
  }, [usesServer, user.id, school.id, headerRefresh]);

  const scopeReady = !usesServer || Boolean(scope);
  // Tant que le serveur n'a pas répondu, tout reste en lecture seule.
  const sectionLimited = usesServer && (!scope || scope.limited);
  const editableSections = scope?.sections ?? [];
  const canEditSection = (section: SchoolSection) => scopeReady && (!sectionLimited || editableSections.includes(section));

  function composeSettings(
    nextSchoolDays: AttendanceSchoolDay[],
    nextDefaultSchedule: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>,
    nextSectionSchedule: Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>,
    nextClassSchedule: Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>,
    nextSectionSchoolDays: SectionSchoolDays,
    nextVacationSchedule: VacationSchedule = vacationSchedule,
  ) {
    const vacations = Object.fromEntries(Object.entries(nextVacationSchedule).map(([key, value]) => [key, cleanSchedule(value ?? {})]).filter(([, value]) => Object.keys(value).length > 0)) as VacationSchedule;
    return { ...(Object.keys(vacations).length > 0 ? { vacationSchedule: vacations } : {}), ...buildSettings(nextSchoolDays, nextDefaultSchedule, nextSectionSchedule, nextClassSchedule, nextSectionSchoolDays, school.id, year.id, user.id) };
  }

  /** Sans section : écriture directe d'aujourd'hui. Avec sections : le serveur ne garde que ce que le compte peut modifier. */
  async function persist(next: AttendanceSettings) {
    if (!usesServer) return onSave(next);
    if (!scope) throw new Error("Vos droits sur les réglages sont en cours de vérification.");
    const saved = await saveAttendanceSettingsOnServer({ schoolId: school.id, schoolYearId: year.id, settings: next, expectedUpdatedAt: settings?.updatedAt ?? null });
    onServerSaved?.(saved);
  }

  function saveErrorMessage(base: string, error: unknown) {
    return usesServer ? `${base} ${userFacingError(error, "")}`.trim() : base;
  }

  const sections = useMemo(() => {
    const choices = getSchoolSections(school);
    return choices.length > 0 ? choices : schoolSectionOrder;
  }, [school]);
  const classRules = useMemo(() => {
    const rules = new Map<string, { key: string; className: SchoolClass; option?: string; section: SchoolSection }>();
    students
      .filter((student) => student.schoolId === school.id && student.schoolYearId === year.id)
      .forEach((student) => {
        const key = attendanceClassRuleKey(student.className, student.option);
        if (!rules.has(key)) {
          rules.set(key, {
            key,
            className: student.className,
            option: student.option,
            section: getClassSection(student.className),
          });
        }
      });
    return Array.from(rules.values()).sort((first, second) => {
      const sectionDiff = schoolSectionOrder.indexOf(first.section) - schoolSectionOrder.indexOf(second.section);
      if (sectionDiff !== 0) return sectionDiff;
      const classDiff = CLASSES.indexOf(first.className) - CLASSES.indexOf(second.className);
      if (classDiff !== 0) return classDiff;
      return (first.option ?? "").localeCompare(second.option ?? "", "fr");
    });
  }, [school.id, students, year.id]);
  const displayedSchoolDays = schoolDaysChangeTarget ?? schoolDays;
  const schoolDaySet = useMemo(() => new Set(displayedSchoolDays), [displayedSchoolDays]);
  const weekMode = schoolDays.includes("saturday") ? "6" : "5";
  const displayedWeekMode = displayedSchoolDays.includes("saturday") ? "6" : "5";
  const pendingWeekMode = schoolDaysChangeTarget?.includes("saturday") ? "6" : "5";
  const sectionDays = (section: SchoolSection) => sectionSchoolDays[section]?.length ? attendanceSchoolDays.filter((day) => sectionSchoolDays[section]?.includes(day)) : displayedSchoolDays;

  async function saveSettings() {
    setSaving(true);
    setFeedback("");
    try {
      await persist(composeSettings(schoolDays, defaultSchedule, sectionSchedule, classSchedule, sectionSchoolDays));
      setFeedback("Paramètres de présence enregistrés.");
    } catch (error) {
      console.warn("Enregistrement des paramètres de présence impossible.", error);
      setFeedback(saveErrorMessage("Impossible d'enregistrer les paramètres de présence.", error));
    } finally {
      setSaving(false);
    }
  }

  async function saveSchoolDaysChange() {
    if (sectionLimited || !schoolDaysChangeTarget || schoolDaysConfirmation !== schoolDaysConfirmationPhrase) return;

    setSaving(true);
    setFeedback("");
    try {
      await persist(composeSettings(schoolDaysChangeTarget, defaultSchedule, sectionSchedule, classSchedule, sectionSchoolDays));
      setSchoolDays(schoolDaysChangeTarget);
      setSchoolDaysChangeTarget(null);
      setSchoolDaysConfirmation("");
      setFeedback("Jours scolaires modifiés.");
    } catch (error) {
      console.warn("Modification des jours scolaires impossible.", error);
      setFeedback(saveErrorMessage("Impossible de modifier les jours scolaires.", error));
    } finally {
      setSaving(false);
    }
  }

  async function resetDaySchedules() {
    if (!resetTarget || resetConfirmation !== resetConfirmationPhrase) return;

    setSaving(true);
    setFeedback("");
    try {
      const nextDefaultSchedule = resetTarget.scope === "default" ? removeScheduleDay(defaultSchedule, resetTarget.day) : defaultSchedule;
      const nextSectionSchedule = resetTarget.scope === "section" ? removeSectionScheduleDay(sectionSchedule, resetTarget.section, resetTarget.day) : sectionSchedule;
      const nextClassSchedule = resetTarget.scope === "class" ? removeClassScheduleDay(classSchedule, resetTarget.classKey, resetTarget.day) : classSchedule;
      const nextVacationSchedule = resetTarget.scope === "vacation" ? { ...vacationSchedule, [resetTarget.vacation]: removeScheduleDay(vacationSchedule[resetTarget.vacation] ?? {}, resetTarget.day) } : vacationSchedule;
      await persist(composeSettings(schoolDays, nextDefaultSchedule, nextSectionSchedule, nextClassSchedule, sectionSchoolDays, nextVacationSchedule));
      setVacationSchedule(nextVacationSchedule);
      setDefaultSchedule(nextDefaultSchedule);
      setSectionSchedule(nextSectionSchedule);
      setClassSchedule(nextClassSchedule);
      const dayLabel = attendanceSchoolDayLabels[resetTarget.day];
      const scopeLabel = resetTarget.label;
      setResetTarget(null);
      setResetConfirmation("");
      setFeedback(`Horaires du ${dayLabel} réinitialisés dans ${scopeLabel}.`);
    } catch (error) {
      console.warn("Réinitialisation des horaires de présence impossible.", error);
      setFeedback(saveErrorMessage("Impossible de réinitialiser les horaires de présence.", error));
    } finally {
      setSaving(false);
    }
  }

  function requestSchoolDaysChange(nextDays: AttendanceSchoolDay[]) {
    if (sectionLimited) return;
    const normalizedDays = attendanceSchoolDays.filter((day) => nextDays.includes(day));
    if (normalizedDays.length === 0 || sameSchoolDays(normalizedDays, schoolDays)) return;
    setSchoolDaysChangeTarget(normalizedDays);
    setSchoolDaysConfirmation("");
    setFeedback("");
  }

  function applyWeekMode(mode: "5" | "6") {
    requestSchoolDaysChange(mode === "5" ? defaultFiveSchoolDays : defaultSixSchoolDays);
  }

  function toggleSchoolDay(day: AttendanceSchoolDay) {
    const next = displayedSchoolDays.includes(day) ? displayedSchoolDays.filter((item) => item !== day) : attendanceSchoolDays.filter((item) => displayedSchoolDays.includes(item) || item === day);
    requestSchoolDaysChange(next.length > 0 ? next : schoolDays);
  }

  function updateSectionSchoolDays(section: SchoolSection, mode: string) {
    if (!canEditSection(section)) return;
    setSectionSchoolDays((current) => {
      const next = { ...current };
      if (mode === "5") next[section] = [...defaultFiveSchoolDays];
      else if (mode === "6") next[section] = [...defaultSixSchoolDays];
      else if (mode === "school") delete next[section];
      return next;
    });
  }

  function openResetConfirmation(target: ResetTarget) {
    setResetTarget(target);
    setResetConfirmation("");
    setFeedback("");
  }

  function updateDefaultSchedule(day: AttendanceSchoolDay, field: keyof AttendanceDaySchedule, value: string) {
    setDefaultSchedule((current) => updateScheduleMap(current, day, field, value));
  }

  function updateSectionSchedule(section: SchoolSection, day: AttendanceSchoolDay, field: keyof AttendanceDaySchedule, value: string) {
    setSectionSchedule((current) => ({
      ...current,
      [section]: updateScheduleMap(current[section] ?? {}, day, field, value),
    }));
  }

  function updateClassSchedule(ruleKey: string, day: AttendanceSchoolDay, field: keyof AttendanceDaySchedule, value: string) {
    setClassSchedule((current) => ({
      ...current,
      [ruleKey]: updateScheduleMap(current[ruleKey] ?? {}, day, field, value),
    }));
  }

  return (
    <div className="grid min-w-0 gap-5">
      {feedback && (
        <Notice tone={feedback.includes("Impossible") ? "error" : "info"}>
          {feedback}
        </Notice>
      )}
      {usesServer && !scope && scopeError && (
        <ErrorNotice error={scopeError} load="Vos droits sur ces réglages n'ont pas pu être chargés" />
      )}
      <LateLimitAlerts issues={limits?.issues} />
      <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2>Jours scolaires</h2>
          <p className="note-titre">Cette configuration pilote la fiche hebdomadaire et l'export PDF. Elle vaut pour les sections qui n'ont pas leurs propres jours de cours.</p>
          {sectionLimited && scopeReady && <p className="mt-1 text-sm font-semibold text-slate-600">Lecture seule : les jours de l'école se règlent par un Directeur de discipline sans section. Vous réglez les jours de vos sections plus bas.</p>}
          {settings?.updatedBy && <ModifiedBy userId={settings.updatedBy} schoolId={school.id} at={settings.updatedAt} />}
        </div>
        <ButtonBar className="grid gap-2 sm:grid-cols-2">
          <button onClick={() => applyWeekMode("5")} disabled={sectionLimited} type="button" className={`rounded border px-3 py-2 text-sm font-bold transition ${displayedWeekMode === "5" ? "border-mint bg-mint/10 text-mint" : "border-slate-200 bg-white text-slate-600 hover:border-mint"}`}>
            <span>5 jours<span className="max-[429px]:sr-only"> par semaine</span></span>
          </button>
          <button onClick={() => applyWeekMode("6")} disabled={sectionLimited} type="button" className={`rounded border px-3 py-2 text-sm font-bold transition ${displayedWeekMode === "6" ? "border-mint bg-mint/10 text-mint" : "border-slate-200 bg-white text-slate-600 hover:border-mint"}`}>
            <span>6 jours<span className="max-[429px]:sr-only"> par semaine</span></span>
          </button>
        </ButtonBar>
        {schoolDaysChangeTarget && (
          <section className="grid gap-3 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-bold">Confirmer la modification des jours scolaires</p>
            <p>Vous êtes sur le point de modifier les jours scolaires de {weekMode} jours à {pendingWeekMode} jours.</p>
            <p>
              Les jours affichés deviendront : {formatSchoolDayList(schoolDaysChangeTarget)}. Les présences historiques ne seront pas supprimées et les horaires des jours retirés resteront conservés.
            </p>
            <label className="grid gap-1 font-semibold">
              Pour confirmer, saisissez&nbsp;: {schoolDaysConfirmationPhrase}
              <input value={schoolDaysConfirmation} onChange={(event) => setSchoolDaysConfirmation(event.target.value)} className="input bg-white" />
            </label>
            <ButtonBar className="flex flex-col gap-2 sm:flex-row">
              <button onClick={saveSchoolDaysChange} disabled={saving || schoolDaysConfirmation !== schoolDaysConfirmationPhrase} className="rounded bg-amber-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50" type="button">
                Confirmer la modification
              </button>
              <button
                onClick={() => {
                  setSchoolDaysChangeTarget(null);
                  setSchoolDaysConfirmation("");
                }}
                disabled={saving}
                className="rounded border border-amber-200 bg-white px-4 py-2 text-sm font-bold text-amber-800 transition hover:bg-amber-100"
                type="button"
              >
                Annuler
              </button>
            </ButtonBar>
          </section>
        )}
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {attendanceSchoolDays.map((day) => (
            <label key={day} className="flex items-center gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-600">
              <input checked={schoolDaySet.has(day)} onChange={() => toggleSchoolDay(day)} disabled={sectionLimited} type="checkbox" className="h-4 w-4 accent-mint" />
              {shortDayLabels[day]}
            </label>
          ))}
        </div>
      </section>

      <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2>Règle générale</h2>
          <p className="note-titre">Utilisée quand aucune règle de classe, de section ou de vacation ne s'applique.</p>
          {sectionLimited && scopeReady && <p className="mt-1 text-sm font-semibold text-slate-600">Lecture seule : réglée par un Directeur de discipline sans section.</p>}
        </div>
        <ScheduleGrid
          days={displayedSchoolDays}
          readOnly={sectionLimited}
          schedule={defaultSchedule}
          hours={(day) => courseHours(limits, day)}
          onChange={updateDefaultSchedule}
          onReset={(day) => openResetConfirmation({ scope: "default", day, label: "Règle générale" })}
          resetTarget={resetTarget?.scope === "default" ? resetTarget : null}
          resetConfirmation={resetConfirmation}
          saving={saving}
          onResetConfirmationChange={setResetConfirmation}
          onConfirmReset={resetDaySchedules}
          onCancelReset={() => {
            setResetTarget(null);
            setResetConfirmation("");
          }}
        />
      </section>

      <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2>Par vacation</h2>
          <p className="note-titre">Utilisée si aucune règle de classe ou de section n'existe. Une classe de l'après-midi n'est jamais en retard à cause de la limite du matin.</p>
          {sectionLimited && scopeReady && <p className="mt-1 text-sm font-semibold text-slate-600">Lecture seule : réglée par un Directeur de discipline sans section.</p>}
        </div>
        {VACATIONS.map(([vacation, label]) => (
          <div key={vacation} className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3" data-late-vacation={vacation}>
            <p className="text-sm font-bold text-ink">{label}</p>
            <ScheduleGrid
              days={displayedSchoolDays}
              readOnly={sectionLimited}
              schedule={vacationSchedule[vacation] ?? {}}
              hours={(day) => courseHours(limits, day, (item) => (item.days[day]?.vacation === "afternoon") === (vacation === "afternoon"))}
              onChange={(day, field, value) => setVacationSchedule((current) => ({ ...current, [vacation]: updateScheduleMap(current[vacation] ?? {}, day, field, value) }))}
              onReset={(day) => openResetConfirmation({ scope: "vacation", day, vacation, label: `Par vacation - ${label}` })}
              resetTarget={resetTarget?.scope === "vacation" && resetTarget.vacation === vacation ? resetTarget : null}
              resetConfirmation={resetConfirmation}
              saving={saving}
              onResetConfirmationChange={setResetConfirmation}
              onConfirmReset={resetDaySchedules}
              onCancelReset={() => {
                setResetTarget(null);
                setResetConfirmation("");
              }}
            />
          </div>
        ))}
      </section>

      <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2>Par section</h2>
          <p className="note-titre">La règle de section est utilisée si aucune règle précise de classe n'existe.</p>
        </div>
        <div className="grid gap-3">
          {sections.map((section) => (
            <div key={section} className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3">
              <p className="text-sm font-bold text-ink">{schoolSectionLabels[section]}</p>
              {scopeReady && !canEditSection(section) && <p className="text-xs font-semibold text-slate-500">Lecture seule : section réglée par son Directeur de discipline.</p>}
              <label className="grid gap-1 text-xs font-semibold text-slate-500">
                Jours de cours de la section
                <select
                  value={sectionDaysMode(sectionSchoolDays[section])}
                  onChange={(event) => updateSectionSchoolDays(section, event.target.value)}
                  disabled={!canEditSection(section)}
                  className="input"
                  aria-label={`Jours de cours ${schoolSectionLabels[section]}`}
                >
                  <option value="school">Comme l'école ({formatSchoolDayList(displayedSchoolDays)})</option>
                  <option value="5">5 jours (lundi à vendredi)</option>
                  <option value="6">6 jours (lundi à samedi)</option>
                  {sectionDaysMode(sectionSchoolDays[section]) === "custom" && <option value="custom">Autres jours ({formatSchoolDayList(sectionDays(section))})</option>}
                </select>
                <span className="font-normal">Ces jours sont repris automatiquement par l'horaire des classes de la section.</span>
              </label>
              <ScheduleGrid
                days={sectionDays(section)}
                readOnly={!canEditSection(section)}
                schedule={sectionSchedule[section] ?? {}}
                hours={(day) => courseHours(limits, day, (item) => item.section === section)}
                onChange={(day, field, value) => updateSectionSchedule(section, day, field, value)}
                onReset={(day) => openResetConfirmation({ scope: "section", day, section, label: `Par section - ${schoolSectionLabels[section]}` })}
                resetTarget={resetTarget?.scope === "section" && resetTarget.section === section ? resetTarget : null}
                resetConfirmation={resetConfirmation}
                saving={saving}
                onResetConfirmationChange={setResetConfirmation}
                onConfirmReset={resetDaySchedules}
                onCancelReset={() => {
                  setResetTarget(null);
                  setResetConfirmation("");
                }}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2>Par classe</h2>
          <p className="note-titre">Une règle de classe est prioritaire sur la règle de sa section.</p>
        </div>
        {classRules.length === 0 ? (
          <p className="rounded border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-500">Aucune classe avec élève n'est disponible pour cette année.</p>
        ) : (
          <div className="grid gap-2">
            {classRules.map((rule) => (
              <div key={rule.key} className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-600">
                <span className="min-w-0 break-words font-bold text-ink">{rule.option ? `${rule.className} - ${rule.option}` : rule.className}</span>
                {scopeReady && !canEditSection(rule.section) && <span className="text-xs font-semibold text-slate-500">Lecture seule : section réglée par son Directeur de discipline.</span>}
                <ScheduleGrid
                  days={sectionDays(rule.section)}
                  readOnly={!canEditSection(rule.section)}
                  schedule={classSchedule[rule.key] ?? {}}
                  hours={(day) => courseHours(limits, day, (item) => item.className === rule.className && (item.option ?? "") === (rule.option ?? ""))}
                  onChange={(day, field, value) => updateClassSchedule(rule.key, day, field, value)}
                  onReset={(day) => openResetConfirmation({ scope: "class", day, classKey: rule.key, label: `Par classe - ${rule.option ? `${rule.className} - ${rule.option}` : rule.className}` })}
                  resetTarget={resetTarget?.scope === "class" && resetTarget.classKey === rule.key ? resetTarget : null}
                  resetConfirmation={resetConfirmation}
                  saving={saving}
                  onResetConfirmationChange={setResetConfirmation}
                  onConfirmReset={resetDaySchedules}
                  onCancelReset={() => {
                    setResetTarget(null);
                    setResetConfirmation("");
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </section>


      <button onClick={saveSettings} disabled={saving || !scopeReady} className="primary-button button-text justify-center whitespace-nowrap px-2 disabled:cursor-not-allowed disabled:opacity-50" type="button">
        <CheckCircle2 className="h-4 w-4" /> <ButtonLoading busy={saving} label="Enregistrement des paramètres…" shortLabel="Enregistrement…">{"Enregistrer les paramètres"}</ButtonLoading>
      </button>
      {usesServer && !scope && !scopeError && <LoadingSkeleton label="Vérification de vos droits sur les réglages…" shape="rows" count={2} />}
    </div>
  );
}

function ScheduleGrid({
  days,
  readOnly = false,
  schedule,
  hours,
  onChange,
  onReset,
  resetTarget,
  resetConfirmation,
  saving,
  onResetConfirmationChange,
  onConfirmReset,
  onCancelReset,
}: {
  days: AttendanceSchoolDay[];
  readOnly?: boolean;
  schedule: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>;
  /** Heures de cours de la Direction des études, à côté de la limite. */
  hours?: (day: AttendanceSchoolDay) => string;
  onChange: (day: AttendanceSchoolDay, field: keyof AttendanceDaySchedule, value: string) => void;
  onReset: (day: AttendanceSchoolDay) => void;
  resetTarget: ResetTarget | null;
  resetConfirmation: string;
  saving: boolean;
  onResetConfirmationChange: (value: string) => void;
  onConfirmReset: () => void;
  onCancelReset: () => void;
}) {
  return (
    <div className="grid gap-2">
      {days.map((day) => (
        <div key={day} className="grid gap-2">
          <div className="grid gap-2 rounded border border-slate-200 bg-white p-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center">
            {/* Hauteurs gardées : le bouton rond et les heures de cours arrivent après coup, rien ne descend (02/01/2027). */}
            <span className="inline-flex min-h-7 min-w-0 items-center gap-2 text-sm font-bold text-slate-600">
              {!readOnly && <button onClick={() => onReset(day)} type="button" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition hover:border-mint hover:text-mint" aria-label={`Réinitialiser ${attendanceSchoolDayLabels[day]}`}>
                <RotateCcw className="h-3.5 w-3.5" />
              </button>}
              <span>{attendanceSchoolDayLabels[day]}</span>
            </span>
            <div className="grid min-w-0 gap-1 text-xs font-semibold text-slate-500">
              <HourMinuteSelect optional legend="Heure limite" label={`Heure limite ${attendanceSchoolDayLabels[day]}`} value={schedule[day]?.lateAfter ?? schedule[day]?.normalArrival ?? ""} disabled={readOnly} onChange={(value) => onChange(day, "lateAfter", value)} />
              {hours && <span className="min-h-4 font-normal">{hours(day)}</span>}
            </div>
          </div>
          {!readOnly && resetTarget?.day === day && (
            <section className="grid gap-3 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-bold">Réinitialiser les horaires du {attendanceSchoolDayLabels[day]} dans {resetTarget.label}</p>
              <p>Cette action ne modifie pas les autres jours, les autres niveaux de règle ni les présences existantes.</p>
              <label className="grid gap-1 font-semibold">
                Pour confirmer, saisissez&nbsp;: {resetConfirmationPhrase}
                <input value={resetConfirmation} onChange={(event) => onResetConfirmationChange(event.target.value)} className="input bg-white" />
              </label>
              <ButtonBar className="flex flex-col gap-2 sm:flex-row">
                <button onClick={onConfirmReset} disabled={saving || resetConfirmation !== resetConfirmationPhrase} className="rounded bg-amber-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50" type="button">
                  Confirmer
                </button>
                <button onClick={onCancelReset} disabled={saving} className="rounded border border-amber-200 bg-white px-4 py-2 text-sm font-bold text-amber-800 transition hover:bg-amber-100" type="button">
                  Annuler
                </button>
              </ButtonBar>
            </section>
          )}
        </div>
      ))}
    </div>
  );
}

function updateScheduleMap(
  current: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>,
  day: AttendanceSchoolDay,
  field: keyof AttendanceDaySchedule,
  value: string,
) {
  if (field === "lateAfter") {
    return {
      ...current,
      [day]: {
        lateAfter: value,
      },
    };
  }
  return {
    ...current,
    [day]: {
      ...(current[day] ?? {}),
      [field]: value,
    },
  };
}

function removeScheduleDay(schedule: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>, day: AttendanceSchoolDay) {
  const nextSchedule = { ...schedule };
  delete nextSchedule[day];
  return nextSchedule;
}

function removeSectionScheduleDay(schedule: Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>, section: SchoolSection, day: AttendanceSchoolDay) {
  const nextSectionSchedule = removeScheduleDay(schedule[section] ?? {}, day);
  const nextSchedule = { ...schedule };
  if (Object.keys(nextSectionSchedule).length > 0) {
    nextSchedule[section] = nextSectionSchedule;
  } else {
    delete nextSchedule[section];
  }
  return nextSchedule;
}

function removeClassScheduleDay(schedule: Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>, classKey: string, day: AttendanceSchoolDay) {
  const nextClassSchedule = removeScheduleDay(schedule[classKey] ?? {}, day);
  const nextSchedule = { ...schedule };
  if (Object.keys(nextClassSchedule).length > 0) {
    nextSchedule[classKey] = nextClassSchedule;
  } else {
    delete nextSchedule[classKey];
  }
  return nextSchedule;
}

function cleanSchedule(schedule: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>) {
  const cleaned: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>> = {};
  (Object.entries(schedule) as [AttendanceSchoolDay, AttendanceDaySchedule][]).forEach(([day, value]) => {
    const nextValue: AttendanceDaySchedule = {
      ...(value.normalArrival ? { normalArrival: value.normalArrival } : {}),
      ...(value.lateAfter ? { lateAfter: value.lateAfter } : {}),
    };
    if (nextValue.normalArrival || nextValue.lateAfter) {
      cleaned[day] = nextValue;
    }
  });
  return cleaned;
}

function cleanSectionSchedule(schedule: Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>) {
  return Object.fromEntries(
    Object.entries(schedule)
      .map(([section, value]) => [section, cleanSchedule(value ?? {})])
      .filter(([, value]) => Object.keys(value).length > 0),
  ) as Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>;
}

function cleanClassSchedule(schedule: Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>) {
  return Object.fromEntries(
    Object.entries(schedule)
      .map(([ruleKey, value]) => [ruleKey, cleanSchedule(value)])
      .filter(([, value]) => Object.keys(value).length > 0),
  ) as Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>;
}

function buildSettings(
  schoolDays: AttendanceSchoolDay[],
  defaultSchedule: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>,
  sectionSchedule: Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>,
  classSchedule: Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>,
  sectionSchoolDays: SectionSchoolDays,
  schoolId: string,
  schoolYearId: string,
  userId: string,
): AttendanceSettings {
  const cleanedSectionSchoolDays = cleanSectionSchoolDays(sectionSchoolDays);
  return {
    id: attendanceSettingsId(schoolId, schoolYearId),
    schoolId,
    schoolYearId,
    schoolDays,
    // Absent tant qu'aucune section n'a ses propres jours : le document reste comme avant.
    ...(Object.keys(cleanedSectionSchoolDays).length > 0 ? { sectionSchoolDays: cleanedSectionSchoolDays } : {}),
    defaultSchedule: cleanSchedule(defaultSchedule),
    sectionSchedule: cleanSectionSchedule(sectionSchedule),
    classSchedule: cleanClassSchedule(classSchedule),
    updatedAt: new Date().toISOString(),
    updatedBy: userId,
  };
}

function cleanSectionSchoolDays(value: SectionSchoolDays): SectionSchoolDays {
  return Object.fromEntries(
    Object.entries(value)
      .map(([section, days]) => [section, attendanceSchoolDays.filter((day) => days?.includes(day))] as const)
      .filter(([, days]) => days.length > 0),
  ) as SectionSchoolDays;
}

function buildSectionSchoolDays(settings?: AttendanceSettings): SectionSchoolDays {
  return cleanSectionSchoolDays(settings?.sectionSchoolDays ?? {});
}

function sectionDaysMode(days?: AttendanceSchoolDay[]) {
  if (!days?.length) return "school";
  const ordered = attendanceSchoolDays.filter((day) => days.includes(day));
  if (sameSchoolDays(ordered, defaultFiveSchoolDays)) return "5";
  if (sameSchoolDays(ordered, defaultSixSchoolDays)) return "6";
  return "custom";
}

function buildDefaultSchedule(settings?: AttendanceSettings): Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>> {
  if (settings?.defaultSchedule) return settings.defaultSchedule;
  if (!settings?.defaultLateAfter) return {};
  return Object.fromEntries(resolveAttendanceSchoolDays(settings).map((day) => [day, { lateAfter: settings.defaultLateAfter }])) as Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>;
}

function buildSectionSchedule(settings?: AttendanceSettings): Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>> {
  if (settings?.sectionSchedule) return settings.sectionSchedule;
  const legacy = settings?.sectionLateAfter ?? {};
  return Object.fromEntries(
    Object.entries(legacy).map(([section, lateAfter]) => [
      section,
      Object.fromEntries(resolveAttendanceSchoolDays(settings).map((day) => [day, { lateAfter }])),
    ]),
  ) as Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>;
}

function buildClassSchedule(settings?: AttendanceSettings): Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>> {
  if (settings?.classSchedule) return settings.classSchedule;
  const legacy = settings?.classLateAfter ?? {};
  return Object.fromEntries(
    Object.entries(legacy).map(([ruleKey, lateAfter]) => [
      ruleKey,
      Object.fromEntries(resolveAttendanceSchoolDays(settings).map((day) => [day, { lateAfter }])),
    ]),
  ) as Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>;
}

function sameSchoolDays(first: AttendanceSchoolDay[], second: AttendanceSchoolDay[]) {
  return first.length === second.length && first.every((day, index) => day === second[index]);
}

function formatSchoolDayList(days: AttendanceSchoolDay[]) {
  return days.map((day) => attendanceSchoolDayLabels[day]).join(", ");
}
