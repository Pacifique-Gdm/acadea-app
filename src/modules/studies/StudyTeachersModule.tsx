import { countLabel, plural } from "../../utils/plural";
import { ReliefTable } from "../dashboard/AccueilRelief";


import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { AdminDrawer, MultiSelectDropdown } from "../../components/ui";
import type { AppUser, School, SchoolYear } from "../../types";
import { ASSIGNMENT_DEACTIVATION_CONFIRMATION, assignmentDeactivationConfirmed, hasActiveSubjectClassConflict, pedagogicalAssignmentSaveErrorMessage, SUBJECT_RENAME_CONFIRMATION, subjectRenameConfirmed, teacherWorkload, validateWeeklyPeriods } from "./studyAssignments";
import { createStudySubject, renameStudySubject } from "./studyService";
import { saveStudyAssignmentsServer, setStudyAssignmentActiveServer } from "../../services/studyAssignmentMutations";
import type { AssignmentSessionPattern, PedagogicalAssignment, StudyTeacher } from "./studyTypes";
import type { useStudyData } from "./useStudyData";
import { TeacherAvailabilityDrawer, TeacherAvailabilitySummary } from "./TeacherAvailabilityDrawer";
import { classesWithEnrolledStudents } from "../../services/schoolSubclasses";
import { primaryTeacherSections, studyClassSection, subjectAppliesToClass } from "./teacherAssignmentScope";
import { schoolSectionLabels } from "../../utils/schoolConfig";
import { schoolOptionDisplayName } from "../../utils/schoolOptions";
import { sectionsAvailableToUser, userSectionIds } from "../../utils/userSections";
import { replaceStudySubjectFeedbackTimer } from "./studySubjectFeedback";
import { resolveAttendanceSchoolDays } from "../../utils/attendance";
import { teacherCardAssignments } from "./studyPersonnel";
import { assignmentClassDisplayName, assignmentOptionChoices, assignmentScopeLabel, baseStudyClassId, logicalStudyClasses, normalizedAssignmentScope, operationalTitularClasses, optionClassesForBaseClass, retainAssignmentClassScopes, validateAssignmentClassSelection, type AssignmentClassScope, type AssignmentClassSelection, type CourseScope } from "./studyCourseScope";
import { canonicalAssignmentBlockSizes, validateAssignmentSessionPattern, weeklyPeriodsFromBlocks } from "./assignmentSessionPattern";
import { maxConsecutiveCoursePeriods } from "./studySchedule";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

export const ASSIGNMENT_BLOCK_SIZE_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

export function StudyTeachersModule({ user, school, year, data }: { user: AppUser; school: School; year: SchoolYear; data: ReturnType<typeof useStudyData> }) {
  const { teachers, subjects, classes, sourceClasses, students, assignments, error: realtimeError } = data;
  const [selectedTeacher, setSelectedTeacher] = useState<StudyTeacher>();
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [availabilityTeacher, setAvailabilityTeacher] = useState<StudyTeacher>();
  const [editingAssignment, setEditingAssignment] = useState<PedagogicalAssignment>();
  const [teacherId, setTeacherId] = useState("");
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [classScopes, setClassScopes] = useState<Record<string, AssignmentClassScope>>({});
  const [weeklyPeriods, setWeeklyPeriods] = useState("1");
  const [sessionMode, setSessionMode] = useState<"normal" | "blocks">("normal");
  const [sessionBlocks, setSessionBlocks] = useState<number[]>([1]);
  const [titularClassIds, setTitularClassIds] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [newSubject, setNewSubject] = useState("");
  const [renamingSubjectId, setRenamingSubjectId] = useState("");
  const [renamedSubject, setRenamedSubject] = useState("");
  const [renameConfirmation, setRenameConfirmation] = useState("");
  const [deactivatingAssignment, setDeactivatingAssignment] = useState<PedagogicalAssignment>();
  const [deactivationConfirmation, setDeactivationConfirmation] = useState("");
  const [subjectFeedback, setSubjectFeedback] = useState<{ type: "success" | "error"; message: string }>();
  const subjectFeedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const activeTeachers = useMemo(() => teachers.filter((teacher) => teacher.status === "active"), [teachers]);
  const availableSections = useMemo(() => sectionsAvailableToUser(user, school), [school, user]);
  const selectedAssignmentTeacher = useMemo(() => activeTeachers.find((teacher) => teacher.id === teacherId), [activeTeachers, teacherId]);
  const teacherSections = useMemo(() => userSectionIds(selectedAssignmentTeacher ?? {}).filter((section) => availableSections.includes(section)), [availableSections, selectedAssignmentTeacher]);
  const assignmentOperationalClasses = useMemo(() => classesWithEnrolledStudents(classes, students, school.id, year.id).filter(item => teacherSections.includes(studyClassSection(item))), [classes, school.id, students, teacherSections, year.id]);
  const assignmentClasses = useMemo(() => logicalStudyClasses(assignmentOperationalClasses, sourceClasses).map((item) => ({ ...item, name: assignmentClassDisplayName(item) })), [assignmentOperationalClasses, sourceClasses]);
  const assignmentScopeClasses = useMemo(() => [...assignmentClasses, ...sourceClasses, ...assignmentOperationalClasses], [assignmentClasses, assignmentOperationalClasses, sourceClasses]);
  const assignmentClassSelections = useMemo<AssignmentClassSelection[]>(() => classIds.map((classId) => {
    const scope = classScopes[classId];
    return scope?.courseScope ? { classId, courseScope: scope.courseScope, targetOptionIds: scope.targetOptionIds } : { classId };
  }), [classIds, classScopes]);
  const titularClassChoices = useMemo(() => operationalTitularClasses(assignmentClassSelections, assignmentScopeClasses), [assignmentClassSelections, assignmentScopeClasses]);
  const primaryMode = teacherSections.length === 1 && primaryTeacherSections.includes(teacherSections[0]);
  const applicableSubjects = useMemo(() => subjects.filter(item => item.active && (!classIds[0] || subjectAppliesToClass(item, assignmentClasses.find(current => current.id === classIds[0])!))), [assignmentClasses, classIds, subjects]);

  const teacherRows = useMemo(() => teachers.filter((teacher) => teacher.status === "active").map((teacher) => {
    const activeAssignments = assignments.filter((item) => item.teacherId === teacher.id && item.active);
    return {
      teacher,
      subjects: [...new Set(activeAssignments.map((item) => subjects.find((subject) => subject.id === item.subjectId)?.name).filter(Boolean))].join(", ") || "Aucune",
      classes: [...new Set(activeAssignments.map((item) => { const name = assignmentScopeClasses.find((schoolClass) => schoolClass.id === item.classId)?.name; const scope = assignmentScopeLabel(item, assignmentScopeClasses); return name ? `${name}${scope ? ` (${scope})` : ""}` : undefined; }).filter(Boolean))].join(", ") || "Aucune",
      titularClasses: [...new Set(data.titulars.filter((item) => item.teacherId === teacher.id && item.active).map((item) => classes.find((schoolClass) => schoolClass.id === item.classId)?.name).filter(Boolean))].join(", ") || "—",
      count: activeAssignments.length,
      workload: teacherWorkload(teacher.id, assignments),
    };
  }), [assignmentScopeClasses, assignments, classes, data.titulars, subjects, teachers]);
  const archivedTeachers = useMemo(() => teachers.filter((teacher) => teacher.status === "inactive"), [teachers]);
  const schoolDays = useMemo(() => resolveAttendanceSchoolDays(data.attendanceSettings), [data.attendanceSettings]);
  const maximumBlockSize = useMemo(() => Math.min(6, Math.max(1, maxConsecutiveCoursePeriods(data.periods))), [data.periods]);
  const blockWeeklyPeriods = useMemo(() => weeklyPeriodsFromBlocks(sessionBlocks), [sessionBlocks]);

  function openAssignment(current?: PedagogicalAssignment, preselectedTeacher?: StudyTeacher) {
    setEditingAssignment(current);
    const nextTeacherId = current?.teacherId ?? preselectedTeacher?.id ?? "";
    setTeacherId(nextTeacherId);
    setSubjectIds(current?.subjectId ? [current.subjectId] : []);
    const currentClass = current ? assignmentScopeClasses.find((item) => item.id === current.classId) : undefined;
    const currentBaseClassId = currentClass ? baseStudyClassId(currentClass) : current?.classId;
    setClassIds(currentBaseClassId ? [currentBaseClassId] : []);
    if (current && currentBaseClassId) {
      const normalized = normalizedAssignmentScope(current, assignmentScopeClasses);
      setClassScopes(normalized.optionIds ? { [currentBaseClassId]: { courseScope: current.courseScope ?? "option", targetOptionIds: normalized.optionIds } } : {});
    } else setClassScopes({});
    setWeeklyPeriods(String(current?.weeklyPeriods ?? 1));
    const legacyBlocks = current && (current.blockSize ?? 1) > 1 ? canonicalAssignmentBlockSizes(current) : undefined;
    const configuredBlocks = current?.sessionPattern?.blocks ?? legacyBlocks;
    setSessionMode(configuredBlocks ? "blocks" : "normal");
    setSessionBlocks(configuredBlocks ? [...configuredBlocks] : [Math.min(current?.weeklyPeriods ?? 1, maximumBlockSize)]);
    const currentSelection: AssignmentClassSelection[] = current && currentBaseClassId
      ? [{ classId: currentBaseClassId, courseScope: current.courseScope, targetOptionIds: normalizedAssignmentScope(current, assignmentScopeClasses).optionIds }]
      : [];
    const currentTitularIds = new Set(operationalTitularClasses(currentSelection, assignmentScopeClasses).map((item) => item.id));
    setTitularClassIds(current ? data.titulars.filter((item) => item.teacherId === nextTeacherId && item.active && currentTitularIds.has(item.classId)).map((item) => item.classId) : []);
    setActive(current?.active ?? true);
    setFeedback("");
    setSubjectFeedback(undefined);
    if (subjectFeedbackTimer.current) clearTimeout(subjectFeedbackTimer.current);
    setAssignmentOpen(true);
  }

  function updateAssignmentClasses(nextClassIds: string[]) {
    setClassScopes((current) => retainAssignmentClassScopes(current, nextClassIds, assignmentScopeClasses, school.schoolOptions));
    setClassIds(nextClassIds);
  }

  useEffect(() => () => {
    if (subjectFeedbackTimer.current) clearTimeout(subjectFeedbackTimer.current);
  }, []);

  function showSubjectFeedback(type: "success" | "error", message: string) {
    setSubjectFeedback({ type, message });
    subjectFeedbackTimer.current = replaceStudySubjectFeedbackTimer(subjectFeedbackTimer.current, () => {
      setSubjectFeedback(undefined);
      subjectFeedbackTimer.current = undefined;
    });
  }

  useEffect(() => {
    if (!assignmentOpen) return;
    const allowedClassIds = new Set(assignmentClasses.map((item) => item.id));
    setClassIds((current) => {
      const next = current.filter((id) => allowedClassIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [assignmentClasses, assignmentOpen]);

  useEffect(() => {
    if (!assignmentOpen) return;
    setClassScopes((current) => Object.fromEntries(classIds.flatMap((classId) => {
      const baseClass = assignmentClasses.find((item) => item.id === classId);
      const options = optionClassesForBaseClass(baseClass ? [baseClass, ...data.sourceClasses] : data.sourceClasses, classId, school.schoolOptions);
      if (!options.length && !current[classId]?.targetOptionIds.length) return [];
      return [[classId, current[classId] ?? { courseScope: "", targetOptionIds: [] }]];
    })));
  }, [assignmentOpen, assignmentClasses, data.sourceClasses, classIds, school.schoolOptions]);

  useEffect(() => {
    if (!assignmentOpen) return;
    const allowedClassIds = new Set(titularClassChoices.map((item) => item.id));
    setTitularClassIds((current) => {
      const next = current.filter((id) => allowedClassIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [assignmentOpen, titularClassChoices]);

  async function submitAssignment() {
    const periods = sessionMode === "blocks" ? blockWeeklyPeriods : Number(weeklyPeriods);
    const periodError = validateWeeklyPeriods(periods);
    if (periodError) return setFeedback(periodError);
    const sessionPattern: AssignmentSessionPattern | null = sessionMode === "blocks" ? { mode: "blocks", blocks: sessionBlocks } : null;
    const patternError = validateAssignmentSessionPattern(periods, sessionPattern, maximumBlockSize, schoolDays.length);
    if (patternError) return setFeedback(patternError);
    const savedSubjectIds = primaryMode ? applicableSubjects.map(item => item.id) : subjectIds;
    const savedClassIds = primaryMode ? classIds.slice(0, 1) : classIds;
    const classSelections: AssignmentClassSelection[] = savedClassIds.map((classId) => {
      const scope = classScopes[classId];
      return scope?.courseScope ? { classId, courseScope: scope.courseScope, targetOptionIds: scope.targetOptionIds } : { classId };
    });
    if (!teacherId) return setFeedback("L’enseignant est obligatoire.");
    if (teacherSections.length === 0) return setFeedback("Aucune section n’est attribuée à cet enseignant. Configurez d’abord son périmètre.");
    if (savedSubjectIds.length === 0 || savedClassIds.length === 0) return setFeedback("Un cours et une classe sont obligatoires.");
    const scopeError = classSelections.map((selection) => validateAssignmentClassSelection(selection, assignmentScopeClasses, school.schoolOptions)).find(Boolean);
    if (scopeError) return setFeedback(scopeError);
    if (primaryMode && assignments.some(item => item.active && item.teacherId === teacherId && item.classId !== savedClassIds[0])) return setFeedback("En Maternelle/Primaire, un enseignant ne peut gérer qu’une seule classe.");
    const candidates = savedSubjectIds.flatMap((subjectId) => classSelections.map((selection) => ({ schoolId: school.id, schoolYearId: year.id, teacherId, subjectId, ...selection })));
    if (candidates.some((candidate) => hasActiveSubjectClassConflict(assignments, candidate, editingAssignment?.id))) return setFeedback("Ce cours est déjà affecté activement à cette classe.");
    if (titularClassIds.some((classId) => data.titulars.some((item) => item.active && item.classId === classId && item.teacherId !== teacherId))) return setFeedback("Une classe opérationnelle sélectionnée possède déjà un autre titulaire actif.");
    const materializedClasses = assignmentScopeClasses.filter((item, index, all) => (savedClassIds.includes(item.id) || titularClassIds.includes(item.id)) && !sourceClasses.some((current) => current.id === item.id) && all.findIndex((candidate) => candidate.id === item.id) === index);
    setBusy(true); setFeedback("");
    try {
      await saveStudyAssignmentsServer({ schoolId: school.id, schoolYearId: year.id, teacherId, subjectIds: savedSubjectIds, classSelections, legacyClasses: materializedClasses, weeklyPeriods: periods, sessionPattern, titularClassIds, existingTitularIds: data.titulars.filter((item) => item.active && (item.teacherId === teacherId || item.assignmentId === editingAssignment?.id)).map((item) => item.classId), active, currentId: editingAssignment?.id });
      setAssignmentOpen(false);
    } catch (cause) { console.error("Enregistrement de l’affectation impossible.", cause); setFeedback(pedagogicalAssignmentSaveErrorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function submitSubject() {
    if (busy || !newSubject.trim()) return;
    setBusy(true); setSubjectFeedback(undefined);
    if (subjectFeedbackTimer.current) clearTimeout(subjectFeedbackTimer.current);
    try {
      await createStudySubject({ user, schoolId: school.id, schoolYearId: year.id, name: newSubject });
      setNewSubject("");
      showSubjectFeedback("success", "Cours ajouté avec succès.");
    }
    catch (cause) {
      console.error("Ajout du cours impossible.", cause);
      showSubjectFeedback("error", "Impossible d’ajouter ce cours.");
    }
    finally { setBusy(false); }
  }

  function openSubjectRename() {
    const subject = subjects.find((item) => item.id === subjectIds[0]);
    if (!subject || subjectIds.length !== 1) return;
    setRenamingSubjectId(subject.id);
    setRenamedSubject(subject.name);
    setRenameConfirmation("");
    setFeedback("");
  }

  async function submitSubjectRename() {
    if (!subjectRenameConfirmed(renameConfirmation)) return setFeedback(`Saisissez exactement « ${SUBJECT_RENAME_CONFIRMATION} ».`);
    setBusy(true); setFeedback("");
    try {
      await renameStudySubject({ user, schoolId: school.id, schoolYearId: year.id, subjectId: renamingSubjectId, name: renamedSubject });
      setRenamingSubjectId("");
      setRenameConfirmation("");
    } catch (cause) { setFeedback(userFacingError(cause, "Modification du cours impossible.")); }
    finally { setBusy(false); }
  }

  async function submitAssignmentDeactivation() {
    if (!deactivatingAssignment || !assignmentDeactivationConfirmed(deactivationConfirmation)) return;
    setBusy(true); setFeedback("");
    try {
      await setStudyAssignmentActiveServer({ schoolId: deactivatingAssignment.schoolId, schoolYearId: deactivatingAssignment.schoolYearId, assignmentId: deactivatingAssignment.id, active: false });
      setDeactivatingAssignment(undefined);
      setDeactivationConfirmation("");
    } catch (cause) { setFeedback(userFacingError(cause, "Désactivation impossible.")); }
    finally { setBusy(false); }
  }

  return <section className="grid gap-4">
    <div><h1 className="text-2xl font-bold text-ink">Enseignants</h1><p className="text-sm text-slate-600">Enseignants créés par l’Administrateur et affectations pédagogiques.</p></div>
    <div className="flex justify-start"><button className="primary-button" type="button" onClick={() => openAssignment()}><Plus className="h-4 w-4" /> Ajouter une affectation</button></div>
    {(realtimeError || feedback) && <Notice tone="error" role="alert">{realtimeError || feedback}</Notice>}
    <ReliefTable simple><div className="overflow-x-auto rounded border border-slate-200 bg-white shadow-sm"><table className="min-w-[980px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Nom", "Matières", "Classes", "Titulaire de la classe", "Affectations", "Charge", "Statut"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead><tbody>{teacherRows.map(({ teacher, subjects: subjectNames, classes: classNames, titularClasses, count, workload }) => <tr key={teacher.id} className="border-t border-slate-100"><td className="px-3 py-3"><button type="button" onClick={() => setSelectedTeacher(teacher)} className="font-semibold text-blue-700 underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-mint">{teacher.fullName}</button></td><td className="px-3 py-3">{subjectNames}</td><td className="px-3 py-3">{classNames}</td><td className="max-w-56 whitespace-normal px-3 py-3">{titularClasses}</td><td className="px-3 py-3">{count}</td><td className="px-3 py-3">{workload} périodes</td><td className="px-3 py-3">{teacher.status === "active" ? "Actif" : "Inactif"}</td></tr>)}{teacherRows.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-500">Aucun enseignant pour cette année scolaire.</td></tr>}</tbody></table></div></ReliefTable>

    {archivedTeachers.length > 0 && <details className="rounded border border-slate-200 bg-slate-50 p-3"><summary className="cursor-pointer font-semibold text-slate-700">Historique des enseignants archivés ({archivedTeachers.length})</summary><div className="mt-3 grid gap-2">{archivedTeachers.map((teacher) => <button key={teacher.id} type="button" className="rounded border border-slate-200 bg-white p-3 text-left text-sm hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-mint" onClick={() => setSelectedTeacher(teacher)}><span className="font-semibold text-blue-700">{teacher.fullName}</span><span className="block text-slate-500">{countLabel(assignments.filter((item) => item.teacherId === teacher.id).length, "affectation historique", "affectations historiques")}</span></button>)}</div></details>}

    {selectedTeacher && <AdminDrawer title={`Fiche pédagogique — ${selectedTeacher.fullName}`} closeLabel="Fermer la fiche pédagogique" onClose={() => setSelectedTeacher(undefined)}><p className="rounded bg-slate-50 p-3 text-sm"><strong>École :</strong> {school.name}<br/><strong>Année scolaire :</strong> {year.name}<br/>{selectedTeacher.email && <><strong>E-mail :</strong> {selectedTeacher.email}<br/></>}{selectedTeacher.phone && <><strong>Téléphone :</strong> {selectedTeacher.phone}<br/></>}<strong>Statut :</strong> {selectedTeacher.status === "active" ? "Actif" : "Inactif"}</p>{selectedTeacher.status === "active" && <button type="button" className="primary-button w-full justify-center" onClick={() => openAssignment(undefined, selectedTeacher)}><Plus className="h-4 w-4" /> Ajouter affectation</button>}{teacherCardAssignments(selectedTeacher, assignments).map((item) => <article key={item.id} className="rounded border border-slate-200 p-3 text-sm"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{subjects.find((subject) => subject.id === item.subjectId)?.name ?? "Matière inconnue"}</p><p className="text-slate-600">{assignmentScopeClasses.find((schoolClass) => schoolClass.id === item.classId)?.name ?? "Classe inconnue"}{assignmentScopeLabel(item, assignmentScopeClasses) ? ` · ${item.courseScope === "common" ? "Tronc commun" : "Cours d’option"}\u00a0: ${assignmentScopeLabel(item, assignmentScopeClasses)}` : ""} · {item.weeklyPeriods} périodes/semaine · {item.active ? "Active" : "Inactive"}</p></div>{selectedTeacher.status === "active" && <button type="button" aria-label="Modifier l’affectation" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded bg-slate-100" onClick={() => openAssignment(item)}><Pencil className="h-4 w-4" /></button>}</div>{selectedTeacher.status === "active" && item.active && <button type="button" className="mt-2 text-xs font-semibold text-red-700" onClick={() => { setDeactivatingAssignment(item); setDeactivationConfirmation(""); }}>Désactiver</button>}</article>)}<div className="grid gap-2">{selectedTeacher.status === "active" && <button type="button" className="primary-button w-full justify-center" onClick={() => setAvailabilityTeacher(selectedTeacher)}>Configurer disponibilité</button>}<TeacherAvailabilitySummary teacherId={selectedTeacher.id} items={data.availabilities} schoolDays={schoolDays} /></div><p className="text-right font-bold">Charge totale : {teacherWorkload(selectedTeacher.id, assignments)} périodes/semaine</p></AdminDrawer>}

    {availabilityTeacher && <TeacherAvailabilityDrawer user={user} teacher={availabilityTeacher} year={year} items={data.availabilities} schoolDays={schoolDays} onClose={()=>setAvailabilityTeacher(undefined)}/>}

    {assignmentOpen && <AdminDrawer title={editingAssignment ? "Modifier l’affectation" : "Ajouter une affectation"} closeLabel="Fermer le formulaire d’affectation" onClose={() => !busy && setAssignmentOpen(false)}>
      <label className="grid gap-1 text-sm font-semibold">Enseignant<select className="input" value={teacherId} onChange={(event) => { setTeacherId(event.target.value); setClassIds([]); setClassScopes({}); setSubjectIds([]); setTitularClassIds([]); }}><option value="">Sélectionner</option>{activeTeachers.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label>
      <div data-texte className="rounded border border-slate-200 bg-slate-50 p-3 text-sm" aria-live="polite"><strong>{plural(teacherSections.length, "Section attribuée", "Sections attribuées")} :</strong> {teacherSections.length ? teacherSections.map((item) => schoolSectionLabels[item]).join(", ") : "Aucune section attribuée"}</div>
      {primaryMode ? <Notice tone="info">Le titulaire enseigne automatiquement tous les cours applicables à la classe sélectionnée.</Notice> : <MultiSelectDropdown label="Cours" inline options={applicableSubjects.map((item) => ({ value: item.id, label: item.name }))} values={subjectIds} onChange={setSubjectIds} />}
      {!primaryMode && subjectIds.length === 1 && <button type="button" className="secondary-button w-full justify-center" onClick={openSubjectRename}>Modifier le nom du cours sélectionné</button>}
      <div className="grid gap-2 rounded border border-dashed border-slate-300 p-3"><label className="grid gap-1 text-sm font-semibold">Nouveau cours<input className="input" value={newSubject} onChange={(event) => setNewSubject(event.target.value)} /></label><button type="button" className="secondary-button w-full justify-center active:translate-y-px active:scale-[0.99] motion-reduce:transform-none" disabled={busy || !newSubject.trim()} onClick={() => void submitSubject()}><ButtonLoading busy={busy} label="Ajout du cours…" shortLabel="Ajout…">{"Ajouter un cours"}</ButtonLoading></button>{subjectFeedback && <Notice tone={subjectFeedback.type === "error" ? "error" : "info"} role={subjectFeedback.type === "error" ? "alert" : "status"} aria-live="polite">{subjectFeedback.message}</Notice>}</div>
      <MultiSelectDropdown label="Classes" inline options={assignmentClasses.map((item) => ({ value: item.id, label: item.name }))} values={classIds} onChange={updateAssignmentClasses} placeholder="Aucune classe sélectionnée" />
      {classIds.map((classId) => {
        const schoolClass = assignmentClasses.find((item) => item.id === classId);
        const options = assignmentOptionChoices(schoolClass ? [schoolClass, ...data.sourceClasses] : data.sourceClasses, classId, school.schoolOptions)
          .map((item) => ({ ...item, label: schoolOptionDisplayName(school, item.label) }));
        const scope = classScopes[classId];
        if (!schoolClass) return null;
        if (!options.length) return <Notice tone="wait" key={classId}>Aucune option scolaire liée à {schoolClass.name}.{scope?.targetOptionIds.length ? " L’ancienne option reste enregistrée ; elle ne sera pas remplacée automatiquement." : ""}</Notice>;
        if (!scope) return null;
        return <fieldset key={classId} className="grid min-w-0 gap-3 rounded border border-blue-100 bg-blue-50/40 p-3"><legend className="px-1 text-sm font-bold">Organisation du cours — {schoolClass.name}</legend><label className="grid gap-1 text-sm font-semibold">Type de cours<select className="input min-w-0 w-full" value={scope.courseScope} onChange={(event) => setClassScopes((current) => ({ ...current, [classId]: { courseScope: event.target.value as CourseScope, targetOptionIds: [] } }))}><option value="">Choisir</option><option value="common">Tronc commun</option><option value="option">Cours d’option</option></select></label>{scope.courseScope === "common" && <MultiSelectDropdown label="Options concernées" inline options={options.map((item) => ({ value: item.id, label: item.label }))} values={scope.targetOptionIds} onChange={(targetOptionIds) => setClassScopes((current) => ({ ...current, [classId]: { courseScope: "common", targetOptionIds } }))} placeholder="Sélectionner au moins deux options" />}{scope.courseScope === "option" && <label className="grid gap-1 text-sm font-semibold">Option concernée<select className="input min-w-0 w-full" value={scope.targetOptionIds[0] ?? ""} onChange={(event) => setClassScopes((current) => ({ ...current, [classId]: { courseScope: "option", targetOptionIds: event.target.value ? [event.target.value] : [] } }))}><option value="">Choisir</option>{scope.targetOptionIds[0] && !options.some((item) => item.id === scope.targetOptionIds[0]) && <option value={scope.targetOptionIds[0]} disabled>Option historique indisponible</option>}{options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}</fieldset>;
      })}
      <label className="grid gap-1 text-sm font-semibold">Nombre de périodes hebdomadaires<input className="input" type="number" min={1} max={60} step={1} value={sessionMode === "blocks" ? blockWeeklyPeriods : weeklyPeriods} readOnly={sessionMode === "blocks"} aria-readonly={sessionMode === "blocks"} onChange={(event) => setWeeklyPeriods(event.target.value)} /></label>
      <fieldset className="grid min-w-0 gap-3 rounded border border-slate-200 p-3"><legend className="px-1 text-sm font-bold">Organisation des périodes</legend><label className="flex items-center gap-2 text-sm"><input type="radio" name="session-mode" value="normal" checked={sessionMode === "normal"} onChange={() => setSessionMode("normal")} /> Répartition normale</label><label className="flex items-center gap-2 text-sm"><input type="radio" name="session-mode" value="blocks" checked={sessionMode === "blocks"} onChange={() => { setSessionMode("blocks"); if (!sessionBlocks.length) setSessionBlocks([1]); }} /> Blocs consécutifs</label>{sessionMode === "blocks" && <div className="grid min-w-0 gap-3 rounded bg-slate-50 p-3"><div className="grid min-w-0 gap-2">{sessionBlocks.map((block, index) => <div key={`${index}-${block}`} className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><label className="grid min-w-0 gap-1 text-sm font-semibold">Bloc {index + 1}<select className="input min-w-0 w-full" aria-label={`Taille du bloc ${index + 1}`} value={block} onChange={(event) => setSessionBlocks((current) => current.map((value, currentIndex) => currentIndex === index ? Number(event.target.value) : value))}>{ASSIGNMENT_BLOCK_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size} période{size > 1 ? "s" : ""}</option>)}</select></label><button type="button" className="secondary-button self-end justify-center" aria-label={`Supprimer le bloc ${index + 1}`} disabled={sessionBlocks.length === 1} onClick={() => setSessionBlocks((current) => current.filter((_, currentIndex) => currentIndex !== index))}>Supprimer le bloc</button></div>)}</div><button type="button" className="secondary-button w-full justify-center" disabled={sessionBlocks.length >= schoolDays.length} onClick={() => setSessionBlocks((current) => [...current, 1])}><Plus className="h-4 w-4" /> Ajouter un bloc</button><p className="text-sm font-semibold text-slate-700">Répartition : {sessionBlocks.length ? sessionBlocks.join(" + ") : "0"} = {blockWeeklyPeriods} périodes/semaine</p></div>}</fieldset>
      <MultiSelectDropdown label="Titulaire de la classe (facultatif)" inline options={titularClassChoices.map((item) => ({ value: item.id, label: item.name }))} values={titularClassIds} onChange={setTitularClassIds} placeholder={classIds.length ? "Aucune classe titulaire" : "Sélectionnez d’abord les classes"} disabled={classIds.length === 0} />
      {editingAssignment && <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Affectation active</label>}<ErrorNotice error={feedback} /><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setAssignmentOpen(false)}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy || !teacherId || teacherSections.length === 0} onClick={() => void submitAssignment()}><ButtonLoading busy={busy} label="Enregistrement du cours…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading></button></ButtonBar>
    </AdminDrawer>}
    {renamingSubjectId && <AdminDrawer title="Modifier le nom du cours" closeLabel="Fermer" onClose={() => !busy && setRenamingSubjectId("")}><label className="grid gap-1 text-sm font-semibold">Nouveau nom<input className="input" value={renamedSubject} onChange={(event) => setRenamedSubject(event.target.value)} /></label><p className="text-sm text-slate-600">Pour confirmer, saisissez exactement <strong>{SUBJECT_RENAME_CONFIRMATION}</strong>.</p><input className="input" aria-label="Confirmation du renommage" value={renameConfirmation} onChange={(event) => setRenameConfirmation(event.target.value)} autoComplete="off" /><ErrorNotice error={feedback} /><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setRenamingSubjectId("")}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy || !renamedSubject.trim() || !subjectRenameConfirmed(renameConfirmation)} onClick={() => void submitSubjectRename()}><ButtonLoading busy={busy} label="Modification du cours…" shortLabel="Modification…">{"Modifier"}</ButtonLoading></button></ButtonBar></AdminDrawer>}
    {deactivatingAssignment && <AdminDrawer title="Désactiver le cours" closeLabel="Fermer" onClose={() => !busy && setDeactivatingAssignment(undefined)}><p className="text-sm text-slate-600">Pour confirmer la désactivation, saisissez manuellement : <strong>{ASSIGNMENT_DEACTIVATION_CONFIRMATION}</strong></p><input className="input" aria-label="Confirmation de la désactivation du cours" value={deactivationConfirmation} onChange={(event) => setDeactivationConfirmation(event.target.value)} autoComplete="off" /><ErrorNotice error={feedback} /><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setDeactivatingAssignment(undefined)}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy || !assignmentDeactivationConfirmed(deactivationConfirmation)} onClick={() => void submitAssignmentDeactivation()}><ButtonLoading busy={busy} label="Désactivation du cours…" shortLabel="Désactivation…">{"Désactiver le cours"}</ButtonLoading></button></ButtonBar></AdminDrawer>}
  </section>;
}
