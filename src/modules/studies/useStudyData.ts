import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppUser, AttendanceSettings, School, Student } from "../../types";
import { subscribeToStudyData, subscribeToStudyStudents } from "./studyService";
import type { ClassTitular, PedagogicalAssignment, SchedulePeriod, StudyClass, StudyRoom, StudySubject, StudyTeacher, TeacherAvailability, Timetable, TimetableEntry } from "./studyTypes";
import { getStudentSection } from "../../utils/studentClasses";
import { filterByAllowedSections, isSectionAllowed, userSectionIds } from "../../utils/userSections";
import { visibilitySections } from "../../utils/sectionAuthority";
import { canonicalOperationalClasses } from "../../services/schoolSubclasses";
import { assignmentsForClasses } from "./studyAssignments";
import { currentTimetableEntries } from "./studyScope";
import { completedStudyTimetables } from "./studySchedule";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { useTeacherReadScope } from "../../hooks/useTeacherReadScope";

export function useStudyData(user: AppUser, schoolId: string, schoolYearId: string, refreshToken = 0, includeStudents = true, school?: Pick<School, "educationLevels" | "schoolType">) {
  // 11/12/2026 : sections à voir (vide = toute l'école) ; une classe de section inconnue reste cachée aux autres comptes.
  const sectionScope = useMemo(() => school ? visibilitySections(user, school) : userSectionIds(user), [school, user]);
  // 14/12/2026 : comptes enseignants lus selon les sections du compte (une nouvelle écoute si ce périmètre change).
  const teacherScope = useTeacherReadScope(user, school);
  const scope = `${user.id}:${user.role}:${schoolId}:${schoolYearId}:${userSectionIds(user).join(",")}`;
  const [dataScope, setDataScope] = useState(scope);
  const [teachers,setTeachers]=useState<StudyTeacher[]>([]),[subjects,setSubjects]=useState<StudySubject[]>([]),[classes,setClasses]=useState<StudyClass[]>([]),[students,setStudents]=useState<Student[]>([]),[assignments,setAssignments]=useState<PedagogicalAssignment[]>([]),[titulars,setTitulars]=useState<ClassTitular[]>([]),[availabilities,setAvailabilities]=useState<TeacherAvailability[]>([]),[periods,setPeriods]=useState<SchedulePeriod[]>([]),[timetables,setTimetables]=useState<Timetable[]>([]),[timetableEntries,setTimetableEntries]=useState<TimetableEntry[]>([]),[rooms,setRooms]=useState<StudyRoom[]>([]);
  const [studentsReady,setStudentsReady]=useState(false);
  const studentsScope = useRef(scope);
  const [attendanceSettings,setAttendanceSettings]=useState<AttendanceSettings>();
  const [error,setError]=useState("");
  const { token: loadRetryToken, retry } = useLoadRetry(Boolean(error));
  const [loadedSources, setLoadedSources] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let active = true;
    setDataScope(scope);
    setTeachers([]); setSubjects([]); setClasses([]); setAssignments([]); setTitulars([]);
    setAvailabilities([]); setPeriods([]); setTimetables([]); setTimetableEntries([]); setRooms([]);
    setAttendanceSettings(undefined);
    setLoadedSources(new Set());
    setError("");
    const mark = <T,>(source: string, setter: (items: T[]) => void) => (items: T[]) => {
      if (!active) return;
      setter(items);
      setLoadedSources((current) => current.has(source) ? current : new Set(current).add(source));
    };
    const unsubscribes = subscribeToStudyData({
      user, schoolId, schoolYearId, teacherScope, includeStudents: false,
      onTeachers: mark("teachers", setTeachers),
      onSubjects: mark("subjects", setSubjects),
      onClasses: mark("classes", setClasses),
      onStudents: mark("students", setStudents),
      onAssignments: mark("assignments", setAssignments),
      onTitulars: mark("titulars", setTitulars),
      onAvailabilities: mark("availabilities", setAvailabilities),
      onPeriods: mark("periods", setPeriods),
      onTimetables: mark("timetables", (items: Timetable[]) => setTimetables(completedStudyTimetables(items))),
      onTimetableEntries: mark("timetableEntries", setTimetableEntries),
      onRooms: mark("rooms", setRooms),
      onAttendanceSettings: (items) => {
        if (!active) return;
        setAttendanceSettings(items[0]);
        setLoadedSources((current) => current.has("attendanceSettings") ? current : new Set(current).add("attendanceSettings"));
      },
      onError: (cause) => { if (active) setError(loadErrorMessage(cause)); },
    });
    return () => { active = false; unsubscribes.forEach((unsubscribe) => unsubscribe()); };
  }, [refreshToken, schoolId, schoolYearId, user, scope, loadRetryToken, teacherScope]);
  useEffect(() => {
    let active = true;
    // 25/12/2026 : la liste connue reste pendant une relecture (sinon les chiffres de l'Accueil bougent au retour de « Élèves »).
    // Elle n'est vidée que si le compte, l'école, l'année ou les sections changent.
    if (studentsScope.current !== scope) { studentsScope.current = scope; setStudents([]); setStudentsReady(false); }
    if (!includeStudents) return;
    const stop = subscribeToStudyStudents(user, schoolId, schoolYearId,
      (rows) => { if (active) { setStudents(rows); setStudentsReady(true); } }, (cause) => { if (active) setError(loadErrorMessage(cause)); });
    return () => { active = false; stop(); };
  }, [includeStudents, refreshToken, schoolId, schoolYearId, scope, user, loadRetryToken]);
  const scopedClasses = useMemo(() => canonicalOperationalClasses(classes, students, schoolId, schoolYearId, sectionScope), [classes, schoolId, schoolYearId, students, sectionScope]);
  const scopedClassIds = useMemo(() => new Set(scopedClasses.map((item) => item.id)), [scopedClasses]);
  const scopedStudents = useMemo(() => filterByAllowedSections(user, students, getStudentSection), [students, user]);
  // 11/12/2026 : compte limité à ses sections : un enseignant sans section n'est montré que s'il n'a encore aucun cours
  // (pour pouvoir l'affecter) ou s'il a un cours dans une classe de ses sections ; sinon il est d'une autre section.
  const scopedTeachers = useMemo(() => {
    const activeAssignments = assignments.filter((item) => item.active !== false);
    const visibleClassIds = new Set([...scopedClassIds, ...scopedClasses.map((item) => item.parentClassId).filter((id): id is string => Boolean(id))]);
    return teachers.filter((item) => {
      const own = item.sectionIds?.length ? item.sectionIds : item.section ? [item.section] : [];
      if (own.length) return own.some((section) => isSectionAllowed(user, section));
      if (!sectionScope.length) return true;
      const courses = activeAssignments.filter((assignment) => assignment.teacherId === item.id);
      return courses.length === 0 || courses.some((assignment) => visibleClassIds.has(assignment.classId));
    });
  }, [assignments, scopedClassIds, scopedClasses, sectionScope, teachers, user]);
  const classScopedAssignments = useMemo(() => assignmentsForClasses(assignments, scopedClassIds, scopedClasses), [assignments, scopedClassIds, scopedClasses]);
  const assignedSubjectIds = useMemo(() => new Set(classScopedAssignments.map((item) => item.subjectId)), [classScopedAssignments]);
  const scopedSubjects = useMemo(() => subjects.filter((item) => assignedSubjectIds.has(item.id) || ((!item.section || isSectionAllowed(user, item.section)) && (!item.classIds?.length || item.classIds.some((id) => scopedClassIds.has(id))))), [assignedSubjectIds, scopedClassIds, subjects, user]);
  const subjectIds = useMemo(() => new Set(scopedSubjects.map((item) => item.id)), [scopedSubjects]);
  const scopedAssignments = useMemo(() => classScopedAssignments.filter((item) => subjectIds.has(item.subjectId)), [classScopedAssignments, subjectIds]);
  const scopedTitulars = useMemo(() => titulars.filter((item) => scopedClassIds.has(item.classId)), [scopedClassIds, titulars]);
  const activeTimetableEntries = useMemo(() => currentTimetableEntries(timetableEntries), [timetableEntries]);
  const generationReady = ["teachers", "subjects", "classes", "assignments", "availabilities", "periods", "attendanceSettings"].every((source) => loadedSources.has(source));
  const schedulesReady = ["timetables", "timetableEntries"].every((source) => loadedSources.has(source));
  const titularsReady = generationReady && loadedSources.has("titulars") && !error;
  useTrackLoading(!error && (!generationReady || !schedulesReady));
  const workflowReady = generationReady && schedulesReady && loadedSources.has("rooms") && !error;
  // Effects run after paint: never expose the previous scope during that render.
  if (dataScope !== scope) return {teachers:[],subjects:[],classes:[],sourceClasses:[],students:[],assignments:[],titulars:[],availabilities:[],periods:[],timetables:[],timetableEntries:[],rooms:[],attendanceSettings:undefined,error:"",studentsReady:false,generationReady:false,schedulesReady:false,workflowReady:false,titularsReady:false,sectionScope,retry};
  return {teachers:scopedTeachers,subjects:scopedSubjects,classes:scopedClasses,sourceClasses:classes,students:scopedStudents,assignments:scopedAssignments,titulars:scopedTitulars,availabilities,periods,timetables,timetableEntries:activeTimetableEntries,rooms,attendanceSettings,error,studentsReady,generationReady,schedulesReady,workflowReady,titularsReady,sectionScope,retry};
}
