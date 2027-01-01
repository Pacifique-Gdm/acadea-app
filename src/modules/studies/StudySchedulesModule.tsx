import { countLabel } from "../../utils/plural";
import { PdfButton } from "../../components/ui/PdfButton";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check } from "lucide-react";
import { AdminDrawer } from "../../components/ui";
import type { AppUser, School, SchoolYear } from "../../types";
import { exportFilteredStudySchedulePdf } from "./studySchedulePdf";
import { getActiveSchedulePersonnel } from "./studyPersonnel";
import { getActiveCoursePeriods, schedulePeriodLabel, sortTimetableEntriesForDisplay, studyDayLabel } from "./studySchedule";
import { resolveAllAttendanceSchoolDays } from "../../utils/attendance";
import { classesWithSectionSchoolDays, operationalClassLabel } from "./studyScope";
import { DeterministicTimetableSolver, generationTimeLimit } from "./timetableSolver";
import { publishTimetable, saveGeneratedGroupTimetable, saveGeneratedTimetable, revalidateSavedTimetable, validateSavedTimetable } from "./studyService";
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
import { ButtonBar } from "../../components/ui/ButtonBar";
import { usePhone } from "../../hooks/useSmallPhone";

import { AWAY_LABEL, schoolWeekDate, teacherAway } from "../../../api/_lib/teacherAway.js";
import { useSchoolLeave } from "../leave/useSchoolLeave";
import { dayBefore, longDay, shortDay } from "../../../api/_lib/timetableChangeDates.js";
import { PublishedChangeDrawer } from "./PublishedChangeDrawer";
import { PlannedChangeDrawer } from "./PlannedChangeDrawer";
import { PublishAtDateDrawer } from "./PublishAtDateDrawer";
import { DrawerTabs } from "../../components/ui/DrawerTabs";
import { daysText, followedDays, historyOf, memberIdsOf, preparationOf, previousOf, startOf, type ScheduleTab } from "./scheduleTabs";
import type { ChangeResult } from "./timetableChangeClient";

type View = "class" | "teacher" | "day";
type GenerationMode = "incremental" | "full";
const viewLabels: Record<View, string> = { class: "Par classe", teacher: "Par enseignant", day: "Par jour" };
const solver = new DeterministicTimetableSolver();

// Les 4 étapes : même largeur, même hauteur ; un bouton qui ne peut pas encore servir reste à sa place, grisé.
const stepButton = "min-w-0 justify-center whitespace-nowrap px-1 disabled:cursor-not-allowed disabled:opacity-50";

/** Lot 4 : version affichée ; un horaire CTEB + Secondaire réunit ses deux documents (memberIds). */
type ShownTimetable = Timetable & { memberIds?: string[] };

/** Lot 4 : les deux documents d'une même version du groupe, montrés comme UNE version. */
function mergeGroupVersion(members: readonly Timetable[]): ShownTimetable {
  const blocks = new Map(members.flatMap((item) => item.hourPlan?.blocks ?? []).map((block) => [block.id, block]));
  const free = members.flatMap((item) => item.hourPlan?.free ?? []);
  const hasPlan = members.some((item) => item.hourPlan);
  return { ...members[0], activeDraft: members.every((item) => item.activeDraft), activePublished: members.every((item) => item.activePublished === true),
    memberIds: members.map((item) => item.id), ...(hasPlan ? { hourPlan: { blocks: [...blocks.values()], free } } : {}) };
}

const TABS: { key: ScheduleTab; label: string }[] = [{ key: "cours", label: "En cours" }, { key: "preparation", label: "En préparation" }, { key: "historique", label: "Historique" }];
const PILLS = { ancien: "bg-green-100 text-green-900", utilise: "bg-green-100 text-green-900", annule: "bg-slate-200 text-slate-700", valide: "bg-blue-100 text-blue-900", brouillon: "bg-slate-200 text-slate-700" };
const card = "grid min-w-0 content-start gap-3 rounded border border-slate-200 bg-white p-3";

/** Une des quatre étapes de la préparation. Orange (« redo ») : à refaire, des données ont changé ou un conflit bloque. */
function Step({ number, title, detail, state, children }: { number: number; title: string; detail: ReactNode; state: "done" | "now" | "later" | "redo"; children: ReactNode }) {
  return <li className={`grid min-w-0 grid-cols-[1.875rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded border bg-white p-3 xl:grid-cols-[1.875rem_minmax(0,1fr)] ${state === "now" ? "border-ink ring-1 ring-ink" : state === "redo" ? "border-amber-600 ring-1 ring-amber-600" : "border-slate-200"}`} data-step={state} aria-current={state === "now" ? "step" : undefined}>
    <span aria-hidden="true" className={`grid h-[1.875rem] w-[1.875rem] place-items-center rounded-full text-sm font-bold ${state === "done" ? "bg-green-700 text-white" : state === "now" ? "bg-ink text-white" : state === "redo" ? "bg-amber-700 text-white" : "bg-slate-200 text-slate-700"}`}>{state === "done" ? <Check className="h-4 w-4" /> : state === "redo" ? "!" : number}</span>
    <div className="min-w-0"><h3>{title}</h3><div className="note-titre">{detail}</div></div><div className="grid xl:col-span-2">{children}</div></li>;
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
  // Sans choix, la première classe : la semaine se lit tout de suite. "" = toutes.
  const [picked, setSelected] = useState<string>();
  const [tab, setTab] = useState<ScheduleTab>("cours");
  const [livingId, setLivingId] = useState(""), [oldId, setOldId] = useState("");
  const [showPlanned, setShowPlanned] = useState(false);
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
  // 31/12/2026 : publier un horaire préparé, ou revenir à un ancien, à une date.
  const [dating, setDating] = useState<{ kind: "publier" | "revenir"; source: ShownTimetable }>();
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
  const [updateChoiceOpen, setUpdateChoiceOpen] = useState(false);
  const [lastGeneratedFingerprint, setLastGeneratedFingerprint] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [report, setReport] = useState<ReturnType<typeof validateTimetable>>();
  const [reportStamp, setReportStamp] = useState("");
  /** Horaire que le serveur vient de refuser : ses données ont changé depuis « Valider ». */
  const [refused, setRefused] = useState("");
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
  const own = ordered.filter(inScope), timeZone = school.timeZone;
  const published = own.find((item) => item.status === "PUBLISHED" && item.activePublished);
  // « En cours » : l'horaire de ce choix ; sinon ceux que ces classes suivent en attendant (CTEB ou Secondaire seuls, toute l'école).
  const waitingFor = ordered.filter((item) => item.status === "PUBLISHED" && item.activePublished).sort((left, right) => Number(!timetableSection(left)) - Number(!timetableSection(right)));
  const followedNow = published ? [published] : waitingFor;
  const living = followedNow.find((item) => item.id === livingId) ?? followedNow[0];
  const preparation = preparationOf(own, published);
  const history = historyOf(ordered, [preparation], timeZone);
  const old = history.find(({ item }) => item.id === oldId);
  const plannedItem = published?.nextChange ? own.find((item) => item.changeState === "scheduled" && item.changeId === published.nextChange?.changeId) : undefined;
  const current: ShownTimetable | undefined = tab === "preparation" ? preparation : tab === "historique" ? old?.item : showPlanned && plannedItem ? plannedItem : living;
  const currentInScope = Boolean(current && inScope(current));
  // Lot 4 : le message orange « toute l'école en attendant » ne sert plus pour le groupe dès qu'un horaire CTEB ou Secondaire existe.
  const groupHasOwnTimetable = isGroup && data.timetables.some((item) => { const section = timetableSection(item); return Boolean(section && activeSections.includes(section)); });
  const firstClass = data.classes[0]?.id ?? "";
  const selected = picked ?? (view === "class" ? firstClass : "");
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
  /** « Valider » a été fait avec les données d'aujourd'hui. Le serveur refait toujours ce contrôle avant de publier. */
  const versionStamp = `${current?.id}|${current?.updatedAt}`;
  const validatedFresh = Boolean(current?.status === "VALID" && refused !== versionStamp && (current.validationFingerprint ?? current.generationMetadata?.sourceFingerprint) === sourceFingerprint);
  // F3 : chaque horaire s'affiche (écran et PDF) avec ses heures à lui, même après un changement d'heure.
  const shownPeriods = shownHours(data.periods, current);
  // F1 : « Modifier » seulement sur l'horaire publié actif de ce périmètre ; « Reprendre » sur une ancienne version publiée.
  const publishedIds = published ? published.memberIds ?? [published.id] : [];
  const publishedBase = data.timetables.filter((item) => publishedIds.includes(item.id));
  // Pacifique, 30/12/2026 : l'écran dit quel horaire l'école suit, et ce que « Publier » remplace. Rien tant que les horaires se chargent.
  const followed = data.schedulesReady && !data.error ? publishedNow(data.timetables, activeScope) : [];
  // Toute l'école : si des sections ont leur propre horaire publié, chacune modifie le sien.
  const ownPublication = Boolean(activeScope) || !data.timetables.some((item) => timetableSection(item) && item.activePublished);
  const canModify = Boolean(published && canPrepare && ownPublication && ready && schoolLeave && !busy);
  const plannedChange = published?.nextChange;
  const plannedVersions = plannedChange ? data.timetables.filter((item) => item.changeId === plannedChange.changeId) : [];
  /** Date possible : un horaire du même choix est suivi aujourd'hui. Sinon, publication immédiate avec sa protection. */
  const datedPublication = Boolean(published && ownPublication);
  const previous = published && !plannedChange ? previousOf(own, published, timeZone) : undefined;
  const restorable = Boolean(current && published && currentInScope && canPrepare && ownPublication && current.id !== published.id && current.status === "PUBLISHED" && !current.activePublished);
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
  const selectedLabelText = typeof selectedLabel === "string" ? selectedLabel : selectedLabel ? ("fullName" in selectedLabel ? selectedLabel.fullName : operationalClassLabel(selectedLabel)) : "Tous";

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
      // Rien en préparation : on part de l'horaire en cours.
      const from = preparation ?? living, basis = from ? entriesOf(memberIdsOf(from)) : [];
      const scopedAssignmentIds = new Set(scheduleProblem.assignments.map((item) => item.id));
      const baseline = sectionContext ? basis.filter((item) => scopedAssignmentIds.has(item.assignmentId)) : basis;
      const fixedEntries = mode === "incremental" ? prepareIncrementalFixedEntries(scheduleProblem, baseline) : undefined;
      // La place choisie est une préférence : si le moteur n'y arrive pas avec elle, il recommence sans elle.
      // Le calcul occupe l'écran : on lui laisse d'abord afficher l'attente.
      await new Promise((resolve) => setTimeout(resolve, 30));
      const solveOptions = { timeoutMs: generationTimeLimit(scheduleProblem.assignments), maxBranches: 100000, baselineEntries: mode === "incremental" ? baseline : undefined, fixedEntries };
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
      if (isGroup) await saveGeneratedGroupTimetable({ user, schoolId: school.id, schoolYearId: year.id, version, existing: data.timetables, metadata,
          parts: splitEntriesBySection(result.entries, scheduleProblem.classes ?? [], activeSections).map((part) => ({ sectionId: part.section, entries: part.entries, hourPlan: timetableHourPlan(sectionScheduleProblem(scheduleProblem, part.section), part.entries) })) });
      else await saveGeneratedTimetable({ user, schoolId: school.id, schoolYearId: year.id, version, entries: result.entries, existing: activeSection ? data.timetables : ordered, ...(activeSection ? { sectionId: activeSection } : {}), hourPlan, metadata });
      setTab("preparation"); setLastGeneratedFingerprint(sourceFingerprint); setUpdateChoiceOpen(false); setReport(undefined); setFeedback(["Horaire généré. L’école ne le suit pas encore.", `${countLabel(result.entries.length, "cours placé", "cours placés")}, ${countLabel(hourPlan.free.length, "heure libre", "heures libres")}.`, hourPlan.blocks.length ? "Aucun cours n’est placé sur les heures réservées." : ""].filter(Boolean).join(" "));
      setPlacementNotice(misplacedMessage(misplaced, (id) => data.teachers.find((item) => item.id === id)?.fullName ?? "un enseignant", new Set(misplaced.map((item) => item.classId)).size === 1));
    } catch (cause) { setFeedback(userFacingError(cause, "Génération impossible.")); } finally { operationPending.current = false; setBusy(false); }
  }
  function chooseGeneration(mode: GenerationMode) { setUpdateChoiceOpen(false); void generate(mode); }
  /** Un horaire à garder existe, et des données ont changé : on demande comment mettre à jour. */
  function requestGeneration() { const from = preparation ?? living; if (from && scheduleIsStale(from, scheduleProblem)) setUpdateChoiceOpen(true); else void generate("full"); }
  function openSummary() { setFeedback(""); setPlacementNotice(undefined); setSummaryOpen(true); }
  function verify() {
    if (!current || !ready || operationPending.current) return;
    const nextReport = checkTimetable(entries);
    setReport(nextReport); setReportStamp(currentStamp);
    setFeedback(nextReport.valid ? "Vérification réussie pour cet horaire." : `${countLabel(nextReport.errors.length, "erreur détectée", "erreurs détectées")}.`);
  }
  async function transition(publishing: boolean) {
    if (!current || !currentInScope || !canPrepare || !ready || operationPending.current || !reportFresh || !report?.valid) return;
    operationPending.current = true; setBusy(true);
    // Groupe : le serveur change les deux documents ensemble ; on lui envoie le premier, tel qu'enregistré.
    const schedule = data.timetables.find((item) => item.id === current.id) ?? current;
    try {
      if (publishing) await publishTimetable({ user, schedule, existing: data.timetables });
      else if (schedule.status === "VALID") await revalidateSavedTimetable({ user, schedule, sourceFingerprint });
      else await validateSavedTimetable({ user, schedule, sourceFingerprint });
      setFeedback(publishing ? "Horaire publié avec succès." : "Horaire validé. Il reste à le publier.");
      setConfirmPublish(false); setConfirmValidate(false); setReport(undefined);
      if (publishing) setTab("cours");
    } catch (cause) {
      if (cause instanceof TimetableWorkflowError && cause.code === "stale-timetable") { setRefused(versionStamp); setConfirmPublish(false); setReport(undefined); }
      if (cause instanceof TimetableWorkflowError && cause.report) { setReport(cause.report); setReportStamp(""); }
      setFeedback(userFacingError(cause, "Opération impossible. Réessayez."));
    } finally { operationPending.current = false; setBusy(false); }
  }
  /** « Publier » : à une date si un horaire de ce choix est suivi ; sinon tout de suite, après « Vérifier ». */
  function startPublish() {
    if (!current || current.status !== "VALID" || current.changeState || !currentInScope || !canPrepare || !ready || busy || !validatedNow || !checkedNow) return;
    setFeedback("");
    if (datedPublication) { if (schoolLeave) setDating({ kind: "publier", source: current }); return; }
    if (reportFresh && report?.valid) setConfirmPublish(true);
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
  function openChange(source?: ShownTimetable) { if (!canModify) return; setFeedback(""); setPlacementNotice(undefined); setChanging({ base: publishedBase, ...(source ? { source: { version: source.version, ids: memberIdsOf(source) } } : {}) }); }
  function changePublished(result: ChangeResult, from: string) {
    const { teachers = 0, parents = 0, waiting = false } = result.notices ?? {};
    setChanging(undefined); setDating(undefined); setTab("cours"); setShowPlanned(false);
    setFeedback(`Changement publié : le nouvel horaire commence le ${longDay(from)}. ${waiting ? "Les messages partent dans quelques minutes." : `${countLabel(teachers, "enseignant")} et ${countLabel(parents, "parent")} ont reçu un message.`}`);
  }
  function openTab(next: ScheduleTab) { setTab(next); setOldId(""); setShowPlanned(false); setFeedback(""); setPlacementNotice(undefined); setReport(undefined); }
  const since = living ? startOf(living, timeZone) : "", preparedDone = current?.status === "VALID";
  // Publication immédiate : « Vérifier » reste obligatoire juste avant. À une date, la fenêtre contrôle elle-même.
  // 31/12/2026 (Pacifique) : une étape n'est verte que si les données n'ont pas changé depuis ; sinon orange, et « Publier » attend.
  const passed = Boolean(reportFresh && report?.valid), sameData = !ready || scheduleIsFresh || validatedFresh || passed;
  const validatedNow = preparedDone && (!ready || validatedFresh);
  const checkedNow = validatedNow && datedPublication && !report || passed, conflicting = Boolean(report && reportFresh && !report.valid);
  const canPublish = Boolean(current && currentInScope && canPrepare && !current.changeState && !busy && ready && validatedNow && checkedNow && (!datedPublication || schoolLeave));
  const filters = <ButtonBar className="flex min-w-0 gap-2" style={{ alignItems: "end" }}>
    <label className="grid gap-1 !justify-normal !text-left text-sm"><span aria-hidden="true">Voir l’horaire</span><select aria-label="Mode d’affichage" className="input !h-10 w-full" value={view} onChange={(event) => { setView(event.target.value as View); setSelected(undefined); }}><option value="class">Par classe</option><option value="teacher">Par enseignant</option><option value="day">Par jour</option></select></label>
    <label className="grid gap-1 !justify-normal !text-left text-sm"><span aria-hidden="true">{view === "class" ? "Classe" : view === "teacher" ? "Enseignant" : "Jour"}</span><select aria-label="Filtrer l’horaire" className="input !h-10 w-full" value={selected} onChange={(event) => setSelected(event.target.value)}><option value="">{view === "class" ? "Toutes les classes" : view === "teacher" ? "Tous les enseignants" : "Tous les jours"}</option>{view === "day" ? scheduleProblem.days.map((day: StudyDay) => <option key={day} value={day}>{studyDayLabel(day)}</option>) : choices.map((item) => <option key={item.id} value={item.id}>{"fullName" in item ? item.fullName : operationalClassLabel(item)}</option>)}</select></label>
    <PdfButton className="pdf-export-button !h-10 !grow-0 justify-center px-2.5 sm:px-4" disabled={!current} onClick={() => void exportPdf()} />
  </ButtonBar>;
  async function exportPdf() { await exportFilteredStudySchedulePdf({ school, year, entries: filtered, hourRows, teachers: data.teachers, classes: scheduleClasses, assignments: personnel.assignments, subjects: data.subjects, periods: shownPeriods, rooms: data.rooms, filterLabel: `${viewLabels[view]} : ${selectedLabelText}${current?.changeState === "scheduled" ? ` · À partir du ${shortDay(current.effectiveFrom ?? "")}` : ""}` }); }

  const body = <>{filters}
    {hourPlan && (hourPlan.blocks.length > 0 || hourPlan.free.length > 0) && <TimetableLegend free={hourPlan.free.length > 0} />}{gridCells.length > 0 ? <TimetableWeekGrid cells={gridCells} days={problem.days.filter((day) => gridCells.some((cell) => cell.dayOfWeek === day))} label={`Horaire de ${selectedLabelText}`} /> : <ReliefTable simple><div className="overflow-x-auto rounded border bg-white"><table className="w-full min-w-[680px] text-sm"><thead><tr>{["Jour", "Période", "Classe", "Enseignant", "Matière"].map((label) => <th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{displayRows.map((row, index) => { if (row.kind !== "course") return <tr key={`${row.kind}-${index}`} className={`border-t ${row.kind === "blocked" ? "horaire-bloquee" : "horaire-libre"}`}><td className="p-3">{studyDayLabel(row.dayOfWeek)}</td><td className="p-3">{row.periodLabel}</td><td className="p-3">{row.classLabel}</td><td className="p-3">—</td><td className="p-3 font-bold">{row.label}{row.kind === "blocked" && <span className="block text-xs font-normal">Heure réservée</span>}</td></tr>; const item = row.entry; const assignment = personnel.assignments.find((candidate) => candidate.id === item.assignmentId); const { name: className, scope } = scheduleClassPresentation(item, assignment, scheduleClasses, school.schoolOptions); return <tr key={item.id} className="border-t"><td className="p-3">{studyDayLabel(item.dayOfWeek)}</td><td className="p-3">{schedulePeriodLabel(item.periodId, data.periods)}</td><td className="p-3">{className}{scope ? <span className="block text-xs text-slate-500">{scope}</span> : null}</td><td className="p-3">{data.teachers.find((entry) => entry.id === item.teacherId)?.fullName ?? "—"}{absenceOf(item) && <AbsenceTag text={absenceOf(item)} />}</td><td className="p-3">{data.subjects.find((entry) => entry.id === item.subjectId)?.name ?? "—"}</td></tr>;})}{data.schedulesReady && displayRows.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-500">Aucune entrée d’horaire pour cette sélection.</td></tr>}</tbody></table></div></ReliefTable>}</>;

  return <section className="grid min-w-0 gap-4"><div><h1>Horaires</h1><p className="note-titre">{data.sectionScope?.length ? `Vos sections : ${data.sectionScope.join(", ")}` : "Toute l’école"}</p></div>
    {scopeChoices.length > 1 ? <label className="grid gap-1 text-sm">Section<select aria-label="Section de l’horaire" className="input" disabled={busy} value={scopeValue} onChange={(event) => { setScopeChoice(event.target.value); setOldId(""); setShowPlanned(false); setReport(undefined); setFeedback(""); setPlacementNotice(undefined); }}>{scopeChoices.map((item) => <option key={item || "ecole"} value={item}>{item ? `Section ${timetableScopeLabel(item)}` : "Toute l’école"}</option>)}</select></label> : activeScope ? <p className="text-sm font-medium">{isGroup ? "Horaire CTEB + Secondaire" : `Horaire de la section ${scopeLabel}`}</p> : null}
    <DrawerTabs page label="Horaires" tabs={TABS} value={tab} onChange={openTab} />
    {data.error && <Notice tone="error" role="alert">Les données pédagogiques sont indisponibles. Aucune validation ni publication n’est possible.</Notice>}{hourBlocks.error && <Notice tone="error" role="alert">{hourBlocks.error} L’horaire ne peut pas être généré pour le moment.</Notice>}
    {!data.schedulesReady && !data.error && <StatusLoading inline label="Chargement des horaires…" />}
    {feedback && <Notice tone="info" role="status">{feedback}</Notice>}
    {!canPrepare && tab === "preparation" ? <Notice tone="info" role="status">L’horaire CTEB + Secondaire se prépare par un compte qui a les deux sections.</Notice> : null}

    {tab === "cours" && data.schedulesReady && (living ? <>
      <div role="status" className="grid gap-1 rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800" data-current-timetable><h2>{since ? `Horaire en cours, depuis le ${longDay(since)}` : "Horaire en cours"}</h2><p>C’est l’horaire que les classes suivent aujourd’hui.</p>{living.publishedBy && <ModifiedBy userId={living.publishedBy} schoolId={school.id} at={living.publishedAt} verb="Publié" />}</div>
      {activeScope && !currentInScope && !groupHasOwnTimetable ? <Notice tone="wait" role="status">Horaire de toute l’école, affiché en attendant l’horaire de la section {scopeLabel}. Préparez l’horaire de la section, puis publiez-le.</Notice> : null}
      {followedNow.length > 1 && <label className="grid gap-1 text-sm">Horaire affiché<select aria-label="Horaire affiché" className="input" value={living.id} onChange={(event) => setLivingId(event.target.value)}>{followedNow.map((item) => <option key={item.id} value={item.id}>{timetableSection(item) ? `Section ${timetableSection(item)}` : "Toute l’école"}</option>)}</select></label>}
      {plannedChange && <Notice tone="info" role="status"><h3>Nouvel horaire à partir du {longDay(plannedChange.effectiveFrom)}</h3><p>{showPlanned ? "Vous voyez le nouvel horaire. L’horaire en cours" : "L’horaire ci-dessous"} sert jusqu’au {shortDay(dayBefore(plannedChange.effectiveFrom))}.</p>
        <ButtonBar className="mt-2 grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={!plannedItem} onClick={() => setShowPlanned(!showPlanned)}>{showPlanned ? "Voir l’horaire en cours" : "Voir le nouvel horaire"}</button><button type="button" className="secondary-button justify-center" onClick={() => setPlannedOpen(true)}>Annuler ce changement</button></ButtonBar></Notice>}
      {previous && canPrepare && ownPublication && <div className={card}><h3>L’ancien horaire est gardé</h3><p className="note-titre">Il a servi {daysText(followedDays(previous, own, timeZone))}.</p><button type="button" className="secondary-button justify-center disabled:cursor-not-allowed disabled:opacity-50 sm:justify-self-start" disabled={!canModify} onClick={() => { setFeedback(""); setDating({ kind: "revenir", source: previous }); }}>Revenir à l’ancien horaire</button></div>}
      <p className="note-titre">Ici, on regarde seulement. Pour changer l’horaire, ouvrez «&nbsp;En préparation&nbsp;».</p>
      {body}</>
      : data.error ? null : <Notice tone="info" role="status">{!activeScope && !ownPublication ? <p>Chaque section suit son propre horaire. Choisissez une section au-dessus.</p> : <><h2>Aucun horaire en cours</h2><p>L’école ne suit pas encore d’horaire. Ouvrez «&nbsp;En préparation&nbsp;» pour en faire un.</p></>}</Notice>)}

    {tab === "preparation" && data.schedulesReady && !data.error && <>
      {/* Pacifique, 30/12/2026 : l'écran dit quel horaire l'école suit pendant que l'on prépare le suivant. */}
      <Notice tone="wait" role="status"><h2>{current ? "Pas encore utilisé par l’école" : "Rien en préparation"}</h2>{datedPublication ? <p>{plannedChange ? `Un nouvel horaire est déjà prévu le ${longDay(plannedChange.effectiveFrom)}.` : since ? `L’école suit toujours l’horaire du ${longDay(since)}.` : "L’école suit toujours l’horaire en cours."} Il ne change pas pendant que vous préparez.</p> : followed.length > 0 ? <p data-published-now>{publishedNowText(followed, activeScope)}</p> : <p>L’école ne suit pas encore d’horaire.</p>}</Notice>
      {current ? <>
        {current.createdBy && <div className="flex min-w-0 flex-wrap items-center gap-2" data-draft-started="true"><ModifiedBy userId={current.createdBy} schoolId={school.id} at={current.createdAt} verb="Commencé" />{current.status === "DRAFT" && current.createdBy !== user.id && canPrepare && !report ? <button type="button" className="secondary-button px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50" disabled={!ready || busy} onClick={verify}>Continuer ce travail</button> : null}</div>}
        <ol className="grid min-w-0 gap-2 xl:grid-cols-4">
          <Step number={1} title="Générer" detail={!ready ? "Les cours sont placés." : scheduleIsFresh ? "Les cours sont placés. Rien n’a changé depuis." : sameData ? "Des données ont changé. Vérifié depuis : aucun conflit." : "Des données ont changé. À refaire ou à revérifier."} state={sameData ? "done" : "redo"}><button type="button" className={`secondary-button ${stepButton}`} disabled={busy || !canPrepare || !data.generationReady || !hourBlocks.ready || scheduleIsFresh} onClick={openSummary}>Refaire</button></Step>
          <Step number={2} title="Vérifier" detail={checkedNow ? "Aucun conflit trouvé." : conflicting ? "Bloqué : des conflits sont à régler." : preparedDone && !validatedNow ? "À revérifier." : "Chercher les conflits."} state={checkedNow ? "done" : conflicting || preparedDone && !validatedNow ? "redo" : "now"}><button type="button" className={`${checkedNow ? "secondary-button" : "primary-button"} ${stepButton}`} disabled={!current || busy || !ready} onClick={verify}>Vérifier</button></Step>
          <Step number={3} title="Valider" detail={validatedNow ? current.validatedBy ? <ModifiedBy userId={current.validatedBy} schoolId={school.id} at={current.validatedAt} verb="Validé" /> : "L’horaire est validé." : preparedDone ? "À valider à nouveau." : "Dire que l’horaire est prêt."} state={validatedNow ? "done" : preparedDone ? "redo" : checkedNow ? "now" : "later"}><button type="button" className={`${checkedNow && !validatedNow ? "primary-button" : "secondary-button"} ${stepButton}`} disabled={!current || !currentInScope || !canPrepare || current.status !== "DRAFT" && (!preparedDone || validatedNow) || Boolean(current.changeState) || busy || !reportFresh || !report?.valid} onClick={() => setConfirmValidate(true)}>Valider</button></Step>
          <Step number={4} title="Publier" detail={preparedDone && (conflicting || !validatedNow) ? "Bloqué : vérifiez et validez d’abord." : datedPublication ? "Choisir quand l’école le suit." : "L’école le suit tout de suite."} state={validatedNow && checkedNow ? "now" : "later"}><button type="button" className={`${validatedNow && checkedNow ? "primary-button" : "secondary-button"} ${stepButton}`} disabled={!current || !currentInScope || !canPrepare || current.status !== "VALID" || !canPublish} onClick={startPublish}>Publier</button></Step>
        </ol>
        {busy && !data.error && <p role="status" className="text-sm text-slate-600">Traitement…</p>}{!busy && !data.generationReady && !data.error && <LoadingSkeleton label="Chargement des données de l’horaire…" shape="line" />}{placementNotice && <div role="status" className="grid gap-1 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><p className="font-bold">{placementNotice.title}</p><p>{placementNotice.detail}</p></div>}
        {report && <div className={`rounded border p-3 ${reportFresh && report.valid ? "bg-green-50" : "bg-amber-50"}`}><b>{!reportFresh ? "Rapport périmé : relancez «\u00a0Vérifier\u00a0»" : report.valid ? "Horaire vérifié sans conflit" : "Horaire invalide"}</b><p>{countLabel(report.metrics.entries, "créneau", "créneaux")} · {countLabel(report.metrics.assignments, "affectation")}</p><ul className="grid gap-3">{report.errors.map((issue, index) => { const entry = entries.find((item) => item.id === issue.entityId); const conflicts = issue.metadata?.entries; return <li key={index}><strong>{issue.message}</strong>{Array.isArray(conflicts) ? conflicts.map((text, i) => <p key={i}>{String(text)}</p>) : entry ? <p>{scheduleEntryDescription(scheduleProblem, entry)}</p> : null}</li>; })}</ul></div>}
        {body}</> : canPrepare && <><h2>Que voulez-vous faire&nbsp;?</h2><div className="grid min-w-0 gap-3 lg:grid-cols-2">
          {published && <div className={card}><h3>Changer quelques cours</h3><p className="note-titre">On part de l’horaire en cours. Vous déplacez seulement les cours voulus.</p><button type="button" className="primary-button mt-auto justify-center disabled:cursor-not-allowed disabled:opacity-50" disabled={!canModify} onClick={() => openChange()}>Modifier l’horaire en cours</button></div>}
          <div className={card}><h3>{living ? "Refaire tout l’horaire" : "Faire l’horaire"}</h3><p className="note-titre">Acadéa place tous les cours, selon les attributions et les disponibilités.</p><button type="button" className="primary-button mt-auto justify-center disabled:cursor-not-allowed disabled:opacity-50" disabled={busy || !canPrepare || !data.generationReady || !hourBlocks.ready} onClick={openSummary}>Générer un horaire</button></div></div>
        {busy && !data.error && <p role="status" className="text-sm text-slate-600">Traitement…</p>}{!busy && !data.generationReady && !data.error && <LoadingSkeleton label="Chargement des données de l’horaire…" shape="line" />}{placementNotice && <div role="status" className="grid gap-1 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><p className="font-bold">{placementNotice.title}</p><p>{placementNotice.detail}</p></div>}</>}</>}

    {tab === "historique" && data.schedulesReady && !data.error && (old && current ? <>
      <button type="button" className="secondary-button w-fit" onClick={() => setOldId("")}>Retour à la liste</button>
      <Notice tone="info" role="status"><h2>{old.kind === "ancien" ? `Ancien horaire, ${daysText(followedDays(old.item, own, timeZone))}` : old.kind === "utilise" && old.title.includes("/") ? `Horaire préparé le ${old.title.toLocaleLowerCase("fr")}` : `${old.label}, ${old.title.toLocaleLowerCase("fr")}`}</h2><p>{old.kind === "ancien" ? "L’école ne suit plus cet horaire." : old.kind === "utilise" ? old.note : "L’école n’a jamais suivi cet horaire."}</p></Notice>
      {isGroup && !currentInScope && timetableSection(current) ? <Notice tone="info" role="status">Ancien horaire de la section {timetableSection(current)} seule, en lecture seule.</Notice> : null}
      {restorable && <div className={card}><p className="text-sm text-slate-600">Vous voulez le remettre&nbsp;? Acadéa le contrôle, puis vous choisissez la date.</p><button type="button" className="secondary-button justify-center disabled:cursor-not-allowed disabled:opacity-50 sm:justify-self-start" disabled={!canModify} onClick={() => { setFeedback(""); setDating({ kind: "revenir", source: current }); }}>Reprendre cet horaire</button></div>}
      {body}</> : <>
      <p className="note-titre">Anciens horaires et vieux brouillons, du plus récent au plus ancien. On peut les regarder, pas les changer.</p>
      {history.length ? <ul className="grid min-w-0 gap-2">{history.map((line) => <li key={line.item.id} className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"><div className="grid min-w-0 gap-1"><span className={`w-fit rounded px-1.5 py-0.5 text-xs font-semibold ${PILLS[line.kind]}`}>{line.label}</span><h3>{line.title}</h3><div className="note-titre">{line.note}{ordered.length !== own.length && !inScope(line.item) ? ` ${timetableSection(line.item) ? `Section ${timetableSection(line.item)}` : "Toute l’école"}.` : ""}</div>{line.by && <ModifiedBy userId={line.by} schoolId={school.id} at={line.item.publishedAt ?? line.item.createdAt} verb={line.verb} />}</div><button type="button" className="secondary-button justify-center" aria-label={`Regarder : ${line.label}, ${line.title}`} onClick={() => setOldId(line.item.id)}>Regarder</button></li>)}</ul>
        : <p className="text-sm text-slate-600">Aucun ancien horaire pour le moment.</p>}</>)}

    {dating && schoolLeave && published && <PublishAtDateDrawer key={dating.source.id} kind={dating.kind} base={publishedBase} source={{ version: dating.source.version, ids: memberIdsOf(dating.source) }} sourceEntries={entriesOf(memberIdsOf(dating.source))} baseEntries={entriesOf(publishedIds)} basePeriods={periodsForTimetable(data.periods, published)} contextFor={contextFor} timetables={data.timetables} sourceFingerprint={sourceFingerprint} teachers={data.teachers} sections={activeSections.length ? activeSections : authority.schoolSections} leave={schoolLeave} postponeError={waitingClash} yearEnd={year.endsAt} onStale={() => setRefused(`${dating.source.id}|${dating.source.updatedAt}`)} onAdjust={() => { const { source } = dating; setDating(undefined); openChange(source); }} onClose={() => setDating(undefined)} onPublished={changePublished} />}
    {changing && schoolLeave && <PublishedChangeDrawer base={changing.base} source={changing.source} baseEntries={entriesOf(changing.base.map((item) => item.id))} sourceEntries={entriesOf(changing.source?.ids ?? changing.base.map((item) => item.id))} basePeriods={periodsForTimetable(data.periods, published)}
    contextFor={contextFor} timetables={data.timetables} sourceFingerprint={sourceFingerprint} classes={data.classes.filter((item) => scheduleProblem.classes?.some((other) => other.id === item.id))} scheduleClasses={scheduleClasses} teachers={data.teachers} sections={activeSections.length ? activeSections : authority.schoolSections} leave={schoolLeave} placement={hourBlocks.placement} postponeError={waitingClash} yearEnd={year.endsAt} onClose={() => setChanging(undefined)} onPublished={changePublished} />}{plannedOpen && published && plannedChange && <PlannedChangeDrawer base={published} planned={plannedVersions} scope={activeScope ? timetableScopeLabel(activeScope) : "Toute l’école"} baseEntries={entriesOf(publishedIds)} entries={entriesOf(plannedChange.scheduleIds)} basePeriods={periodsForTimetable(data.periods, published)} periods={shownHours(data.periods, plannedVersions[0])} canCancel={canPrepare} cancelError={waitingClash()} onClose={() => setPlannedOpen(false)} onCancelled={() => { setPlannedOpen(false); setFeedback("Changement annulé. L’horaire publié reste en place, et les personnes prévenues reçoivent un message."); }} />}{blocksOpen && <BlockedHoursDrawer schoolId={school.id} schoolYearId={year.id} blocks={hourBlocks.blocks} onBlocks={(blocks) => hourBlocks.setBlocks(blocks)} authority={authority} periods={problem.periods} classes={scheduleClasses} days={problem.days} onClose={() => setBlocksOpen(false)} />}{summaryOpen && <GenerationSummaryDrawer rows={classHours(scheduleProblem)} focusClassId={view === "class" ? selected : undefined} detail={(classId) => classWeekDetail(scheduleProblem, classId)} section={activeSection} scopeLabel={isGroup ? "CTEB + Secondaire" : undefined} placement={hourBlocks.placement}
    canChangePlacement={hourBlocks.placement.canManageSchool || hourBlocks.placement.manageableSections.length > 0}
    onGenerate={() => { setSummaryOpen(false); requestGeneration(); }} onChangePlacement={(section) => { setSummaryOpen(false); setPlacementOpen({ section }); }}
    onOpenBlocks={() => { setSummaryOpen(false); setBlocksOpen(true); }} onOpenPeriods={onOpenPeriods ? () => { setSummaryOpen(false); onOpenPeriods(); } : undefined} onClose={() => setSummaryOpen(false)} />}{placementOpen && <FreeHourPlacementDrawer schoolId={school.id} schoolYearId={year.id} placement={hourBlocks.placement} initialSection={placementOpen.section}
    onSaved={(placement) => { hourBlocks.setPlacement(placement); setPlacementOpen(undefined); setSummaryOpen(true); }} onClose={() => { setPlacementOpen(undefined); setSummaryOpen(true); }} />}{updateChoiceOpen && <AdminDrawer title="Mettre à jour l’horaire" closeLabel="Fermer" onClose={() => !busy && setUpdateChoiceOpen(false)}><p>Des modifications pédagogiques ont été détectées depuis la dernière génération. Comment souhaitez-vous mettre à jour l’horaire ?</p>{phone && UPDATE_CHOICES.map(({ title, detail }) => <p key={title} className="text-sm"><strong>{title}</strong> : {detail}</p>)}<ButtonBar phoneOnly><button type="button" className="secondary-button grid w-full justify-start text-left" disabled={busy} onClick={() => chooseGeneration("incremental")}><strong>{UPDATE_CHOICES[0].title}</strong>{!phone && <span className="text-xs font-normal">{UPDATE_CHOICES[0].detail}</span>}</button><button type="button" className="secondary-button grid w-full justify-start text-left" disabled={busy} onClick={() => chooseGeneration("full")}><strong>{UPDATE_CHOICES[1].title}</strong>{!phone && <span className="text-xs font-normal">{UPDATE_CHOICES[1].detail}</span>}</button><button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={() => setUpdateChoiceOpen(false)}>Annuler</button></ButtonBar></AdminDrawer>}{confirmValidate && <AdminDrawer title="Valider cet horaire&nbsp;?" closeLabel="Fermer" onClose={() => !busy && setConfirmValidate(false)}><p>Le serveur vérifiera à nouveau toutes les sources. L’horaire sera validé, sans être publié.</p><ButtonBar phoneOnly><button className="secondary-button" disabled={busy} onClick={() => setConfirmValidate(false)}>Annuler</button><button className="primary-button" disabled={busy || !ready || !reportFresh} onClick={() => void transition(false)}>Confirmer la validation</button></ButtonBar></AdminDrawer>}{confirmPublish && <AdminDrawer title="Publier cet horaire&nbsp;?" closeLabel="Fermer" onClose={() => !busy && setConfirmPublish(false)}>{current && followed.length > 0 && <p className="font-semibold" data-publish-replaces>{replacementText(followed, current.version, activeScope)}</p>}{followed.length > 0 && <p data-publish-now>Cet horaire n’est pas pour les mêmes classes que l’horaire suivi (toute l’école ou une section)&nbsp;: il ne peut pas attendre une date.</p>}<p>{followed.length > 0 ? activeScope ? "Les autres sections gardent leur horaire publié." : "Rien n’est effacé : ce qui est remplacé reste dans la liste des versions." : activeScope ? `Cette version deviendra l’horaire actif ${isGroup ? "de CTEB + Secondaire" : `de la section ${scopeLabel}`}. Les autres sections gardent leur horaire publié.` : data.timetables.some((item) => timetableSection(item) && item.activePublished) ? "Cette version deviendra l’horaire actif de toute l’école et remplacera aussi les horaires publiés des sections." : "Cette version deviendra l’horaire actif visible par les utilisateurs autorisés."}</p><ButtonBar className="grid grid-cols-2 gap-2"><button className="secondary-button justify-center" style={EVEN_ROOM} disabled={busy} onClick={() => setConfirmPublish(false)}>{followed.length ? "Non" : "Annuler"}</button><button className="primary-button justify-center" style={EVEN_ROOM} disabled={busy} onClick={() => void transition(true)}><ButtonLoading busy={busy} label="Publication de l'horaire…" shortLabel="Publication…">{followed.length ? "Oui, remplacer" : "Publier"}</ButtonLoading></button></ButtonBar></AdminDrawer>}</section>;
}
