import { countLabel, isPluralCount } from "../../utils/plural";
import { ReliefTable } from "../../modules/dashboard/AccueilRelief";
import { memo, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Download, Plus, RotateCcw, Search } from "lucide-react";
import { requestBiometricOverview, type BiometricPassageRow } from "../../services/provisioning";
import { attendanceStatusLabels, groupStudentPassages, pastSchoolDayFor, weeklyAttendancePdfSections, weeklyDayIsAbsent } from "../../utils/attendancePdf";
import { useCompactControls } from "../../hooks/useSmallPhone";
import type { AttendanceRecord, AttendanceSettings, AttendanceStatus, School, SchoolClassRecord, SchoolSection, SchoolYear, Student } from "../../types";
import { canonicalOperationalClasses, studentBelongsToOperationalClass } from "../../services/schoolSubclasses";
import { pdfSection, renderAcadPdfPreview } from "../../utils/pdf";
import { attendanceSchoolDayFromDate, attendanceSchoolDayLabels, resolveAllAttendanceSchoolDays, resolveAttendanceSchoolDays } from "../../utils/attendance";
import { getSchoolSections, schoolSectionLabels } from "../../utils/schoolConfig";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { loadErrorMessage } from "../../utils/refreshErrors";

type ManualAttendanceInput = {
  studentId: string;
  attendanceDate: string;
  status: AttendanceStatus;
  manualReason: string;
};

type ManualAttendanceSaveResult = {
  created: number;
  existing: number;
  failed: number;
};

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
  /** Point D (22/12/2026) : passages du terminal d'un jour (heure d'arrivée), lus par le serveur. Remplaçable pour les essais. */
  loadDayPassages?: (schoolId: string, date: string) => Promise<BiometricPassageRow[]>;
};

/** Passages du jour lus par la lecture « biometric-overview » qui existe déjà (élèves des sections du compte seulement). */
async function defaultLoadDayPassages(schoolId: string, date: string) {
  const overview = await requestBiometricOverview({ schoolId, date });
  return overview.passages ?? [];
}

const manualReasons = ["panne du terminal", "coupure d'électricité", "doigt blessé", "empreinte non reconnue", "élève non enrôlé", "autre"];
const statusLabels = attendanceStatusLabels;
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
/** Lot « Présence rapide » : redessiné seulement si ses données changent (pas à chaque changement d'onglet). */
export const DisciplineAttendanceDrawer = memo(DisciplineAttendanceView);

function DisciplineAttendanceView({ students, attendance, classRecords = noClassRecords, allowedSections, classesError, settings, school, year, onSaveManualAttendance, onShowWeek, loadDayPassages = defaultLoadDayPassages }: DisciplineAttendanceDrawerProps) {
  const compact = useCompactControls();
  const [weekStart, setWeekStart] = useState(() => formatDateKey(startOfWeek(new Date())));
  const [selectedSection, setSelectedSection] = useState<AttendanceSectionFilter>("all");
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedOption, setSelectedOption] = useState("");
  const [search, setSearch] = useState("");
  const [manualStudentIds, setManualStudentIds] = useState<string[]>([]);
  const [manualStudentSearch, setManualStudentSearch] = useState("");
  const [manualDate, setManualDate] = useState(() => formatDateKey(new Date()));
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>("present");
  const [manualReason, setManualReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const todayKey = formatDateKey(new Date());

  useEffect(() => {
    setManualStudentIds((current) => current.filter((id) => students.some((student) => student.id === id)));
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
  // Lot « Présence rapide » : les premières classes (≈ 40 élèves) s'affichent tout de suite, les suivantes juste après,
  // par petits morceaux, sans bloquer l'écran ; rien ne change dans ce que l'on voit une fois tout dessiné.
  const [shownGroups, setShownGroups] = useState(() => groupsForStudents(groupedStudents, FIRST_STUDENTS));
  useEffect(() => { setShownGroups(groupsForStudents(groupedStudents, FIRST_STUDENTS)); }, [groupedStudents]);
  useEffect(() => {
    if (shownGroups >= groupedStudents.length) return undefined;
    const timer = window.setTimeout(() => setShownGroups((count) => Math.max(count + 1, groupsForStudents(groupedStudents, studentsIn(groupedStudents, count) + NEXT_STUDENTS))), 0);
    return () => window.clearTimeout(timer);
  }, [shownGroups, groupedStudents]);
  const hasManualStudentSearch = normalizeSearch(manualStudentSearch).length > 0;
  // Point A3 (22/12/2026) : la recherche affiche des CLASSES, chacune avec ses élèves (toute la classe si la recherche
  // désigne la classe, sinon les élèves trouvés), pour cocher toute une classe d'un coup puis décocher les absents.
  const manualClassResults = useMemo(() => {
    const normalizedSearch = normalizeSearch(manualStudentSearch);
    if (!normalizedSearch) return [];
    const scoped = students
      .filter((student) => selectedSection === "all" || classSection(studentClassName(student)) === selectedSection)
      .filter((student) => !selectedClass || studentClassName(student) === selectedClass)
      .filter((student) => !showOptionFilter || !selectedOption || student.option === selectedOption);
    return groupStudents(scoped).flatMap((group) => {
      const classText = `${group.className} ${group.option !== "—" ? group.option : ""}`.toLocaleLowerCase("fr");
      if (classText.includes(normalizedSearch)) return [group];
      const found = group.students.filter((student) => [student.nom, student.postnom, student.prenom, studentFullName(student), student.matricule]
        .filter(Boolean).join(" ").toLocaleLowerCase("fr").includes(normalizedSearch));
      return found.length ? [{ ...group, students: found }] : [];
    });
  }, [manualStudentSearch, selectedClass, selectedOption, selectedSection, showOptionFilter, students]);
  const selectedManualStudents = useMemo(
    () => manualStudentIds.map((studentId) => students.find((student) => student.id === studentId)).filter((student): student is Student => Boolean(student)),
    [manualStudentIds, students],
  );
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

  function toggleManualClass(groupStudentIds: string[], select: boolean) {
    setManualStudentIds((current) => select
      ? [...current, ...groupStudentIds.filter((id) => !current.includes(id))]
      : current.filter((id) => !groupStudentIds.includes(id)));
  }

  function toggleManualStudent(studentId: string) {
    setManualStudentIds((current) =>
      current.includes(studentId) ? current.filter((item) => item !== studentId) : [...current, studentId],
    );
  }

  async function saveManualAttendance() {
    setError("");
    setSuccess("");
    if (manualStudentIds.length === 0 || !manualDate || !manualReason) {
      setError("Sélectionnez au moins un élève, une date et un motif.");
      return;
    }
    if (manualDate > todayKey) {
      setError("Impossible d'enregistrer une présence pour une date future.");
      return;
    }
    setSaving(true);
    try {
      const result = await onSaveManualAttendance(
        manualStudentIds.map((studentId) => ({
          studentId,
          attendanceDate: manualDate,
          status: manualStatus,
          manualReason,
        })),
      );
      if (result.created === 0 && result.existing === 0 && result.failed > 0) {
        setError(`${countLabel(result.failed, "présence")} ${isPluralCount(result.failed) ? "n'ont pas pu être enregistrées" : "n'a pas pu être enregistrée"}.`);
        return;
      }
      setManualStudentIds([]);
      setManualStudentSearch("");
      setManualDate(todayKey);
      setManualStatus("present");
      setManualReason("");
      const summaryParts = [];
      if (result.created > 0) summaryParts.push(`${countLabel(result.created, "présence enregistrée", "présences enregistrées")} avec succès`);
      if (result.existing > 0) summaryParts.push(countLabel(result.existing, "présence déjà enregistrée", "présences déjà enregistrées"));
      if (result.failed > 0) summaryParts.push(countLabel(result.failed, "échec"));
      setSuccess(summaryParts.length > 0 ? `${summaryParts.join(". ")}.` : "Présence enregistrée avec succès.");
    } catch (saveError) {
      setError(userFacingError(saveError, "Impossible d'enregistrer la présence manuelle."));
    } finally {
      setSaving(false);
    }
  }

  async function exportAttendancePdf() {
    // Lot lectures 2 : une semaine ancienne encore en cours de lecture est attendue, pour un PDF complet.
    let weekRecords: AttendanceRecord[] = [];
    try { weekRecords = onShowWeek ? await onShowWeek(shownWeekKeys) : []; }
    catch (loadError) { setError(loadErrorMessage(loadError)); return; }
    const recordsForPdf = new Map(attendanceByStudentDate);
    weekRecords.forEach((record) => { if (!recordsForPdf.has(`${record.studentId}__${record.attendanceDate}`)) recordsForPdf.set(`${record.studentId}__${record.attendanceDate}`, record); });
    // Point D (22/12/2026) : chaque jour affiche l'heure d'arrivée (1er passage qui compte) ; départ reporté à 2027.
    // Les passages sont lus jour par jour ; si la lecture échoue, la case garde le libellé de la présence enregistrée.
    const dayPassages = await Promise.all(weekDateKeys.map((dateKey) => loadDayPassages(school.id, dateKey).catch(() => [] as BiometricPassageRow[])));
    const passagesForPdf = groupStudentPassages(dayPassages.flat());
    const sections = weeklyAttendancePdfSections({
      groups: groupedStudents,
      // « Absent » sans aucun passage : jour de cours déjà passé (même règle que l'écran, pastSchoolDayFor).
      days: weekDateKeys.map((key, dayIndex) => ({
        key,
        label: `${attendanceSchoolDayLabels[attendanceSchoolDayFromDate(weekDates[dayIndex]) ?? "monday"]} ${weekDates[dayIndex].toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}`,
        pastSchoolDay: (group: { students: Student[] }) => pastSchoolDayFor(key, todayKey, settings, group.students),
      })),
      studentName: studentFullName,
      records: recordsForPdf,
      passages: passagesForPdf,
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

  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-500">Semaine</p>
            <h2 className="break-words text-lg font-bold text-ink">{periodLabel}</h2>
          </div>
          {/* Point A1 (22/12/2026) : les trois boutons sur UNE ligne, même à 320 px (flèches seules sur téléphone). */}
          <div className="flex min-w-0 flex-nowrap gap-2" data-semaine-boutons>
            <button onClick={() => setWeekStart(formatDateKey(addDays(parseLocalDate(weekStart), -7)))} className="secondary-button shrink-0 justify-center px-3 md:px-4" type="button" aria-label="Semaine précédente" title="Semaine précédente">
              <ChevronLeft className="h-4 w-4" /> <span className="hidden md:inline">Précédente</span>
            </button>
            <button onClick={() => setWeekStart(formatDateKey(startOfWeek(new Date())))} className="secondary-button min-w-0 flex-1 justify-center whitespace-nowrap px-3 md:flex-none md:px-4" type="button">
              <RotateCcw className="hidden h-4 w-4 shrink-0 min-[360px]:block" /> Semaine actuelle
            </button>
            <button onClick={() => setWeekStart(formatDateKey(addDays(parseLocalDate(weekStart), 7)))} className="secondary-button shrink-0 justify-center px-3 md:px-4" type="button" aria-label="Semaine suivante" title="Semaine suivante">
              <span className="hidden md:inline">Suivante</span> <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="grid gap-2 min-w-0 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="input pl-10"
              placeholder="Nom, matricule ou classe"
            />
          </label>
          {/* Point A2 (22/12/2026) : sections, classes, options et PDF sur UNE ligne ; mots courts et « PDF » en icône sur téléphone. */}
          <div className="flex min-w-0 flex-nowrap gap-1.5 md:contents" data-presence-filtres>
            <select
              value={selectedSection}
              onChange={(event) => {
                setSelectedSection(event.target.value as AttendanceSectionFilter);
                setSelectedClass("");
                setSelectedOption("");
              }}
              className="input min-w-0 flex-1 truncate max-md:appearance-none max-md:px-1 max-md:text-center max-md:text-xs"
              aria-label="Section"
            >
              <option value="all">{compact ? "Sections" : sectionLabels.all}</option>
              {sectionChoices.map((section) => (
                <option key={section} value={section}>{sectionLabels[section]}</option>
              ))}
            </select>
            <select value={selectedClass} onChange={(event) => setSelectedClass(event.target.value)} className="input min-w-0 flex-1 truncate max-md:appearance-none max-md:px-1 max-md:text-center max-md:text-xs" aria-label="Classe">
              <option value="">{compact ? "Classes" : "Toutes les classes"}</option>
              {classes.map((className) => (
                <option key={className} value={className}>{className}</option>
              ))}
            </select>
            {showOptionFilter && (
              <select value={selectedOption} onChange={(event) => setSelectedOption(event.target.value)} className="input min-w-0 flex-1 truncate max-md:appearance-none max-md:px-1 max-md:text-center max-md:text-xs" aria-label="Option">
                <option value="">{compact ? "Options" : "Toutes les options"}</option>
                {options.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            )}
            {!showOptionFilter && <div className="hidden md:block" aria-hidden="true" />}
            <button onClick={exportAttendancePdf} className="pdf-export-button shrink-0 max-md:w-10 max-md:px-0" type="button" aria-label="PDF" title="PDF">
              <Download className="h-4 w-4" /> <span className="max-md:sr-only">PDF</span>
            </button>
          </div>
        </div>
      </div>

      <section className="grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-mint" />
          <h2 className="font-bold text-ink">Présence manuelle exceptionnelle</h2>
        </div>
        <div className="grid gap-3">
          <div className="grid gap-2 min-w-0 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <label className="relative min-w-0">
              <span className="sr-only">La recherche affiche les classes trouvées, chacune avec ses élèves.</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={manualStudentSearch}
                onChange={(event) => setManualStudentSearch(event.target.value)}
                className="input pl-10"
                placeholder="Classe ou élève"
              />
            </label>
            <input value={manualDate} onChange={(event) => setManualDate(event.target.value)} className="input" max={todayKey} type="date" aria-label="Date" />
            <select value={manualStatus} onChange={(event) => setManualStatus(event.target.value as AttendanceStatus)} className="input" aria-label="Statut">
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <select value={manualReason} onChange={(event) => setManualReason(event.target.value)} className="input" required aria-label="Motif">
              <option value="" disabled hidden>Motif</option>
              {manualReasons.map((reason) => (
                <option key={reason} value={reason}>{reason}</option>
              ))}
            </select>
            <button onClick={saveManualAttendance} disabled={saving || manualStudentIds.length === 0 || !manualDate || !manualReason} className="primary-button justify-center self-end disabled:cursor-not-allowed disabled:opacity-50" type="button">
              <Plus className="h-4 w-4" /> Enregistrer
            </button>
          </div>
          {hasManualStudentSearch && (
            <div className="grid max-h-96 gap-2 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-2" data-presence-manuelle-classes>
              {manualClassResults.map((group) => {
                const ids = group.students.map((student) => student.id);
                const checkedCount = ids.filter((id) => manualStudentIds.includes(id)).length;
                const allChecked = checkedCount === ids.length && ids.length > 0;
                const title = `${group.className}${group.option !== "—" ? ` - ${group.option}` : ""}`;
                return (
                  <div key={group.key} className="min-w-0 overflow-hidden rounded border border-slate-200 bg-white" data-presence-manuelle-classe>
                    <label className="flex cursor-pointer items-center gap-3 border-b border-slate-200 bg-slate-100 px-3 py-2 text-sm">
                      <input
                        checked={allChecked}
                        ref={(node) => { if (node) node.indeterminate = checkedCount > 0 && !allChecked; }}
                        onChange={() => toggleManualClass(ids, !allChecked)}
                        className="h-4 w-4 shrink-0 accent-mint"
                        type="checkbox"
                        aria-label={`Cocher toute la classe ${title}`}
                      />
                      <span className="min-w-0 flex-1 break-words font-bold text-ink">{title}</span>
                      <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-600">{checkedCount}/{ids.length}</span>
                    </label>
                    <div className="grid min-w-0 sm:grid-cols-2">
                      {group.students.map((student) => {
                        const checked = manualStudentIds.includes(student.id);
                        return (
                          <label key={student.id} className={`flex min-w-0 cursor-pointer items-start gap-3 px-3 py-2 text-sm transition ${checked ? "bg-mint/10" : ""}`}>
                            <input
                              checked={checked}
                              onChange={() => toggleManualStudent(student.id)}
                              className="mt-0.5 h-4 w-4 shrink-0 accent-mint"
                              type="checkbox"
                            />
                            <span className="min-w-0">
                              <span className="block break-words font-semibold text-ink">{studentFullName(student)}</span>
                              <span className="block break-words text-xs font-semibold text-slate-500">{student.matricule || "Matricule non renseigné"}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {manualClassResults.length === 0 && <p className="rounded bg-white p-3 text-sm font-semibold text-slate-500">Aucune classe ni aucun élève trouvé.</p>}
            </div>
          )}
          {selectedManualStudents.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded bg-mint/10 p-3" data-presence-manuelle-cochés>
              <span className="text-sm font-bold text-mint">{countLabel(selectedManualStudents.length, "élève coché", "élèves cochés")}</span>
              <button onClick={() => setManualStudentIds([])} className="secondary-button px-3 py-1 text-xs" type="button">Tout décocher</button>
            </div>
          )}
        </div>
        <ErrorNotice error={error} onRetry={() => void saveManualAttendance()} />
        {success && <p className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{success}</p>}
        <p className="text-xs font-semibold text-slate-500">Source enregistrée : manuel. Aucune empreinte biométrique brute n'est stockée.</p>
      </section>

      <section className="grid min-w-0 gap-4">
        <ErrorNotice error={classesError} load="La liste des classes n'a pas pu être chargée" />
        {groupedStudents.length === 0 && (
          <p className="rounded border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-500">Aucun élève ne correspond à cette sélection.</p>
        )}
        {groupedStudents.slice(0, shownGroups).map((group) => (
          <article key={group.key} className="min-w-0 overflow-hidden rounded border border-slate-200 bg-white shadow-sm" style={OFFSCREEN_CLASS_STYLE} data-attendance-class>
            <div className="border-b border-slate-200 p-4">
              <h2 className="break-words font-bold text-ink">{group.className}{group.option !== "—" ? ` - ${group.option}` : ""}</h2>
              <p className="mt-1 text-sm font-semibold text-slate-500">{countLabel(group.students.length, "élève")}</p>
            </div>
            <ReliefTable simple><div className="overflow-x-auto">
              <table className="min-w-[980px] w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-3">N°</th>
                    <th className="px-3 py-3">Nom et post-nom</th>
                    <th className="px-3 py-3">Classe</th>
                    <th className="px-3 py-3">Option</th>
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
                      <td className="px-3 py-3 font-semibold text-ink">
                        {studentFullName(student)}
                        <span className="block text-xs font-semibold text-slate-400">{student.matricule || "Matricule non renseigné"}</span>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{studentClassName(student)}</td>
                      <td className="px-3 py-3 text-slate-600">{studentOption(student)}</td>
                      {weekDateKeys.map((dateKey) => {
                        const record = attendanceByStudentDate.get(`${student.id}__${dateKey}`);
                        // Décision de Pacifique (22/12/2026, « comme le PDF ») : même règle que la fiche de la semaine,
                        // à l'affichage seulement. Une arrivée comptée écrit toujours une présence : l'écran lit les présences.
                        const absent = weeklyDayIsAbsent(record, undefined, pastSchoolDayFor(dateKey, todayKey, settings, group.students));
                        return (
                          <td key={`${student.id}-${dateKey}`} className="px-3 py-3 text-center align-middle">
                            <div className="flex min-h-10 flex-col items-center justify-center">
                              {record ? (
                                <span className={`inline-flex items-center justify-center rounded px-2 py-1 text-center text-xs font-bold ${record.status === "absent" || record.status === "late" ? "bg-red-50 text-red-700" : "bg-mint/10 text-mint"}`}>
                                  {statusLabels[record.status]}
                                </span>
                              ) : absent ? (
                                <span className="inline-flex items-center justify-center rounded bg-red-50 px-2 py-1 text-center text-xs font-bold text-red-700" data-absent-jour-passe>Absent</span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                              {record?.source === "manual" && <span className="mt-1 block text-center text-[11px] font-semibold text-slate-400">Manuel</span>}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div></ReliefTable>
          </article>
        ))}
      </section>
    </div>
  );
}
