import { countLabel } from "../../utils/plural";
import { PdfButton } from "../ui/PdfButton";
import { ReliefTable } from "../../modules/dashboard/AccueilRelief";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, RotateCcw, Search } from "lucide-react";
import { cancelManualDepartureRequest, recordManualDepartureRequest, requestBiometricConnection, requestBiometricOverview, requestDepartures, requestStudentPresence, type BiometricPassageRow, type DeparturesByDay, type ManualDepartureInput, type StudentPresenceWeek } from "../../services/provisioning";
import { dayTotals, emptyDayLabel, groupStudentPassages, isJustified, JUSTIFIED_NOTE, passageKey, recordInPause, TOTAL_ROWS, weekTotals, weeklyAttendancePdfSections, weeklyLegend, weeklyLegendWithoutAbsence, weekStatusLabel } from "../../utils/attendancePdf";
import { useCompactControls } from "../../hooks/useSmallPhone";
import type { AttendanceRecord, AttendanceSettings, School, SchoolClassRecord, SchoolSection, SchoolYear, Student } from "../../types";
import { canonicalOperationalClasses, studentBelongsToOperationalClass } from "../../services/schoolSubclasses";
import { pdfSection, renderAcadPdfPreview } from "../../utils/pdf";
import { attendanceSchoolDayFromDate, attendanceSchoolDayLabels, resolveAllAttendanceSchoolDays, resolveAttendanceSchoolDays } from "../../utils/attendance";
import { getSchoolSections, schoolSectionLabels } from "../../utils/schoolConfig";
import { mixedSubclassLabels } from "../../utils/classCardColumns";
import { sexLabel } from "../../utils/sexLabel";
import { ErrorNotice } from "../ui/ErrorNotice";
import { Notice } from "../ui/Notice";
import { ABSENCE_STATUSES, absenceCountedOn, NOT_CONNECTED_MESSAGE, shownAttendanceRecord, type AttendanceConnection } from "../../../api/_lib/attendanceConnection.js";
import { StatusLoading } from "../ui/ButtonLoading";
import { DepartureText } from "./DepartureFields";
import { EarlyDeparturesList, type DepartureItem } from "./EarlyDeparturesList";
import { readTerminal, TERMINAL_READING } from "../../services/terminalRead";
import { knownAttendanceConnection, rememberAttendanceConnection } from "../../services/attendanceConnectionMemory";
import { dayText } from "../../modules/biometrics/presenceDesk";
import { dateHourText } from "../../utils/schoolTime.js";
import { LateLimitAlerts, useLateLimits } from "./LateLimitAlerts";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { ManualAttendanceClassDrawer } from "./ManualAttendanceClassDrawer";
import type { ManualAttendanceInput, ManualAttendanceSaveResult } from "./manualAttendance";
import { ButtonBar } from "../ui/ButtonBar";
import { useAbsenceChanges } from "../../modules/absence/pendingAbsences";

/** Colonne du nom figée quand la semaine défile de côté (Pacifique, 29/12/2026) ; étroite au téléphone, pour laisser voir un jour entier. */
const FIXED_NAME = "sticky left-0 z-[1] max-sm:min-w-28 max-sm:max-w-32 whitespace-normal break-words shadow-[1px_0_0_#e2e8f0]";
const TOTAL_COLORS = { present: "text-mint", absent: "text-red-700", justified: "text-blue-800" } as const;

type AttendanceGroup = {
  key: string;
  className: string;
  option: string;
  students: Student[];
};

type AttendanceSectionFilter = "all" | SchoolSection;

type DisciplineAttendanceDrawerProps = {
  students: Student[];
  attendance: AttendanceRecord[];
  classRecords?: SchoolClassRecord[];
  allowedSections?: SchoolSection[];
  classesError?: string;
  settings?: AttendanceSettings;
  school: School;
  year: SchoolYear;
  onSaveManualAttendance: (input: ManualAttendanceInput[]) => Promise<ManualAttendanceSaveResult>;
  /** Lot lectures 2 : lit (si besoin) les présences d'une semaine plus ancienne que la fenêtre chargée au départ. */
  onShowWeek?: (dateKeys: string[]) => Promise<AttendanceRecord[]>;
  /** Présence manuelle : relit au serveur les présences de ces élèves ce jour-là (31/12/2026). */
  onReadDay?: (date: string, studentIds: string[]) => Promise<AttendanceRecord[]>;
  /** Point D (22/12/2026) : passages du terminal d'un jour (heure d'arrivée), lus par le serveur. Remplaçable pour les essais. */
  loadDayPassages?: (schoolId: string, date: string) => Promise<BiometricPassageRow[]>;
  /** 24/12/2026 : école connectée à un terminal ? Remplaçable pour les essais ; initialConnection évite la lecture. */
  loadConnection?: (schoolId: string) => Promise<AttendanceConnection>;
  initialConnection?: AttendanceConnection;
  /** 25/12/2026 : état de chaque élève et de chaque jour, calculé par le serveur. Remplaçable pour les essais. */
  loadPresence?: typeof requestStudentPresence;
  initialPresence?: StudentPresenceWeek;
  /** 26/12/2026 : départs anticipés de la semaine, et leur saisie à la main. Remplaçables pour les essais. */
  loadDepartures?: typeof requestDepartures;
  initialDepartures?: DeparturesByDay;
  onSaveDeparture?: typeof recordManualDepartureRequest;
};

/** Passages du jour lus par la lecture « biometric-overview » qui existe déjà (élèves des sections du compte seulement). */
async function defaultLoadDayPassages(schoolId: string, date: string) {
  const overview = await requestBiometricOverview({ schoolId, date });
  return overview.passages ?? [];
}

const sectionLabels: Record<AttendanceSectionFilter, string> = {
  all: "Toutes les sections",
  ...schoolSectionLabels,
};

function parseLocalDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function startOfWeek(date: Date) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const mondayOffset = (next.getDay() + 6) % 7;
  next.setDate(next.getDate() - mondayOffset);
  return next;
}

/** Lot « Présence rapide » : comparateurs créés une seule fois (localeCompare avec une langue recrée un comparateur à chaque appel). */
export const nameCollator = new Intl.Collator("fr");
/** Nombre d'élèves dessinés au premier affichage, puis à chaque morceau suivant. */
export const FIRST_STUDENTS = 40, NEXT_STUDENTS = 60;
/** Une classe hors de l'écran n'est mise en page qu'au moment où l'on fait défiler jusqu'à elle. */
export const OFFSCREEN_CLASS_STYLE = { contentVisibility: "auto", containIntrinsicSize: "auto 520px" } as const;
/** Nombre de classes à dessiner pour atteindre au moins `target` élèves (toujours au moins une classe). */
export function groupsForStudents(groups: { students: unknown[] }[], target: number) {
  let total = 0, count = 0;
  while (count < groups.length && (count === 0 || total < target)) { total += groups[count].students.length; count += 1; }
  return count;
}
export function studentsIn(groups: { students: unknown[] }[], count: number) {
  return groups.slice(0, count).reduce((sum, group) => sum + group.students.length, 0);
}
const classCollator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
const sortKeys = new WeakMap<Student, string>();
function compareStudentNames(first: Student, second: Student) {
  const key = (student: Student) => { let value = sortKeys.get(student); if (value === undefined) { value = studentFullName(student); sortKeys.set(student, value); } return value; };
  return nameCollator.compare(key(first), key(second));
}

function studentFullName(student: Student) {
  return [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ").trim();
}

function studentClassName(student: Student) {
  return String(student.className || "Classe non renseignée");
}

function classSection(className: string): SchoolSection {
  if (className.includes("Maternelle")) return "Maternelle";
  if (className.includes("CTEB")) return "CTEB";
  if (className.includes("Humanité")) return "Secondaire";
  return "Primaire";
}

function studentOption(student: Student) {
  return student.option || "—";
}

function configuredSchoolSections(school: School): SchoolSection[] {
  return getSchoolSections(school);
}

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase("fr");
}

function normalizeClassSortValue(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr");
}

function classSortRank(className: string) {
  const normalized = normalizeClassSortValue(className);
  const ordinalMatch = normalized.match(/(\d+)/);
  const ordinal = ordinalMatch ? Number(ordinalMatch[1]) : 99;
  if (normalized.includes("maternelle")) {
    const maternelleLevel = normalized.includes("petite") ? 1 : normalized.includes("moyenne") ? 2 : normalized.includes("grande") ? 3 : ordinal;
    return { section: 0, level: maternelleLevel };
  }
  if (normalized.includes("cteb")) return { section: 2, level: ordinal };
  if (normalized.includes("humanite") || normalized.includes("secondaire")) return { section: 3, level: ordinal };
  if (ordinal >= 1 && ordinal <= 6) return { section: 1, level: ordinal };
  return { section: 5, level: ordinal };
}

function compareClassNames(first: string, second: string) {
  const firstRank = classSortRank(first);
  const secondRank = classSortRank(second);
  if (firstRank.section !== secondRank.section) return firstRank.section - secondRank.section;
  if (firstRank.level !== secondRank.level) return firstRank.level - secondRank.level;
  return classCollator.compare(first, second);
}

function compareAttendanceGroups(first: AttendanceGroup, second: AttendanceGroup) {
  const classOrder = compareClassNames(first.className, second.className);
  if (classOrder !== 0) return classOrder;
  return classCollator.compare(first.option, second.option);
}

function groupStudents(students: Student[]) {
  const groups = new Map<string, AttendanceGroup>();
  students.forEach((student) => {
    const className = studentClassName(student);
    const option = studentOption(student);
    const key = `${className}__${option}`;
    const existing = groups.get(key);
    if (existing) {
      existing.students.push(student);
      return;
    }
    groups.set(key, { key, className, option, students: [student] });
  });
  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      students: [...group.students].sort((first, second) => compareStudentNames(first, second)),
    }))
    .sort(compareAttendanceGroups);
}

const noClassRecords: SchoolClassRecord[] = [];
const noDepartures: DeparturesByDay = {};
/** Lot « Présence rapide » : redessiné seulement si ses données changent (pas à chaque changement d'onglet). */
export const DisciplineAttendanceDrawer = memo(DisciplineAttendanceView);

function DisciplineAttendanceView({ students, attendance, classRecords = noClassRecords, allowedSections, classesError, settings, school, year, onSaveManualAttendance, onShowWeek, onReadDay, loadDayPassages = defaultLoadDayPassages, loadConnection = requestBiometricConnection, initialConnection, loadPresence = requestStudentPresence, initialPresence, loadDepartures = requestDepartures, initialDepartures, onSaveDeparture = recordManualDepartureRequest }: DisciplineAttendanceDrawerProps) {
  const compact = useCompactControls();
  const [weekStart, setWeekStart] = useState(() => formatDateKey(startOfWeek(new Date())));
  const [selectedSection, setSelectedSection] = useState<AttendanceSectionFilter>("all");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedOption, setSelectedOption] = useState("");
  const [search, setSearch] = useState("");
  /** Présence manuelle (23/12/2026) : la classe choisie s'ouvre dans un tiroir pleine largeur. */
  const [manualClassKey, setManualClassKey] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const todayKey = formatDateKey(new Date());
  // 24/12/2026 (Pacifique) : aucune absence sans terminal connecté, ni avant le jour du premier envoi. Tant que la
  // réponse du serveur n'est pas connue (chargement, erreur), aucun « Absent » n'est affiché.
  const [connection, setConnection] = useState<AttendanceConnection | undefined>(initialConnection);
  const [connectionError, setConnectionError] = useState<unknown>(null);
  const [connectionTry, setConnectionTry] = useState(0);
  // Le dernier état lu pour cette école montre le message tout de suite ; les absences attendent toujours la réponse du serveur.
  const remembered = useMemo(() => knownAttendanceConnection(school.id), [school.id]);
  const notActive = !connectionError && (connection ?? remembered)?.connected === false;
  useEffect(() => {
    if (initialConnection) return undefined;
    let active = true;
    setConnectionError(null);
    readTerminal(() => loadConnection(school.id))
      .then((value) => { if (!active) return; setConnection(value); rememberAttendanceConnection(school.id, value); })
      .catch((cause) => { if (active) setConnectionError(cause); });
    return () => { active = false; };
  }, [connectionTry, initialConnection, loadConnection, school.id]);

  useEffect(() => {
    if (selectedClass && !students.some((student) => student.className === selectedClass)) {
      setSelectedClass("");
      setSelectedOption("");
    }
  }, [selectedClass, students]);

  // Jours de la section choisie (ou de la seule section du compte) ; sinon tous les
  // jours où une section a cours. Sans jours par section : les jours de l'école.
  const activeSchoolDays = useMemo(() => {
    if (selectedSection !== "all") return resolveAttendanceSchoolDays(settings, selectedSection);
    if (allowedSections?.length === 1) return resolveAttendanceSchoolDays(settings, allowedSections[0]);
    return resolveAllAttendanceSchoolDays(settings);
  }, [allowedSections, selectedSection, settings]);
  const weekDates = useMemo(() => {
    const start = parseLocalDate(weekStart);
    return Array.from({ length: 6 }, (_, index) => addDays(start, index)).filter((date) => {
      const schoolDay = attendanceSchoolDayFromDate(date);
      return Boolean(schoolDay && activeSchoolDays.includes(schoolDay));
    });
  }, [activeSchoolDays, weekStart]);
  const weekDateKeys = useMemo(() => weekDates.map(formatDateKey), [weekDates]);
  // Lot lectures 2 : la semaine affichée est demandée ; rien n'est lu si elle est dans la fenêtre déjà chargée.
  const shownWeekKeys = useMemo(() => Array.from({ length: 6 }, (_, index) => formatDateKey(addDays(parseLocalDate(weekStart), index))), [weekStart]);
  useEffect(() => {
    if (!onShowWeek) return;
    onShowWeek(shownWeekKeys).catch((loadError) => setError(loadErrorMessage(loadError)));
  }, [attendance, onShowWeek, shownWeekKeys]);

  // Règles définitives (26/12/2026) : « Absent » seulement à l'heure du verdict, 40 minutes avant la fin des cours, quand le terminal a tout envoyé. Le serveur le
  // dit ; tant que sa réponse manque (chargement, erreur), aucun « Absent » n'est affiché.
  const [presence, setPresence] = useState<StudentPresenceWeek | undefined>(initialPresence);
  const [presenceError, setPresenceError] = useState<unknown>(null);
  const weekKey = weekDateKeys.join(",");
  // Une absence vient d'être validée ou annulée : la semaine est relue.
  const absenceChanges = useAbsenceChanges();
  useEffect(() => {
    if (initialPresence || !connection?.connected || !weekKey) return undefined;
    let active = true;
    setPresenceError(null);
    readTerminal(() => loadPresence({ schoolId: school.id, schoolYearId: year.id, dates: weekKey.split(",") }))
      .then((value) => { if (active) setPresence(value); })
      .catch((cause) => { if (active) setPresenceError(cause); });
    return () => { active = false; };
  }, [absenceChanges, connection?.connected, connectionTry, initialPresence, loadPresence, school.id, settings?.updatedAt, weekKey, year.id]);
  const stateOf = useMemo(() => {
    const byStudent = new Map((presence?.groups ?? []).flatMap((group) => group.students.map((id) => [id, group.days] as const)));
    // Jour à venir : rien à dire, sauf les vacances. Jour où les absences ne comptent pas : rien.
    return (studentId: string, date: string) => {
      const state = byStudent.get(studentId)?.[date];
      return state === "paused" || (absenceCountedOn(connection, date) && date <= (presence?.today ?? todayKey)) ? state : undefined;
    };
  }, [connection, presence, todayKey]);
  // Départs anticipés (26/12/2026) : lus à part, par jour ; l'état du jour ne change pas. « week » : la semaine reçue.
  const [departures, setDepartures] = useState<{ week: string; days: DeparturesByDay }>({ week: "", days: initialDepartures ?? noDepartures });
  const [departuresError, setDeparturesError] = useState<unknown>(null);
  const [departuresTry, setDeparturesTry] = useState(0);
  useEffect(() => {
    if (initialDepartures || !connection?.connected || !weekKey) return undefined;
    let active = true;
    setDeparturesError(null);
    readTerminal(() => loadDepartures({ schoolId: school.id, schoolYearId: year.id, dates: weekKey.split(",") }))
      .then((value) => { if (active) setDepartures({ week: weekKey, days: value.departures ?? noDepartures }); })
      .catch((cause) => { if (active) setDeparturesError(cause); });
    return () => { active = false; };
  }, [connection?.connected, connectionTry, departuresTry, initialDepartures, loadDepartures, school.id, settings?.updatedAt, weekKey, year.id]);
  const departuresOf = useCallback((studentId: string, date: string) => departures.days[date]?.[studentId], [departures]);
  const departureList = useMemo(() => {
    const known = new Map(students.map((student) => [student.id, student]));
    return weekKey.split(",").flatMap((date) => Object.entries(departures.days[date] ?? {}).flatMap(([id, left]) => { const student = known.get(id); return student && left.length ? [{ date, student, left }] : []; }))
      .sort((first, second) => nameCollator.compare(second.date, first.date) || nameCollator.compare(first.left[0].time, second.left[0].time) || compareStudentNames(first.student, second.student))
      .map(({ date, student, left }): DepartureItem => ({ date, personId: student.id, name: studentFullName(student), gender: student.sexe, detail: `${studentClassName(student)}${student.option ? ` · ${student.option}` : ""} · ${dayText(date)}`, departures: left }));
  }, [departures, students, weekKey]);
  const waitingForTerminal = Boolean(presence?.lastSyncAt) && weekDateKeys.some((date) => absenceCountedOn(connection, date) && presence!.groups.some((group) => group.days[date] === "waiting"));
  const limits = useLateLimits(school.id, year.id, settings?.updatedAt);

  const sectionChoices = useMemo(() => configuredSchoolSections(school), [school]);

  const classes = useMemo(() => {
    return Array.from(
      new Set(
        students
          .map(studentClassName)
          .filter((className) => selectedSection === "all" || classSection(className) === selectedSection),
      ),
    ).sort(compareClassNames);
  }, [selectedSection, students]);

  const options = useMemo(() => {
    const source = students
      .filter((student) => selectedSection === "all" || classSection(studentClassName(student)) === selectedSection)
      .filter((student) => !selectedClass || studentClassName(student) === selectedClass);
    return Array.from(new Set(source.map((student) => student.option).filter((option): option is string => Boolean(option)))).sort(nameCollator.compare);
  }, [selectedClass, selectedSection, students]);
  const showOptionFilter =
    (selectedSection === "all" || selectedSection === "Secondaire") &&
    (!selectedClass || classSection(selectedClass) === "Secondaire");

  const attendanceByStudentDate = useMemo(() => {
    const records = new Map<string, AttendanceRecord>();
    attendance.forEach((record) => {
      records.set(`${record.studentId}__${record.attendanceDate}`, record);
    });
    return records;
  }, [attendance]);
  // Verdict du jour impossible (terminal en panne) : la présence manuelle reste à faire. Une présence déjà notée ne compte plus.
  const toVerify = useMemo(() => presence?.groups.filter((group) => group.days[presence.today] === "to_verify").flatMap((group) => group.students)
    .filter((id) => !attendanceByStudentDate.has(passageKey(id, presence.today))).length ?? 0, [attendanceByStudentDate, presence]);

  const filteredStudents = useMemo(() => {
    const normalizedSearch = normalizeSearch(search);
    return students
      .filter((student) => selectedSection === "all" || classSection(studentClassName(student)) === selectedSection)
      .filter((student) => !selectedClass || studentClassName(student) === selectedClass)
      .filter((student) => !showOptionFilter || !selectedOption || student.option === selectedOption)
      .filter((student) => {
        if (!normalizedSearch) return true;
        const haystack = [
          student.nom,
          student.postnom,
          student.prenom,
          studentFullName(student),
          student.matricule,
          studentClassName(student),
          student.option,
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase("fr");
        return haystack.includes(normalizedSearch);
      })
      .sort((first, second) => compareStudentNames(first, second));
  }, [search, selectedClass, selectedOption, selectedSection, showOptionFilter, students]);

  const groupedStudents = useMemo(() => {
    const operational = canonicalOperationalClasses(classRecords, students, school.id, year.id, allowedSections);
    const subdivided = new Set(operational.map((item) => item.parentClassId).filter(Boolean));
    const assigned = new Set<string>();
    const groups: AttendanceGroup[] = operational.flatMap((item) => {
      const pupils = filteredStudents.filter((pupil) => !assigned.has(pupil.id) && studentBelongsToOperationalClass(pupil, item));
      if (!pupils.length && subdivided.has(item.id)) return [];
      pupils.forEach((pupil) => assigned.add(pupil.id));
      if (!pupils.length && (search || selectedClass || selectedOption || (selectedSection !== "all" && item.section !== selectedSection))) return [];
      return [{ key: item.id, className: item.name, option: "—", students: pupils }];
    });
    // Preserve historical pupils whose class reference cannot yet be resolved.
    return [...groups, ...groupStudents(filteredStudents.filter((pupil) => !assigned.has(pupil.id)))];
  }, [allowedSections, classRecords, filteredStudents, school.id, year.id, students, search, selectedClass, selectedOption, selectedSection]);
  // 24/12/2026 (Pacifique) : « Classe » et « Option » sont déjà dans le titre de la carte ; « Sous-classe » seulement si elle en mélange.
  const mixedSubclasses = useMemo(() => new Map(groupedStudents.map((group) => [group.key, mixedSubclassLabels(group.students, classRecords)])), [classRecords, groupedStudents]);
  // Lot « Présence rapide » : les premières classes (≈ 40 élèves) s'affichent tout de suite, les suivantes juste après,
  // par petits morceaux, sans bloquer l'écran ; rien ne change dans ce que l'on voit une fois tout dessiné.
  const [shownGroups, setShownGroups] = useState(() => groupsForStudents(groupedStudents, FIRST_STUDENTS));
  useEffect(() => { setShownGroups(groupsForStudents(groupedStudents, FIRST_STUDENTS)); }, [groupedStudents]);
  useEffect(() => {
    if (shownGroups >= groupedStudents.length) return undefined;
    const timer = window.setTimeout(() => setShownGroups((count) => Math.max(count + 1, groupsForStudents(groupedStudents, studentsIn(groupedStudents, count) + NEXT_STUDENTS))), 0);
    return () => window.clearTimeout(timer);
  }, [shownGroups, groupedStudents]);
  // Présence manuelle (23/12/2026) : toutes les classes opérationnelles de l'école (sections du compte), chacune avec TOUS
  // ses élèves rangés par nom, sans tenir compte des filtres du tableau. Les élèves sans classe reconnue gardent leur groupe.
  const manualClassGroups = useMemo(() => {
    const operational = canonicalOperationalClasses(classRecords, students, school.id, year.id, allowedSections);
    const subdivided = new Set(operational.map((item) => item.parentClassId).filter(Boolean));
    const sorted = [...students].sort(compareStudentNames);
    const assigned = new Set<string>();
    const groups: AttendanceGroup[] = operational.flatMap((item) => {
      const pupils = sorted.filter((pupil) => !assigned.has(pupil.id) && studentBelongsToOperationalClass(pupil, item));
      if (!pupils.length && subdivided.has(item.id)) return [];
      pupils.forEach((pupil) => assigned.add(pupil.id));
      return [{ key: item.id, className: item.name, option: "—", students: pupils }];
    });
    return [...groups, ...groupStudents(sorted.filter((pupil) => !assigned.has(pupil.id)))];
  }, [allowedSections, classRecords, school.id, students, year.id]);
  const manualClass = manualClassGroups.find((group) => group.key === manualClassKey);
  const loadManualDate = useMemo(() => onReadDay ?? (onShowWeek ? (date: string) => onShowWeek([date]) : undefined), [onReadDay, onShowWeek]);
  const periodLabel = `${weekDates[0]?.toLocaleDateString("fr-FR") ?? ""} - ${weekDates[weekDates.length - 1]?.toLocaleDateString("fr-FR") ?? ""}`;

  useEffect(() => {
    if (selectedClass && !classes.includes(selectedClass)) {
      setSelectedClass("");
    }
  }, [classes, selectedClass]);

  useEffect(() => {
    if (!showOptionFilter && selectedOption) {
      setSelectedOption("");
    }
  }, [selectedOption, showOptionFilter]);

  useEffect(() => {
    if (!success) return undefined;
    const timer = window.setTimeout(() => setSuccess(""), 4000);
    return () => window.clearTimeout(timer);
  }, [success]);

  /** Dernier rempart avant l'enregistrement : aucune absence écrite (ni parent prévenu) pour un jour non compté. */
  async function saveManualAttendance(input: ManualAttendanceInput[]) {
    if (input.some((item) => ABSENCE_STATUSES.includes(item.status) && !absenceCountedOn(connection, item.attendanceDate))) throw new Error(NOT_CONNECTED_MESSAGE);
    return onSaveManualAttendance(input);
  }

  async function saveDeparture(input: ManualDepartureInput) {
    const result = await onSaveDeparture({ schoolId: school.id, ...input });
    setDeparturesTry((count) => count + 1);
    return result;
  }

  async function cancelDeparture({ date, personId }: DepartureItem) {
    await cancelManualDepartureRequest({ schoolId: school.id, date, personId });
    setDeparturesTry((count) => count + 1);
  }

  async function exportAttendancePdf() {
    // Lot lectures 2 : une semaine ancienne encore en cours de lecture est attendue, pour un PDF complet.
    let weekRecords: AttendanceRecord[] = [];
    try { weekRecords = onShowWeek ? await onShowWeek(shownWeekKeys) : []; }
    catch (loadError) { setError(loadErrorMessage(loadError)); return; }
    const recordsForPdf = new Map<string, AttendanceRecord>();
    [...weekRecords, ...attendanceByStudentDate.values()].forEach((record) => {
      const shown = shownAttendanceRecord(record, connection);
      if (shown) recordsForPdf.set(`${record.studentId}__${record.attendanceDate}`, shown);
    });
    // Point D (22/12/2026) : chaque jour affiche l'heure d'arrivée (1er passage qui compte) ; départ anticipé dessous (26/12/2026).
    // Les passages sont lus jour par jour ; si la lecture échoue, la case garde le libellé de la présence enregistrée.
    const dayPassages = !connection?.connected ? [] : await Promise.all(weekDateKeys.map((dateKey) => loadDayPassages(school.id, dateKey).catch(() => [] as BiometricPassageRow[])));
    const passagesForPdf = groupStudentPassages(dayPassages.flat());
    // Départs pas encore reçus pour cette semaine : lus maintenant, jamais un PDF qui les oublie sans le dire.
    let left = departures.days;
    if (!initialDepartures && connection?.connected && departures.week !== weekKey) {
      try { left = (await readTerminal(() => loadDepartures({ schoolId: school.id, schoolYearId: year.id, dates: weekDateKeys }))).departures ?? noDepartures; }
      catch (loadError) { setDeparturesError(loadError); return; }
    }
    const sections = weeklyAttendancePdfSections({
      groups: groupedStudents.map((group) => ({ ...group, subclasses: mixedSubclasses.get(group.key) })),
      // Jour sans présence enregistrée : même état du serveur que l'écran.
      stateOf,
      days: weekDateKeys.map((key, dayIndex) => ({
        key,
        label: `${attendanceSchoolDayLabels[attendanceSchoolDayFromDate(weekDates[dayIndex]) ?? "monday"]} ${weekDates[dayIndex].toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}`,
      })),
      legend: weekDateKeys.some((key) => absenceCountedOn(connection, key)) ? weeklyLegend : weeklyLegendWithoutAbsence,
      studentName: studentFullName,
      records: recordsForPdf,
      passages: passagesForPdf,
      // Le motif reste à l'écran : seule l'heure part vers le PDF.
      departuresOf: (studentId, date) => left[date]?.[studentId]?.map(({ time }) => ({ time })),
    });

    await renderAcadPdfPreview({ vectorText: true,
      filename: `presence-${year.name}-${weekStart}.pdf`,
      title: "Fiche hebdomadaire de présence",
      school,
      year,
      subtitle: `Période : ${periodLabel}`,
      orientation: "landscape",
      sections: sections.length > 0 ? sections : [pdfSection("Présence des élèves", "Aucun élève pour cette sélection.")],
    });
  }

  // Totaux des classes affichées, jour par jour.
  const classTotals = useMemo(() => new Map(groupedStudents.slice(0, shownGroups).map((group) => [group.key, weekDateKeys.map((day) => dayTotals(group.students, day, (id, date) => shownAttendanceRecord(attendanceByStudentDate.get(passageKey(id, date)), connection), stateOf))])), [attendanceByStudentDate, connection, groupedStudents, shownGroups, stateOf, weekDateKeys]);
  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-500">Semaine</p>
            <h2>{periodLabel}</h2>
          </div>
          {/* Point A1 (22/12/2026) : les trois boutons sur UNE ligne, même à 320 px (flèches seules sur téléphone).
              Barre commune (24/12/2026) : même taille de texte que partout, la barre défile si la place manque. */}
          <ButtonBar className="flex min-w-0 flex-nowrap gap-2" data-semaine-boutons>
            <button onClick={() => setWeekStart(formatDateKey(addDays(parseLocalDate(weekStart), -7)))} className="secondary-button shrink-0 justify-center px-2 md:px-4" type="button" aria-label="Semaine précédente" title="Semaine précédente">
              <ChevronLeft className="h-4 w-4" /> <span className="hidden md:inline">Précédente</span>
            </button>
            <button onClick={() => setWeekStart(formatDateKey(startOfWeek(new Date())))} className="secondary-button min-w-0 flex-1 justify-center whitespace-nowrap px-2 md:flex-none md:px-4" type="button">
              <RotateCcw className="hidden h-4 w-4 shrink-0 min-[360px]:block" /> Semaine actuelle
            </button>
            <button onClick={() => setWeekStart(formatDateKey(addDays(parseLocalDate(weekStart), 7)))} className="secondary-button shrink-0 justify-center px-2 md:px-4" type="button" aria-label="Semaine suivante" title="Semaine suivante">
              <span className="hidden md:inline">Suivante</span> <ChevronRight className="h-4 w-4" />
            </button>
          </ButtonBar>
        </div>
        <div className="grid gap-2 min-w-0 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" data-une-ligne>
          <label className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="input pl-10"
              placeholder="Nom, matricule ou classe"
            />
          </label>
          {/* Point A2 (22/12/2026) : sections, classes, options et PDF sur UNE ligne ; mots courts sur téléphone.
              24/12/2026 : dans la barre commune, « PDF » écrit. */}
          <ButtonBar className="flex min-w-0 flex-nowrap gap-1.5 md:contents" data-presence-filtres>
            <select
              value={selectedSection}
              onChange={(event) => {
                setSelectedSection(event.target.value as AttendanceSectionFilter);
                setSelectedClass("");
                setSelectedOption("");
              }}
              className="input min-w-0 flex-1 truncate max-md:appearance-none max-md:px-1 max-md:text-center sm:max-md:text-xs"
              aria-label="Section"
            >
              <option value="all">{compact ? "Sections" : sectionLabels.all}</option>
              {sectionChoices.map((section) => (
                <option key={section} value={section}>{sectionLabels[section]}</option>
              ))}
            </select>
            <select value={selectedClass} onChange={(event) => setSelectedClass(event.target.value)} className="input min-w-0 flex-1 truncate max-md:appearance-none max-md:px-1 max-md:text-center sm:max-md:text-xs" aria-label="Classe">
              <option value="">{compact ? "Classes" : "Toutes les classes"}</option>
              {classes.map((className) => (
                <option key={className} value={className}>{className}</option>
              ))}
            </select>
            {showOptionFilter && (
              <select value={selectedOption} onChange={(event) => setSelectedOption(event.target.value)} className="input min-w-0 flex-1 truncate max-md:appearance-none max-md:px-1 max-md:text-center sm:max-md:text-xs" aria-label="Option">
                <option value="">{compact ? "Options" : "Toutes les options"}</option>
                {options.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            )}
            <PdfButton onClick={exportAttendancePdf} className="pdf-export-button shrink-0" title="PDF" />
          </ButtonBar>
        </div>
      </div>

      <section className="grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-mint" />
          <h2>Présence manuelle exceptionnelle</h2>
        </div>
        {/* 23/12/2026 (Pacifique) : la carte ne garde que « Choisir une classe » ; date, statut, motif, Annuler et
            Enregistrer sont dans le tiroir de la classe. */}
        <select value="" onChange={(event) => { if (event.target.value) setManualClassKey(event.target.value); }} className="input min-w-0 truncate" aria-label="Choisir une classe" data-presence-manuelle-choix-classe>
          <option value="" disabled>Choisir une classe</option>
          {manualClassGroups.map((group) => (
            <option key={group.key} value={group.key}>{`${group.className}${group.option !== "—" ? ` - ${group.option}` : ""} (${countLabel(group.students.length, "élève")})`}</option>
          ))}
        </select>
        {success && <p className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint" role="status" data-presence-manuelle-message>{success}</p>}
        <p className="text-xs font-semibold text-slate-500">Source : manuel. Aucune empreinte n'est stockée.</p>
      </section>
      <ErrorNotice error={error} />
      {/* 29/12/2026 (Pacifique) : lire d'abord. Rien de rouge pendant la lecture ni les nouvelles tentatives ; texte à gauche. */}
      {connectionError ? <ErrorNotice error={connectionError} load="Terminal non vérifié" onRetry={() => setConnectionTry((count) => count + 1)} /> : null}
      {!connection && !notActive && !connectionError && <div data-presence-verification><StatusLoading label={TERMINAL_READING} className="text-sm text-slate-600" /></div>}
      {notActive && <Notice tone="info" data-presence-non-active>{NOT_CONNECTED_MESSAGE}</Notice>}
      {connection?.connected && connection.since && !absenceCountedOn(connection, weekDateKeys[0] ?? "") && <Notice tone="info">{`Absences comptées à partir du ${dayText(connection.since)}, jour du premier envoi du terminal.`}</Notice>}
      {presenceError ? <ErrorNotice error={presenceError} load="Les absences n'ont pas pu être vérifiées" onRetry={() => setConnectionTry((count) => count + 1)} /> : null}
      {waitingForTerminal && <Notice tone="wait" data-presence-en-attente>{`En attente des données du terminal (dernier envoi : ${dateHourText(presence!.lastSyncAt!, presence!.timeZone)}).`}</Notice>}
      {toVerify > 0 && <Notice tone="wait" data-presence-a-verifier>{`${countLabel(toVerify, "élève")} « À vérifier » aujourd'hui : faites la présence manuelle.`}</Notice>}
      <LateLimitAlerts issues={limits?.issues} />
      <ErrorNotice error={departuresError} load="Les départs anticipés n'ont pas pu être lus" onRetry={() => setDeparturesTry((count) => count + 1)} />
      {/* D5.5 (26/12/2026) : liste des départs anticipés de la semaine, seulement s'il y en a. */}
      <EarlyDeparturesList title="Départs anticipés de la semaine" items={departureList} onCancel={cancelDeparture} />
      {manualClass && (
        <ManualAttendanceClassDrawer
          key={manualClass.key}
          title={`${manualClass.className}${manualClass.option !== "—" ? ` - ${manualClass.option}` : ""}`}
          students={manualClass.students}
          todayKey={todayKey}
          existingRecords={attendanceByStudentDate}
          loadDate={loadManualDate}
          onSave={saveManualAttendance}
          absenceAllowed={(date) => absenceCountedOn(connection, date)}
          onClose={() => setManualClassKey("")}
          onSaved={setSuccess}
          onSaveDeparture={saveDeparture}
          departuresOn={departuresOf}
        />
      )}

      <section className="grid min-w-0 gap-4">
        <ErrorNotice error={classesError} load="La liste des classes n'a pas pu être chargée" />
        {groupedStudents.length === 0 && (
          <p className="rounded border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-500">Aucun élève ne correspond à cette sélection.</p>
        )}
        {groupedStudents.slice(0, shownGroups).map((group) => (
          <article key={group.key} className="min-w-0 overflow-hidden rounded border border-slate-200 bg-white shadow-sm" style={OFFSCREEN_CLASS_STYLE} data-attendance-class>
            <div className="border-b border-slate-200 p-4">
              <h2>{group.className}{group.option !== "—" ? ` - ${group.option}` : ""}</h2>
              <p className="mt-1 text-sm font-semibold text-slate-500">{countLabel(group.students.length, "élève")}</p>
              {group.students.length > 0 && <>
                <dl className="mt-3 grid grid-cols-3 gap-2" data-presence-totaux>{TOTAL_ROWS.map(({ key, label }) => <div key={key} className="min-w-0 rounded border border-slate-200 bg-slate-50 p-2 sm:p-3">
                  <dt data-etiquette className="text-xs text-slate-600">{label}</dt><dd data-texte-non className={`text-lg font-bold ${TOTAL_COLORS[key]}`}>{weekTotals(classTotals.get(group.key) ?? [])[key]}</dd></div>)}</dl>
                <p className="mt-3 text-xs text-slate-600">{JUSTIFIED_NOTE}</p>
              </>}
            </div>
            <ReliefTable simple><div className="overflow-x-auto">
              <table className="min-w-[980px] w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-3">N°</th>
                    <th className={`px-3 py-3 ${FIXED_NAME}`} style={{ background: "var(--relief-entete)" }}>Nom et post-nom</th>
                    <th className="px-3 py-3">Sexe</th>
                    {mixedSubclasses.get(group.key) && <th className="px-3 py-3">Sous-classe</th>}
                    {weekDates.map((date) => (
                      <th key={formatDateKey(date)} className="px-3 py-3 text-center">
                        {attendanceSchoolDayLabels[attendanceSchoolDayFromDate(date) ?? "monday"]}
                        <span className="block font-semibold normal-case text-slate-400">{date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {group.students.map((student, index) => (
                    <tr key={student.id} className="align-top">
                      <td className="px-3 py-3 font-semibold text-slate-500">{index + 1}</td>
                      <td className={`bg-white px-3 py-3 font-semibold text-ink ${FIXED_NAME}`} data-nom-fige>
                        {studentFullName(student)}
                        <span className="block text-xs font-semibold text-slate-400">{student.matricule || "Matricule non renseigné"}</span>
                      </td>
                      <td className="px-3 py-3">{sexLabel(student.sexe)}</td>
                      {mixedSubclasses.get(group.key) && <td className="px-3 py-3 text-slate-600">{mixedSubclasses.get(group.key)?.get(student.id)}</td>}
                      {weekDateKeys.map((dateKey) => {
                        const state = stateOf(student.id, dateKey);
                        const record = recordInPause(shownAttendanceRecord(attendanceByStudentDate.get(passageKey(student.id, dateKey)), connection), state);
                        const empty = emptyDayLabel(state);
                        return (
                          <td key={`${student.id}-${dateKey}`} className="px-3 py-3 text-center align-middle">
                            <div className="flex min-h-10 flex-col items-center justify-center">
                              {isJustified(record, state) ? (
                                <span className="inline-flex items-center justify-center whitespace-nowrap rounded bg-blue-50 px-2 py-1 text-center text-xs font-bold text-blue-800" data-etat-jour="justified">{emptyDayLabel("justified")}</span>
                              ) : record ? (
                                <span className={`inline-flex items-center justify-center rounded px-2 py-1 text-center text-xs font-bold ${record.status === "absent" || record.status === "late" ? "bg-red-50 text-red-700" : "bg-mint/10 text-mint"}`}>
                                  {weekStatusLabel(record.status, student.sexe)}
                                </span>
                              ) : state === "absent" ? (
                                <span className="inline-flex items-center justify-center rounded bg-red-50 px-2 py-1 text-center text-xs font-bold text-red-700" data-absent-jour-passe>{weekStatusLabel("absent", student.sexe)}</span>
                              ) : empty !== "—" ? (
                                <span className={`inline-flex items-center justify-center rounded px-2 py-1 text-center text-xs font-bold ${state === "to_verify" ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-600"}`} data-etat-jour={state}>{empty}</span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                              {record?.source === "manual" && <span className="mt-1 block text-center text-[11px] font-semibold text-slate-400">Manuel</span>}
                              <DepartureText departures={departuresOf(student.id, dateKey)} gender={student.sexe} className="mt-1 max-w-[150px]" />
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                {group.students.length > 0 && <tfoot className="border-t-2 border-slate-300 font-bold text-ink">
                  {TOTAL_ROWS.map(({ key, label }) => <tr key={key} className="border-b border-slate-200 bg-emerald-50" data-presence-total={key}>
                    <td /><th scope="row" className={`bg-emerald-50 px-3 py-2 text-center ${FIXED_NAME}`}>{label}</th><td />{mixedSubclasses.get(group.key) && <td />}
                    {weekDateKeys.map((day, index) => <td key={day} className="px-3 py-2 text-center">{classTotals.get(group.key)?.[index]?.[key] ?? "—"}</td>)}
                  </tr>)}
                </tfoot>}
              </table>
            </div></ReliefTable>
          </article>
        ))}
      </section>
    </div>
  );
}
