import { countLabel } from "../../utils/plural";
import { PdfButton } from "../../components/ui/PdfButton";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import { AdminDrawer } from "../../components/ui";
import type { AppUser, School, SchoolYear } from "../../types";
import { exportFilteredStudySchedulePdf } from "./studySchedulePdf";
import { getActiveSchedulePersonnel } from "./studyPersonnel";
import { currentStudyTimetable, getActiveCoursePeriods, schedulePeriodLabel, sortTimetableEntriesForDisplay, studyDayLabel } from "./studySchedule";
import { resolveAllAttendanceSchoolDays } from "../../utils/attendance";
import { classesWithSectionSchoolDays, operationalClassLabel } from "./studyScope";
import { DeterministicTimetableSolver } from "./timetableSolver";
import { publishTimetable, saveGeneratedGroupTimetable, saveGeneratedTimetable, validateSavedTimetable } from "./studyService";
import { scheduleEntryDescription, validateTimetable } from "./scheduleValidation";
import type { useStudyData } from "./useStudyData";
import { assignmentAppliesToClass, logicalStudyClasses } from "./studyCourseScope";
import { scheduleClassPresentation } from "./scheduleClassPresentation";
import { prepareIncrementalFixedEntries } from "./incrementalSchedule";
import { scheduleIsStale, timetableSourceFingerprint } from "./scheduleSource";
import type { SchedulePeriod, StudyDay, Timetable } from "./studyTypes";
import { TimetableWorkflowError } from "./timetableWorkflowClient";
import { ModifiedBy } from "../../components/ui/ModifiedBy";
import { userFacingError } from "../../utils/userFacingError";
import type { SchoolSection } from "../../types";
import { canManageSections, resolveSectionAuthority } from "../../utils/sectionAuthority";
import { classHours, timetableHourPlan, withBlocks } from "./blockedHours";
import { BlockedHoursDrawer } from "./BlockedHoursDrawer";
import { periodsForDraft, periodsForTimetable } from "./periodHours";
import { FreeHourPlacementDrawer, GenerationSummaryDrawer } from "./FreeHourPlacementDrawers";
import { classWeekDetail, freeHourCost, improveFreeHourPlacement, misplacedFreeHours, misplacedMessage } from "./freeHourPlacement";
import { useHourBlocks } from "./hourBlocksClient";
import { compareScheduleHours, scheduleHourRows } from "./hourPlanRows";
import { AbsenceTag, TimetableLegend, TimetableWeekGrid, type TimetableGridCell } from "./TimetableWeekGrid";
import { publishedNow, publishedNowText, replacementText } from "./publishedNow";
import { clashesWithoutChange, CTEB_SECONDAIRE, groupMembers, scopeSections, sectionScheduleProblem, sectionTimetableProblem, splitEntriesBySection, timetableGroup, timetableInScope, timetableScopeLabel, timetableScopes, timetableSection, validateSectionTimetable, waitingClashText, type TimetableScope } from "./sectionTimetable";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { ButtonLoading } from "../../components/ui";
import { StatusLoading } from "../../components/ui";
import { BarGroup, ButtonBar } from "../../components/ui/ButtonBar";
import { usePhone } from "../../hooks/useSmallPhone";

import { AWAY_LABEL, schoolWeekDate, teacherAway } from "../../../api/_lib/teacherAway.js";
import { useSchoolLeave } from "../leave/useSchoolLeave";
import { dayBefore, longDay, shortDay } from "../../../api/_lib/timetableChangeDates.js";
import { PublishedChangeDrawer } from "./PublishedChangeDrawer";
import { PlannedChangeDrawer } from "./PlannedChangeDrawer";
import type { ChangeResult } from "./timetableChangeClient";

type View = "class" | "teacher" | "day";
type GenerationMode = "incremental" | "full";
const viewLabels: Record<View, string> = { class: "Par classe", teacher: "Par enseignant", day: "Par jour" };
const solver = new DeterministicTimetableSolver();

// Les 4 étapes : même largeur, même hauteur ; un bouton qui ne peut pas encore servir reste à sa place, grisé.
const stepButton = "min-w-0 justify-center whitespace-nowrap px-1 disabled:cursor-not-allowed disabled:opacity-50";

/** Lot 4 : version affichée ; un horaire CTEB + Secondaire réunit ses deux documents (memberIds). */
type ShownTimetable = Timetable & { memberIds?: string[] };
/** Périmètre d'une version : groupe, section, ou "" pour toute l'école. */
const versionScope = (item: Timetable) => timetableGroup(item) ?? timetableSection(item) ?? "";
const versionScopeText = (item: Timetable) => { const scope = versionScope(item); return scope === CTEB_SECONDAIRE ? " · CTEB + Secondaire" : scope ? ` · Section ${scope}` : ""; };

/** Lot 4 : les deux documents d'une même version du groupe, montrés comme UNE version. */
function mergeGroupVersion(members: readonly Timetable[]): ShownTimetable {
  const blocks = new Map(members.flatMap((item) => item.hourPlan?.blocks ?? []).map((block) => [block.id, block]));
  const free = members.flatMap((item) => item.hourPlan?.free ?? []);
  const hasPlan = members.some((item) => item.hourPlan);
  return { ...members[0], activeDraft: members.every((item) => item.activeDraft), activePublished: members.every((item) => item.activePublished === true),
    memberIds: members.map((item) => item.id), ...(hasPlan ? { hourPlan: { blocks: [...blocks.values()], free } } : {}) };
}

const STATUSES = { DRAFT: "Brouillon", VALID: "Validé", PUBLISHED: "Publié" };
/** F1 : un changement prévu n'est ni un brouillon ni un horaire à publier. */
const statusText = (item: Timetable) => item.changeState === "scheduled" ? `Prévu à partir du ${shortDay(item.effectiveFrom ?? "")}` : item.changeState === "cancelled" ? "Changement annulé" : STATUSES[item.status];

/** Dit avec des mots simples quelle version est affichée. */
function shownVersionText(current: Timetable, versions: readonly Timetable[]) {
  if (current.changeState === "scheduled") return `Vous voyez l’horaire prévu à partir du ${longDay(current.effectiveFrom ?? "")}. Jusque-là, l’horaire publié reste le vrai.`;
  if (current.changeState === "cancelled") return "Vous voyez un changement annulé : il ne sert pas.";
  const newest = versions.filter((item) => item.status === current.status && versionScope(item) === versionScope(current)).every((item) => item.version <= current.version);
  if (current.status === "DRAFT") return newest ? "Vous voyez le brouillon le plus récent." : "Vous voyez un ancien brouillon.";
  if (current.status === "VALID") return newest ? "Vous voyez l’horaire validé le plus récent." : "Vous voyez un ancien horaire validé.";
  return current.activePublished ? "Vous voyez l’horaire publié." : "Vous voyez un ancien horaire publié.";
}

/** Heures à écrire pour cette version ; un changement prévu montre ses nouvelles heures de périodes. */
function shownHours(periods: SchedulePeriod[], timetable: ShownTimetable | undefined) {
  return timetable?.changeState === "scheduled" ? periods.map((item) => ({ ...item, ...timetable.plannedHours?.[item.id] })) : periodsForTimetable(periods, timetable);
}

/** « Non » et « Oui, remplacer » : moins de marge autour du texte, pour garder deux largeurs égales dès 320 px. */
const EVEN_ROOM = { "--bar-room": "-0.375rem" } as CSSProperties;

/** Les deux façons de mettre l'horaire à jour. Au téléphone, l'explication s'écrit au-dessus de la rangée de boutons. */
const UPDATE_CHOICES = [
  { title: "Conserver l’horaire existant et intégrer uniquement les changements", detail: "Les séances existantes encore valides resteront à leur place." },
  { title: "Régénérer entièrement l’horaire", detail: "Les anciennes séances pourront être déplacées pour recalculer l’ensemble de l’horaire." },
];

export function StudySchedulesModule({ user, school, year, data, refreshToken = 0, onOpenPeriods }: { user: AppUser; school: School; year: SchoolYear; data: ReturnType<typeof useStudyData>; refreshToken?: number; onOpenPeriods?: () => void }) {
  const phone = usePhone();
  const [view, setView] = useState<View>("class");
  const [selected, setSelected] = useState("");
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmValidate, setConfirmValidate] = useState(false);
  const operationPending = useRef(false);
  // Heures réservées (14/12/2026) : lues par le serveur ; ce compte ne reçoit que celles de ses sections et de toute l'école.
  const schoolLeave = useSchoolLeave(school.id, { refreshToken }).view;
  const hourBlocks = useHourBlocks({ schoolId: school.id, schoolYearId: year.id, userId: user.id, refreshToken });
  const [blocksOpen, setBlocksOpen] = useState(false);
  // Place des heures libres (15/12/2026) : résumé avant de générer, choix de la place, et message si une heure libre est placée autrement.
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [placementOpen, setPlacementOpen] = useState<{ section?: SchoolSection }>();
  // F1 : fenêtre « Modifier l'horaire publié », avec les cours de l'horaire publié ou d'une ancienne version à reprendre.
  const [changing, setChanging] = useState<{ base: Timetable[]; source?: { version: number; ids: string[] } }>();
  const [plannedOpen, setPlannedOpen] = useState(false);
  const [placementNotice, setPlacementNotice] = useState<{ title: string; detail: string }>();
  // Lot R5 : un compte qui agit pour toute l'école garde l'horaire de toute l'école ;
  // un compte limité à des sections construit l'horaire de chacune de ses sections.
  const [scopeChoice, setScopeChoice] = useState<string>();
  // Règle unique des sections (fonction commune R4). 17/12/2026 : Directeur des études et Préfet d'études
  // de la section préparent tous les deux l'horaire (plus de responsable désigné).
  const authority = resolveSectionAuthority(user, school);
  // Lot 4 : CTEB et Secondaire forment UN SEUL choix « CTEB + Secondaire ».
  const scopeChoices: Array<TimetableScope | ""> = authority.wholeSchool
    ? (data.timetables.some((item) => timetableSection(item)) ? ["", ...timetableScopes(authority.schoolSections)] : [""])
    : authority.sections.length ? timetableScopes(authority.sections) : [""];
  const scopeValue = scopeChoices.find((item) => item === scopeChoice) ?? scopeChoices[0] ?? "";
  const activeScope: TimetableScope | undefined = scopeValue || undefined;
  const activeSections = useMemo(() => scopeSections(activeScope), [activeScope]);
  const isGroup = activeScope === CTEB_SECONDAIRE;
  /** Une seule section (Maternelle, Primaire) : comme avant. */
  const activeSection: SchoolSection | undefined = activeSections.length === 1 ? activeSections[0] : undefined;
  const scopeLabel = activeScope ? timetableScopeLabel(activeScope) : undefined;
  // Lot 4 : préparer le groupe exige les DEUX sections (mêmes droits que les règles de la base et le serveur) ; jamais un droit en plus.
  const canPrepare = !isGroup || canManageSections(authority, activeSections);
  const selectionKey = `acadea:schedule:${user.id}:${school.id}:${year.id}${activeScope ? `:${activeScope}` : ""}`;
  const [selection, setSelection] = useState(() => ({ key: selectionKey, id: typeof sessionStorage === "undefined" ? "" : sessionStorage.getItem(selectionKey) ?? "" }));
  function selectVersion(id: string) { if (typeof sessionStorage !== "undefined") sessionStorage.setItem(selectionKey, id); setSelection({ key: selectionKey, id }); }
  const [updateChoiceOpen, setUpdateChoiceOpen] = useState(false);
  const [lastGeneratedFingerprint, setLastGeneratedFingerprint] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [report, setReport] = useState<ReturnType<typeof validateTimetable>>();
  const [reportStamp, setReportStamp] = useState("");
  // Section : ses versions, puis celles de toute l'école en lecture seule (affichées en attendant la sienne).
  // Lot 4 : groupe : ses versions (deux documents réunis), les anciens horaires CTEB ou Secondaire seuls (lecture seule), puis toute l'école.
  const ordered = useMemo<ShownTimetable[]>(() => {
    const own = data.timetables.filter((item) => { const section = timetableSection(item); return !section || activeSections.includes(section); });
    const shown: ShownTimetable[] = isGroup ? own.flatMap((item) => {
      if (!timetableGroup(item)) return [item];
      const members = groupMembers(own, item);
      // Un groupe incomplet n'est jamais montré comme un horaire.
      return members.length === activeSections.length && members[0].id === item.id ? [mergeGroupVersion(members)] : [];
    }) : own;
    return shown.sort((a, b) => b.version - a.version);
  }, [activeSections, isGroup, data.timetables]);
  const inScope = (item: ShownTimetable) => isGroup ? Boolean(item.memberIds) : timetableInScope(item, activeSection);
  const selectedId = selection.key === selectionKey ? selection.id : typeof sessionStorage === "undefined" ? "" : sessionStorage.getItem(selectionKey);
  const current: ShownTimetable | undefined = ordered.find((item) => item.id === selectedId) ?? (activeScope ? currentStudyTimetable(ordered.filter(inScope)) ?? (isGroup ? currentStudyTimetable(ordered.filter((item) => timetableSection(item))) : undefined) ?? currentStudyTimetable(ordered.filter((item) => !timetableSection(item))) : currentStudyTimetable(ordered));
  const currentInScope = Boolean(current && inScope(current));
  // Lot 4 : le message orange « toute l'école en attendant » ne sert plus pour le groupe dès qu'un horaire CTEB ou Secondaire existe.
  const groupHasOwnTimetable = isGroup && data.timetables.some((item) => { const section = timetableSection(item); return Boolean(section && activeSections.includes(section)); });
  const memberKey = (current?.memberIds ?? (current ? [current.id] : [])).join("|");
  const entries = useMemo(() => { const ids = memberKey ? memberKey.split("|") : []; return data.timetableEntries.filter((item) => ids.includes(item.scheduleId)); }, [memberKey, data.timetableEntries]);
  const personnel = getActiveSchedulePersonnel(data.teachers, data.assignments);
  const logicalClasses = logicalStudyClasses(data.classes, data.sourceClasses);
  // 11/12/2026 : compte limité à ses sections : l'affichage et le PDF ne montrent que les créneaux de ses classes.
  const visibleScheduleClassIds = new Set([...data.classes, ...logicalClasses].map((item) => item.id));
  const scheduleClasses = [...new Map([...data.sourceClasses, ...data.classes, ...logicalClasses].map((item) => [item.id, item])).values()];
  // F3 : périodes chargées, puis les nouvelles heures en attente, qui valent pour l’horaire en préparation.
  const problem = { ...withBlocks({ schoolId: school.id, schoolYearId: year.id, teachers: personnel.teachers, subjects: data.subjects, classes: classesWithSectionSchoolDays(scheduleClasses, data.attendanceSettings), assignments: personnel.assignments, availabilities: data.availabilities, periods: data.periods, rooms: data.rooms, days: resolveAllAttendanceSchoolDays(data.attendanceSettings), maxSameAssignmentPeriodsPerDay: 2 }, hourBlocks.blocks), periods: periodsForDraft(data.periods, scheduleClasses, activeSections) };
  const problemRef = useRef(problem);
  problemRef.current = problem;
  const sectionContext = activeSections.length ? sectionTimetableProblem({ problem, section: activeSections, timetables: data.timetables, entries: data.timetableEntries, classes: problem.classes ?? [] }) : undefined;
  const scheduleProblem = sectionContext?.problem ?? problem;
  const checkTimetable = (items: typeof entries) => sectionContext ? validateSectionTimetable(scheduleProblem, items, sectionContext.foreignEntries) : validateTimetable(problem, items);
  const sourceFingerprint = timetableSourceFingerprint(scheduleProblem);
  const ready = hourBlocks.ready && data.generationReady && data.schedulesReady && data.workflowReady && !data.error;
  const currentStamp = JSON.stringify(sectionContext ? [current?.id, current?.updatedAt, scheduleProblem, entries, sectionContext.foreignEntries] : [current?.id, current?.updatedAt, problem, entries]);
  const reportFresh = Boolean(report && reportStamp === currentStamp && ready);
  const scheduleIsFresh = Boolean(current && (!scheduleIsStale(current, scheduleProblem) || lastGeneratedFingerprint === sourceFingerprint));
  // F3 : chaque horaire s'affiche (écran et PDF) avec ses heures à lui, même après un changement d'heure.
  const shownPeriods = shownHours(data.periods, current);
  // F1 : « Modifier » seulement sur l'horaire publié actif de ce périmètre ; « Reprendre » sur une ancienne version publiée.
  const published = ordered.find((item) => inScope(item) && item.status === "PUBLISHED" && item.activePublished);
  const publishedIds = published ? published.memberIds ?? [published.id] : [];
  const publishedBase = data.timetables.filter((item) => publishedIds.includes(item.id));
  // Pacifique, 30/12/2026 : l'écran dit quel horaire l'école suit, et ce que « Publier » remplace. Rien tant que les horaires se chargent.
  const followed = data.schedulesReady && !data.error ? publishedNow(data.timetables, activeScope) : [];
  // Toute l'école : si des sections ont leur propre horaire publié, chacune modifie le sien.
  const ownPublication = Boolean(activeScope) || !data.timetables.some((item) => timetableSection(item) && item.activePublished);
  const canModify = Boolean(published && canPrepare && ownPublication && ready && schoolLeave && !busy);
  const plannedChange = published?.nextChange;
  const plannedVersions = plannedChange ? data.timetables.filter((item) => item.changeId === plannedChange.changeId) : [];
  const restorable = Boolean(current && published && currentInScope && current.id !== published.id && current.status === "PUBLISHED" && !current.activePublished);
  const entriesOf = (ids: readonly string[]) => data.timetableEntries.filter((item) => ids.includes(item.scheduleId));
  const filtered = sortTimetableEntriesForDisplay(entries.filter((item) => !data.sectionScope?.length || visibleScheduleClassIds.has(item.classId)).filter((item) => view === "day" ? (!selected || item.dayOfWeek === selected) : view === "class" ? (!selected || (() => { const assignment = personnel.assignments.find((candidate) => candidate.id === item.assignmentId); const schoolClass = data.classes.find((candidate) => candidate.id === selected); const source = item.courseScope ? item : assignment; return Boolean(source && schoolClass && assignmentAppliesToClass(source, schoolClass, scheduleClasses)); })()) : (!selected || item.teacherId === selected)), shownPeriods);
  // Copie figée avec l'horaire : absente des anciens horaires, qui s'affichent comme avant.
  const hourPlan = current?.hourPlan;
  const hourRows = scheduleHourRows({ plan: hourPlan, timetableSection: current && !current.memberIds ? timetableSection(current) : undefined, classes: problem.classes ?? [], periods: shownPeriods, entries, view, selected, sectionScope: data.sectionScope, visibleClassIds: visibleScheduleClassIds });
  const periodTimes = new Map(shownPeriods.map((item) => [item.id, item]));
  // Horaire publié seulement : « Enseignant en congé » ou « Enseignant indisponible » à la date de ce cours, cette semaine.
  const absenceOf = (entry: { teacherId: string; dayOfWeek: StudyDay; periodId: string }) => {
    const reason = current?.activePublished && schoolLeave ? teacherAway(schoolLeave.leaves, data.teachers.find((item) => item.id === entry.teacherId)?.userId, schoolWeekDate(schoolLeave.today, entry.dayOfWeek), periodTimes.get(entry.periodId)) : "";
    return reason ? AWAY_LABEL[reason] : "";
  };
  const displayRows = [...filtered.map((entry) => ({ kind: "course" as const, dayOfWeek: entry.dayOfWeek, startTime: periodTimes.get(entry.periodId)?.startTime, entry })), ...hourRows]
    .map((row, index) => ({ row, index })).sort((left, right) => hourRows.length ? compareScheduleHours(left.row, right.row) || left.index - right.index : left.index - right.index).map(({ row }) => row);
  const gridCells: TimetableGridCell[] = hourPlan && view === "class" && selected ? displayRows.flatMap((row): TimetableGridCell[] => {
    if (row.kind !== "course") return [{ kind: row.kind, dayOfWeek: row.dayOfWeek, startTime: row.startTime, endTime: row.endTime, title: row.label, subtitle: "" }];
    const period = periodTimes.get(row.entry.periodId);
    return period ? [{ kind: "course", dayOfWeek: row.entry.dayOfWeek, startTime: period.startTime, endTime: period.endTime,
      title: data.subjects.find((item) => item.id === row.entry.subjectId)?.name ?? "—", subtitle: data.teachers.find((item) => item.id === row.entry.teacherId)?.fullName ?? "—", absence: absenceOf(row.entry) }] : [];
  }) : [];
  const choices = view === "class" ? data.classes : data.teachers;
  const selectedLabel = view === "day" ? (selected ? studyDayLabel(selected) : undefined) : selected ? choices.find((item) => item.id === selected) : undefined;
  const selectedLabelText = typeof selectedLabel === "string" ? selectedLabel : selectedLabel ? ("fullName" in selectedLabel ? selectedLabel.fullName : selectedLabel.name) : "Tous";

  async function generate(mode: GenerationMode) {
    if (operationPending.current) return;
    operationPending.current = true; setBusy(true); setFeedback(""); setPlacementNotice(undefined);
    try {
      if (!canPrepare) throw new Error("L’horaire CTEB + Secondaire se prépare par un compte qui a les deux sections.");
      if (!hourBlocks.ready) throw new Error("Les heures réservées sont encore en cours de chargement.");
      if (!data.generationReady) throw new Error("Les données pédagogiques sont encore en cours de chargement.");
      if (!personnel.assignments.length) throw new Error("Aucune affectation active.");
      if (!getActiveCoursePeriods(data.periods).length) throw new Error("Aucun créneau horaire configuré.");
      // Seule la surcharge est refusée : moins de cours que d'heures donne des heures libres (étude).
      const tooFull = classHours(scheduleProblem).filter((item) => item.missing > 0);
      if (tooFull.length) { setUpdateChoiceOpen(false); setReport(undefined); setSummaryOpen(true); return; }
      const scopedAssignmentIds = new Set(scheduleProblem.assignments.map((item) => item.id));
      const baseline = sectionContext ? entries.filter((item) => scopedAssignmentIds.has(item.assignmentId)) : entries;
      const fixedEntries = mode === "incremental" ? prepareIncrementalFixedEntries(scheduleProblem, baseline) : undefined;
      // La place choisie est une préférence : si le moteur n'y arrive pas avec elle, il recommence sans elle.
      const solveOptions = { timeoutMs: 5000, maxBranches: 100000, baselineEntries: mode === "incremental" ? baseline : undefined, fixedEntries };
      const preferred = solver.solve(scheduleProblem, { ...solveOptions, freeHourCost: freeHourCost(scheduleProblem, hourBlocks.placement) });
      const solved = preferred.success ? preferred : solver.solve(scheduleProblem, solveOptions);
      const result = solved.success ? { ...solved, entries: improveFreeHourPlacement(scheduleProblem, solved.entries, hourBlocks.placement, { fixedIds: new Set((fixedEntries ?? []).map((item) => item.id)), check: (items) => checkTimetable(items).valid }) } : solved;
      if (!result.success) throw new Error(mode === "incremental" ? "Les nouveaux changements ne peuvent pas être intégrés sans déplacer certaines séances existantes. Vous pouvez régénérer entièrement l’horaire." : `Impossible de générer l’horaire : ${result.failures.map((item) => item.reason).join(" ")}`);
      const check = checkTimetable(result.entries);
      if (!check.valid) throw new Error(check.errors.map((item) => item.message).join(" "));
      const hourPlan = timetableHourPlan(scheduleProblem, result.entries);
      const misplaced = misplacedFreeHours(scheduleProblem, result.entries, hourBlocks.placement);
      const version = Math.max(0, ...data.timetables.map((item) => item.version)) + 1;
      const metadata = { algorithm: "deterministic-backtracking" as const, exploredBranches: result.statistics.exploredBranches, durationMs: result.statistics.durationMs, maxSameAssignmentPeriodsPerDay: 2, sourceFingerprint };
      // Lot 4 : groupe : un document par section (CTEB, Secondaire), chacun avec ses créneaux et ses heures, activés ensemble.
      const created = isGroup
        ? (await saveGeneratedGroupTimetable({ user, schoolId: school.id, schoolYearId: year.id, version, existing: data.timetables, metadata,
          parts: splitEntriesBySection(result.entries, scheduleProblem.classes ?? [], activeSections).map((part) => ({ sectionId: part.section, entries: part.entries, hourPlan: timetableHourPlan(sectionScheduleProblem(scheduleProblem, part.section), part.entries) })) }))[0]
        : await saveGeneratedTimetable({ user, schoolId: school.id, schoolYearId: year.id, version, entries: result.entries, existing: activeSection ? data.timetables : ordered, ...(activeSection ? { sectionId: activeSection } : {}), hourPlan, metadata });
      selectVersion(created.id); setLastGeneratedFingerprint(sourceFingerprint); setUpdateChoiceOpen(false); setReport(undefined); setFeedback([`Brouillon version ${version} généré.`, `${countLabel(result.entries.length, "cours placé", "cours placés")}, ${countLabel(hourPlan.free.length, "heure libre", "heures libres")}.`, hourPlan.blocks.length ? "Aucun cours n’est placé sur les heures réservées." : ""].filter(Boolean).join(" "));
      setPlacementNotice(misplacedMessage(misplaced, (id) => data.teachers.find((item) => item.id === id)?.fullName ?? "un enseignant", new Set(misplaced.map((item) => item.classId)).size === 1));
    } catch (cause) { setFeedback(userFacingError(cause, "Génération impossible.")); } finally { operationPending.current = false; setBusy(false); }
  }
  function chooseGeneration(mode: GenerationMode) { setUpdateChoiceOpen(false); void generate(mode); }
  function requestGeneration() { if (current) setUpdateChoiceOpen(true); else void generate("full"); }
  function verify() {
    if (!current || !ready || operationPending.current) return;
    const nextReport = checkTimetable(entries);
    setReport(nextReport); setReportStamp(currentStamp);
    setFeedback(nextReport.valid ? "Vérification réussie pour cette version et ces sources." : `${countLabel(nextReport.errors.length, "erreur détectée", "erreurs détectées")}.`);
  }
  async function transition(publishing: boolean) {
    if (!current || !currentInScope || !canPrepare || !ready || operationPending.current || !reportFresh || !report?.valid) return;
    operationPending.current = true; setBusy(true); selectVersion(current.id);
    // Groupe : le serveur change les deux documents ensemble ; on lui envoie le premier, tel qu'enregistré.
    const schedule = data.timetables.find((item) => item.id === current.id) ?? current;
    try {
      if (publishing) await publishTimetable({ user, schedule, existing: data.timetables });
      else await validateSavedTimetable({ user, schedule });
      setFeedback(publishing ? "Horaire publié avec succès." : "Horaire validé. Cette version reste sélectionnée.");
      setConfirmPublish(false); setConfirmValidate(false); setReport(undefined);
    } catch (cause) {
      if (cause instanceof TimetableWorkflowError && cause.report) { setReport(cause.report); setReportStamp(""); }
      setFeedback(userFacingError(cause, "Opération impossible. Réessayez."));
    } finally { operationPending.current = false; setBusy(false); }
  }
  // Même contexte que le contrôle habituel, à la date de départ ; le changement que l'on remplace ne compte plus.
  const contextFor = useCallback((from: string) => {
    const others = plannedChange ? data.timetables.filter((item) => item.changeId !== plannedChange.changeId) : data.timetables;
    return activeSections.length ? sectionTimetableProblem({ problem: problemRef.current, section: activeSections, timetables: others, entries: data.timetableEntries, classes: problemRef.current.classes ?? [], from }) : { problem: problemRef.current, foreignEntries: [] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceFingerprint, activeSections, data.timetables, data.timetableEntries, plannedChange?.changeId]);
  /** Annuler ou reporter le changement prévu : même contrôle que le serveur. */
  const waitingClash = (until?: string) => {
    if (!plannedChange) return null;
    const clash = clashesWithoutChange({ changeId: plannedChange.changeId, timetables: data.timetables, entries: data.timetableEntries, classes: scheduleClasses, periods: data.periods, until })[0];
    if (!clash) return null;
    const { entry } = clash, own = scheduleClasses.find((item) => item.id === entry.classId);
    return waitingClashText(clash, { subject: data.subjects.find((item) => item.id === entry.subjectId)?.name, className: own && operationalClassLabel(own), teacher: data.teachers.find((item) => item.id === entry.teacherId)?.fullName, room: data.rooms.find((item) => item.id === entry.roomId)?.name }, Boolean(until));
  };
  function openChange(source?: ShownTimetable) { if (!canModify) return; setFeedback(""); setPlacementNotice(undefined); setChanging({ base: publishedBase, ...(source ? { source: { version: source.version, ids: source.memberIds ?? [source.id] } } : {}) }); }
  function changePublished(result: ChangeResult, from: string) {
    const { teachers = 0, parents = 0, waiting = false } = result.notices ?? {};
    setChanging(undefined); selectVersion(published?.id ?? "");
    setFeedback(`Changement publié : le nouvel horaire commence le ${longDay(from)}. ${waiting ? "Les messages partent dans quelques minutes." : `${countLabel(teachers, "enseignant")} et ${countLabel(parents, "parent")} ont reçu un message.`}`);
  }
  async function exportPdf() { await exportFilteredStudySchedulePdf({ school, year, entries: filtered, hourRows, teachers: data.teachers, classes: scheduleClasses, assignments: personnel.assignments, subjects: data.subjects, periods: shownPeriods, rooms: data.rooms, filterLabel: `${viewLabels[view]} : ${selectedLabelText}${current?.changeState === "scheduled" ? ` · À partir du ${shortDay(current.effectiveFrom ?? "")}` : ""}` }); }

  return <section className="grid min-w-0 gap-4"><div><h1>Horaires</h1><p className="note-titre">{data.sectionScope?.length ? `Vos sections : ${data.sectionScope.join(", ")}` : "Toute l’école"}</p><p className="note-titre">{!data.schedulesReady ? <StatusLoading inline label="Chargement des horaires…" /> : current ? `Version ${current.version} · ${statusText(current)}${versionScopeText(current) || (activeScope ? " · Toute l’école" : "")}` : "Aucun horaire"}</p>{current?.status === "PUBLISHED" && current.publishedBy ? <ModifiedBy userId={current.publishedBy} schoolId={school.id} at={current.publishedAt} verb="Publié" /> : current?.status === "VALID" && current.validatedBy ? <ModifiedBy userId={current.validatedBy} schoolId={school.id} at={current.validatedAt} verb="Validé" /> : current?.status === "DRAFT" && current.createdBy ? <div className="flex min-w-0 flex-wrap items-center gap-2" data-draft-started="true"><ModifiedBy userId={current.createdBy} schoolId={school.id} at={current.createdAt} verb="Commencé" />{current.createdBy !== user.id && currentInScope && canPrepare ? <button type="button" className="secondary-button px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50" disabled={!ready || busy} onClick={verify}>Continuer</button> : null}</div> : null}</div>{scopeChoices.length > 1 ? <label className="grid gap-1 text-sm">Horaire de<select aria-label="Section de l’horaire" className="input" disabled={busy} value={scopeValue} onChange={(event) => { setScopeChoice(event.target.value); setReport(undefined); setFeedback(""); setPlacementNotice(undefined); }}>{scopeChoices.map((item) => <option key={item || "ecole"} value={item}>{item ? `Section ${timetableScopeLabel(item)}` : "Toute l’école"}</option>)}</select></label> : activeScope ? <p className="text-sm font-medium">{isGroup ? "Horaire CTEB + Secondaire" : `Horaire de la section ${scopeLabel}`}</p> : null}{activeScope && current && !currentInScope && !groupHasOwnTimetable ? <Notice tone="wait" role="status">Horaire de toute l’école, affiché en attendant l’horaire de la section {scopeLabel}. Générez l’horaire de la section pour le valider puis le publier.</Notice> : null}{isGroup && current && !currentInScope && timetableSection(current) ? <Notice tone="info" role="status">Ancien horaire de la section {timetableSection(current)} seule, en lecture seule. Générez l’horaire CTEB + Secondaire pour le valider puis le publier.</Notice> : null}{restorable && <Notice tone="info" role="status" action={<button type="button" className="secondary-button disabled:cursor-not-allowed disabled:opacity-50" disabled={!canModify} onClick={() => openChange(current)}>Reprendre cet horaire</button>}><p>Ancien horaire publié (version {current?.version}). Vous pouvez le reprendre, avec les mêmes contrôles et une nouvelle date de départ.</p></Notice>}{plannedChange && current?.id === published?.id && <Notice tone="info" role="status" action={<button type="button" className="secondary-button" onClick={() => setPlannedOpen(true)}>Voir le changement</button>}><p>Un changement est prévu à partir du {longDay(plannedChange.effectiveFrom)} (version {plannedChange.version}). Jusqu’au {longDay(dayBefore(plannedChange.effectiveFrom))}, l’horaire ci-dessous reste le vrai.</p></Notice>}{!canPrepare ? <Notice tone="info" role="status">L’horaire CTEB + Secondaire se prépare par un compte qui a les deux sections.</Notice> : null}{followed.length > 0 && <p className="text-sm font-medium" data-published-now>{publishedNowText(followed, activeScope)}</p>}<label className="grid gap-1 text-sm">Version de l’horaire<ButtonBar as="span" phoneOnly><select aria-label="Version de l’horaire" className="input" disabled={!ready || busy} value={current?.id ?? ""} onChange={(event) => selectVersion(event.target.value)}>{ordered.map((item) => <option key={item.id} value={item.id}>Version {item.version} · {statusText(item)}{versionScopeText(item) || (activeScope ? " · Toute l’école" : "")}{item.activePublished ? " · Publication active" : ""}</option>)}</select></ButtonBar>{current && <span>{shownVersionText(current, ordered)}</span>}</label>{selectedId && !ordered.some((item) => item.id === selectedId) && data.schedulesReady && <Notice tone="info" role="status">La version sélectionnée n’est plus disponible. La version de secours est affichée.</Notice>}{data.error && <Notice tone="error" role="alert">Les données pédagogiques sont indisponibles. Aucune validation ni publication n’est possible.</Notice>}{hourBlocks.error && <Notice tone="error" role="alert">{hourBlocks.error} L’horaire ne peut pas être généré pour le moment.</Notice>}<ButtonBar className="grid min-w-0 gap-4 lg:grid-cols-2 lg:gap-2"><BarGroup className={`grid min-w-0 gap-2 ${published ? "grid-cols-5" : "grid-cols-4"}`}>
    {published && <button type="button" className={`primary-button ${stepButton}`} disabled={!canModify || current?.id !== published.id} onClick={() => openChange()}>Modifier</button>}
    <button className={`primary-button ${stepButton}`} disabled={busy || !canPrepare || !data.generationReady || !hourBlocks.ready || scheduleIsFresh} onClick={() => { setFeedback(""); setPlacementNotice(undefined); setSummaryOpen(true); }}>Générer</button>
    <button className={`secondary-button ${stepButton}`} disabled={!current || busy || !ready} onClick={verify}>Vérifier</button>
    <button className={`secondary-button ${stepButton}`} disabled={!current || !currentInScope || !canPrepare || current.status !== "DRAFT" || Boolean(current.changeState) || busy || !reportFresh || !report?.valid} onClick={() => setConfirmValidate(true)}>Valider</button>
    <button className={`primary-button ${stepButton}`} disabled={!current || !currentInScope || !canPrepare || current.status !== "VALID" || Boolean(current.changeState) || busy || !reportFresh || !report?.valid} onClick={() => setConfirmPublish(true)}>Publier</button>
  </BarGroup><BarGroup className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2"><select aria-label="Mode d’affichage" className="input min-w-0 px-1.5 sm:px-3" value={view} onChange={(event) => { setView(event.target.value as View); setSelected(""); }}><option value="class">Par classe</option><option value="teacher">Par enseignant</option><option value="day">Par jour</option></select><select aria-label="Filtrer l’horaire" className="input min-w-0 px-1.5 sm:px-3" value={selected} onChange={(event) => setSelected(event.target.value)}><option value="">Tous</option>{view === "day" ? scheduleProblem.days.map((day: StudyDay) => <option key={day} value={day}>{studyDayLabel(day)}</option>) : choices.map((item) => <option key={item.id} value={item.id}>{"fullName" in item ? item.fullName : item.name}</option>)}</select><PdfButton className="pdf-export-button justify-center px-2.5 sm:px-4" disabled={!current} onClick={() => void exportPdf()} /></BarGroup></ButtonBar>{busy && !data.error && <p role="status" className="text-sm text-slate-600">Traitement…</p>}{!busy && !data.generationReady && !data.error && <LoadingSkeleton label="Chargement des données de l’horaire…" shape="line" />}{feedback && <Notice tone="info" role="status">{feedback}</Notice>}{placementNotice && <div role="status" className="grid gap-1 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><p className="font-bold">{placementNotice.title}</p><p>{placementNotice.detail}</p></div>}{report && <div className={`rounded border p-3 ${reportFresh && report.valid ? "bg-green-50" : "bg-amber-50"}`}><b>{!reportFresh ? "Rapport périmé — relancez Vérifier" : report.valid ? "Horaire vérifié sans conflit" : "Horaire invalide"}</b><p>{countLabel(report.metrics.entries, "créneau", "créneaux")} · {countLabel(report.metrics.assignments, "affectation")} · Version {current?.version}</p><ul className="grid gap-3">{report.errors.map((issue, index) => { const entry = entries.find((item) => item.id === issue.entityId); const conflicts = issue.metadata?.entries; return <li key={index}><strong>{issue.message}</strong>{Array.isArray(conflicts) ? conflicts.map((text, i) => <p key={i}>{String(text)}</p>) : entry ? <p>{scheduleEntryDescription(scheduleProblem, entry)}</p> : null}</li>; })}</ul></div>}{hourPlan && (hourPlan.blocks.length > 0 || hourPlan.free.length > 0) && <TimetableLegend free={hourPlan.free.length > 0} />}{gridCells.length > 0 ? <TimetableWeekGrid cells={gridCells} days={problem.days.filter((day) => gridCells.some((cell) => cell.dayOfWeek === day))} label={`Horaire de ${selectedLabelText}`} /> : <ReliefTable simple><div className="overflow-x-auto rounded border bg-white"><table className="w-full min-w-[680px] text-sm"><thead><tr>{["Jour", "Période", "Classe", "Enseignant", "Matière"].map((label) => <th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{displayRows.map((row, index) => { if (row.kind !== "course") return <tr key={`${row.kind}-${index}`} className={`border-t ${row.kind === "blocked" ? "horaire-bloquee" : "horaire-libre"}`}><td className="p-3">{studyDayLabel(row.dayOfWeek)}</td><td className="p-3">{row.periodLabel}</td><td className="p-3">{row.classLabel}</td><td className="p-3">—</td><td className="p-3 font-bold">{row.label}{row.kind === "blocked" && <span className="block text-xs font-normal">Heure réservée</span>}</td></tr>; const item = row.entry; const assignment = personnel.assignments.find((candidate) => candidate.id === item.assignmentId); const { name: className, scope } = scheduleClassPresentation(item, assignment, scheduleClasses, school.schoolOptions); return <tr key={item.id} className="border-t"><td className="p-3">{studyDayLabel(item.dayOfWeek)}</td><td className="p-3">{schedulePeriodLabel(item.periodId, data.periods)}</td><td className="p-3">{className}{scope ? <span className="block text-xs text-slate-500">{scope}</span> : null}</td><td className="p-3">{data.teachers.find((entry) => entry.id === item.teacherId)?.fullName ?? "—"}{absenceOf(item) && <AbsenceTag text={absenceOf(item)} />}</td><td className="p-3">{data.subjects.find((entry) => entry.id === item.subjectId)?.name ?? "—"}</td></tr>;})}{data.schedulesReady && displayRows.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-500">Aucune entrée d’horaire pour cette sélection.</td></tr>}</tbody></table></div></ReliefTable>}{changing && schoolLeave && <PublishedChangeDrawer base={changing.base} source={changing.source} baseEntries={entriesOf(changing.base.map((item) => item.id))} sourceEntries={entriesOf(changing.source?.ids ?? changing.base.map((item) => item.id))} basePeriods={periodsForTimetable(data.periods, published)}
    contextFor={contextFor} timetables={data.timetables} sourceFingerprint={sourceFingerprint} classes={data.classes.filter((item) => scheduleProblem.classes?.some((other) => other.id === item.id))} scheduleClasses={scheduleClasses} teachers={data.teachers} sections={activeSections.length ? activeSections : authority.schoolSections} leave={schoolLeave} placement={hourBlocks.placement} postponeError={waitingClash} yearEnd={year.endsAt} onClose={() => setChanging(undefined)} onPublished={changePublished} />}{plannedOpen && published && plannedChange && <PlannedChangeDrawer base={published} planned={plannedVersions} scope={activeScope ? timetableScopeLabel(activeScope) : "Toute l’école"} baseEntries={entriesOf(publishedIds)} entries={entriesOf(plannedChange.scheduleIds)} basePeriods={periodsForTimetable(data.periods, published)} periods={shownHours(data.periods, plannedVersions[0])} canCancel={canPrepare} cancelError={waitingClash()} onClose={() => setPlannedOpen(false)} onCancelled={() => { setPlannedOpen(false); setFeedback("Changement annulé. L’horaire publié reste en place, et les personnes prévenues reçoivent un message."); }} />}{blocksOpen && <BlockedHoursDrawer schoolId={school.id} schoolYearId={year.id} blocks={hourBlocks.blocks} onBlocks={(blocks) => hourBlocks.setBlocks(blocks)} authority={authority} periods={problem.periods} classes={scheduleClasses} days={problem.days} onClose={() => setBlocksOpen(false)} />}{summaryOpen && <GenerationSummaryDrawer rows={classHours(scheduleProblem)} focusClassId={view === "class" ? selected : undefined} detail={(classId) => classWeekDetail(scheduleProblem, classId)} section={activeSection} scopeLabel={isGroup ? "CTEB + Secondaire" : undefined} placement={hourBlocks.placement}
    canChangePlacement={hourBlocks.placement.canManageSchool || hourBlocks.placement.manageableSections.length > 0}
    onGenerate={() => { setSummaryOpen(false); requestGeneration(); }} onChangePlacement={(section) => { setSummaryOpen(false); setPlacementOpen({ section }); }}
    onOpenBlocks={() => { setSummaryOpen(false); setBlocksOpen(true); }} onOpenPeriods={onOpenPeriods ? () => { setSummaryOpen(false); onOpenPeriods(); } : undefined} onClose={() => setSummaryOpen(false)} />}{placementOpen && <FreeHourPlacementDrawer schoolId={school.id} schoolYearId={year.id} placement={hourBlocks.placement} initialSection={placementOpen.section}
    onSaved={(placement) => { hourBlocks.setPlacement(placement); setPlacementOpen(undefined); setSummaryOpen(true); }} onClose={() => { setPlacementOpen(undefined); setSummaryOpen(true); }} />}{updateChoiceOpen && <AdminDrawer title="Mettre à jour l’horaire" closeLabel="Fermer" onClose={() => !busy && setUpdateChoiceOpen(false)}><p>Des modifications pédagogiques ont été détectées depuis la dernière génération. Comment souhaitez-vous mettre à jour l’horaire ?</p>{phone && UPDATE_CHOICES.map(({ title, detail }) => <p key={title} className="text-sm"><strong>{title}</strong> : {detail}</p>)}<ButtonBar phoneOnly><button type="button" className="secondary-button grid w-full justify-start text-left" disabled={busy} onClick={() => chooseGeneration("incremental")}><strong>{UPDATE_CHOICES[0].title}</strong>{!phone && <span className="text-xs font-normal">{UPDATE_CHOICES[0].detail}</span>}</button><button type="button" className="secondary-button grid w-full justify-start text-left" disabled={busy} onClick={() => chooseGeneration("full")}><strong>{UPDATE_CHOICES[1].title}</strong>{!phone && <span className="text-xs font-normal">{UPDATE_CHOICES[1].detail}</span>}</button><button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={() => setUpdateChoiceOpen(false)}>Annuler</button></ButtonBar></AdminDrawer>}{confirmValidate && <AdminDrawer title="Valider cet horaire&nbsp;?" closeLabel="Fermer" onClose={() => !busy && setConfirmValidate(false)}><p>Le serveur vérifiera à nouveau toutes les sources. La version {current?.version} sera validée, sans être publiée.</p><ButtonBar phoneOnly><button className="secondary-button" disabled={busy} onClick={() => setConfirmValidate(false)}>Annuler</button><button className="primary-button" disabled={busy || !ready || !reportFresh} onClick={() => void transition(false)}>Confirmer la validation</button></ButtonBar></AdminDrawer>}{confirmPublish && <AdminDrawer title="Publier cet horaire&nbsp;?" closeLabel="Fermer" onClose={() => !busy && setConfirmPublish(false)}>{current && followed.length > 0 && <p className="font-semibold" data-publish-replaces>{replacementText(followed, current.version, activeScope)}</p>}<p>{followed.length > 0 ? activeScope ? "Les autres sections gardent leur horaire publié." : "Rien n’est effacé : ce qui est remplacé reste dans la liste des versions." : activeScope ? `Cette version deviendra l’horaire actif ${isGroup ? "de CTEB + Secondaire" : `de la section ${scopeLabel}`}. Les autres sections gardent leur horaire publié.` : data.timetables.some((item) => timetableSection(item) && item.activePublished) ? "Cette version deviendra l’horaire actif de toute l’école et remplacera aussi les horaires publiés des sections." : "Cette version deviendra l’horaire actif visible par les utilisateurs autorisés."}</p><ButtonBar className="grid grid-cols-2 gap-2"><button className="secondary-button justify-center" style={EVEN_ROOM} disabled={busy} onClick={() => setConfirmPublish(false)}>{followed.length ? "Non" : "Annuler"}</button><button className="primary-button justify-center" style={EVEN_ROOM} disabled={busy} onClick={() => void transition(true)}><ButtonLoading busy={busy} label="Publication de l'horaire…" shortLabel="Publication…">{followed.length ? "Oui, remplacer" : "Publier"}</ButtonLoading></button></ButtonBar></AdminDrawer>}</section>;
}
