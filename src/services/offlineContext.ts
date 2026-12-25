import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import type { AppUser, FeeType, School, SchoolClassRecord, SchoolYear, Student } from "../types";
import { operationalSchoolClasses } from "./schoolSubclasses";
import { getApplicableFeeTypes } from "../utils/stats";
import { supportBalance } from "../../api/_lib/socialSupportMath.js";
import { loadTeacherGrading, loadTeacherGradingRoster } from "../modules/teacher/teacherGradingService";
import { loadDisciplineOfflineData } from "./firestoreData";
import { rememberedAttendanceConnection } from "./attendanceConnectionMemory";
import { requestBiometricOverview } from "./provisioning";
import { schoolToday } from "../modules/biometrics/presenceDesk";
import { readOfflineContext, saveOfflineContext, type OfflineScope } from "./offlineQueue";

/** Lot 26c : `netByFee` = montant net (après réduction ou prise en charge) des frais concernés, pour le Caissier hors connexion. */
export type OfflineStudent = { id: string; name: string; className: string; section?: string; feeTypeIds?: string[]; netByFee?: Record<string, number> };
export type OfflineClass = { id: string; name: string; parentClassId?: string; section?: string; option?: string; classOptionKey?: string; operational?: boolean; label?: string };
export type OfflineGradeCourse = { assignmentId: string; classId: string; subjectId: string;
  className: string; subjectName: string; students: OfflineStudent[];
  configs: Array<{ slot: string; maxScore: number; version: string }>;
  entries: Array<{ studentId: string; slot: string; status: string; score: number | null; version: string }> };
export type OfflineContext = { role: AppUser["role"]; savedAt: string; schoolId: string; schoolYearId: string;
  students: OfflineStudent[]; classes: OfflineClass[];
  fees: Array<{ id: string; name: string; amount: number; currency: "CDF" | "USD" }>;
  courses: OfflineGradeCourse[]; existingAttendanceIds: string[];
  /** Personnel, pour la présence manuelle hors ligne : seulement dans une école connectée à un terminal. */
  staff?: Array<{ id: string; name: string }> };

const studentName = (row: { nom?: string; postnom?: string; prenom?: string }) =>
  [row.nom, row.postnom, row.prenom].filter(Boolean).join(" ").trim();
const asStudent = (row: { id: string; nom?: string; postnom?: string; prenom?: string; className?: string; section?: string }): OfflineStudent =>
  ({ id: row.id, name: studentName(row), className: row.className ?? "", section: row.section });

/** Only references needed for local drafts are persisted; no balances, messages or tokens. */
export async function prepareOfflineContext(user: AppUser, school: School, year: SchoolYear): Promise<void> {
  if (!db || !user.schoolId || user.schoolId !== school.id || year.schoolId !== school.id
    || year.status !== "active" || school.status !== "active") return;
  const scope: OfflineScope = { userId: user.id, schoolId: school.id, schoolYearId: year.id };
  const context: OfflineContext = { role: user.role, savedAt: new Date().toISOString(), schoolId: school.id,
    schoolYearId: year.id, students: [], classes: [], fees: [], courses: [], existingAttendanceIds: [] };
  if (user.role === "teacher") {
    const grading = await loadTeacherGrading(school.id, year.id);
    if (grading.teacher.userId !== user.id) return;
    const activeAssignments = grading.assignments.filter((row) => row.active !== false);
    if (activeAssignments.length > 100) return;
    for (const assignment of activeAssignments) {
      const roster = await loadTeacherGradingRoster({ schoolId: school.id, schoolYearId: year.id,
        assignmentId: assignment.id, classId: assignment.classId, subjectId: assignment.subjectId });
      const configs = grading.configs.filter((row) => row.classId === assignment.classId && row.subjectId === assignment.subjectId)
        .filter((row) => typeof (row as { documentVersion?: unknown }).documentVersion === "string")
        .map((row) => ({ slot: row.gradingSlot ?? "legacy", maxScore: row.maxScore,
          version: (row as unknown as { documentVersion: string }).documentVersion }));
      context.courses.push({ assignmentId: assignment.id, classId: assignment.classId, subjectId: assignment.subjectId,
        className: grading.classes.find((row) => row.id === assignment.classId)?.name ?? "Classe",
        subjectName: grading.subjects.find((row) => row.id === assignment.subjectId)?.name ?? "Cours",
        students: roster.students.map(asStudent), configs,
        entries: grading.entries.filter((row) => row.classId === assignment.classId && row.subjectId === assignment.subjectId)
          .filter((row) => typeof (row as { documentVersion?: unknown }).documentVersion === "string")
          .map((row) => ({ studentId: row.studentId, slot: row.gradingSlot, status: row.status,
            score: row.score, version: (row as unknown as { documentVersion: string }).documentVersion })) });
    }
  } else if (user.role === "discipline_director") {
    // Lot lectures 2 : élèves et présences récentes seulement (plus les parents, messages, notifications, sanctions, valves).
    const loaded = await loadDisciplineOfflineData(user, year.id);
    if (!loaded) return;
    context.students = loaded.students.filter((row) => row.schoolId === school.id && row.schoolYearId === year.id).map(asStudent);
    context.existingAttendanceIds = loaded.attendance.map((row) => row.id);
  } else if (["school_admin", "secretary", "cashier"].includes(user.role)) {
    const students = await getDocs(query(collection(db, "students"), where("schoolId", "==", school.id), where("schoolYearId", "==", year.id)));
    if (students.size > 2000) return;
    context.students = students.docs.map((snapshot) => asStudent({ id: snapshot.id, ...snapshot.data() }));
    if (user.role === "cashier") {
      const fees = await getDocs(query(collection(db, "feeTypes"), where("schoolId", "==", school.id), where("schoolYearId", "==", year.id)));
      const currency = year.currency === "CDF" || year.currency === "USD" ? year.currency : null;
      if (!currency) return;
      const feeRows = fees.docs.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id } as FeeType));
      context.students = students.docs.map((snapshot) => {
        const pupil = { ...snapshot.data(), id: snapshot.id } as Student;
        const applicable = getApplicableFeeTypes(pupil, feeRows);
        // Lot 26c : même calcul que le serveur (tarif − réduction), seulement pour les frais réduits.
        const netByFee: Record<string, number> = {};
        for (const fee of applicable) { const balance = supportBalance(pupil, fee); if (balance.reduction > 0) netByFee[fee.id] = balance.net; }
        return { ...asStudent(pupil), feeTypeIds: applicable.map((fee) => fee.id), ...(Object.keys(netByFee).length ? { netByFee } : {}) };
      });
      context.fees = fees.docs.map((snapshot) => ({ id: snapshot.id, name: String(snapshot.data().name ?? "Frais"),
        amount: Number(snapshot.data().amount), currency }));
    } else {
      if (rememberedAttendanceConnection(school.id).connected) {
        // Échec sans gravité : l'inscription hors ligne reste possible sans cette liste.
        const overview = await requestBiometricOverview({ schoolId: school.id, date: schoolToday(school.timeZone) }).catch(() => null);
        context.staff = overview?.people.map((person) => ({ id: person.personId, name: person.name }));
      }
      const classes = await getDocs(query(collection(db, "classes"), where("schoolId", "==", school.id), where("schoolYearId", "==", year.id)));
      const operational = new Map(operationalSchoolClasses(classes.docs.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id } as SchoolClassRecord)), school.id, year.id).map((item) => [item.id, item]));
      context.classes = classes.docs.filter((snapshot) => snapshot.data().active !== false)
        .map((snapshot) => ({ id: snapshot.id, name: String(snapshot.data().name ?? ""),
          operational: operational.has(snapshot.id), label: operational.get(snapshot.id)?.name,
          parentClassId: operational.get(snapshot.id)?.parentClassId ?? (typeof snapshot.data().parentClassId === "string" ? snapshot.data().parentClassId as string : undefined),
          section: typeof snapshot.data().section === "string" ? snapshot.data().section as string : undefined,
          option: operational.get(snapshot.id)?.option ?? (typeof snapshot.data().option === "string" ? snapshot.data().option as string : undefined),
          classOptionKey: operational.get(snapshot.id)?.classOptionKey ?? (typeof snapshot.data().classOptionKey === "string" ? snapshot.data().classOptionKey as string : undefined) }));
    }
  } else return;
  await saveOfflineContext(scope, context);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("acadea:offline-context-ready"));
}

export async function loadOfflineContext(scope: OfflineScope): Promise<OfflineContext | null> {
  const context = await readOfflineContext<OfflineContext>(scope);
  return context?.schoolId === scope.schoolId && context.schoolYearId === scope.schoolYearId ? context : null;
}
