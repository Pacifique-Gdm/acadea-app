import { absenceCountedOn } from "../../../api/_lib/attendanceConnection.js";
import { rememberedAttendanceConnection } from "../../services/attendanceConnectionMemory";
import { useEffect, useMemo, useRef, useState } from "react";
import type { OfflineAccess } from "../../services/offlineAccess";
import { loadOfflineContext, type OfflineContext } from "../../services/offlineContext";
import { captureOfflineDraft } from "../../services/offlineDrafts";
import type { OfflineScope } from "../../services/offlineQueue";
import { attendanceRecordId } from "../../utils/attendance";
import { formatCurrencyMoney } from "../../utils/currency";
import { OFFLINE_SECTION_CHOICES, offlineEnrollmentClasses, offlineEnrollmentSection, offlineFeeChoices, sortedOfflineStudents } from "../../utils/offlineFormChoices";
import type { SchoolSection } from "../../types";
import { UNKNOWN_SECTION_CHOICES } from "../../utils/studentSectionRequired.js";
import { userFacingError } from "../../utils/userFacingError";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { espacesInsecables } from "../../utils/espacesInsecables";
import { formatDateAtHour } from "../../utils/roleLabels";
import { requestPersistentOfflineStorage } from "../../services/offlineStoragePersist";
import { Notice } from "../ui/Notice";

const slots = ["period_1", "period_2", "semester_1_exam", "period_3", "period_4", "semester_2_exam"];
const slotLabel: Record<string, string> = { period_1: "1re période", period_2: "2e période", semester_1_exam: "Examen du 1er semestre",
  period_3: "3e période", period_4: "4e période", semester_2_exam: "Examen du 2e semestre" };

/** Lot 26c : le Caissier hors connexion voit le montant net (après réduction), pas le tarif officiel. */
export function offlineFeeLabel(fee: { name: string; amount: number; currency: "CDF" | "USD" }, student?: { netByFee?: Record<string, number> } & Record<string, unknown>, feeId = (fee as { id?: string }).id ?? "") {
  const net = student?.netByFee?.[feeId];
  return net === undefined ? `${fee.name} · ${formatCurrencyMoney(fee.amount, fee.currency)}` : `${fee.name} · ${formatCurrencyMoney(net, fee.currency)} (après réduction)`;
}

export function OfflineDraftForms({ scope, role }: { scope: OfflineScope; role: OfflineAccess["role"] }) {
  return <ScopedOfflineDraftForms key={`${scope.userId}:${scope.schoolId}:${scope.schoolYearId}:${role}`} scope={scope} role={role} />;
}

function ScopedOfflineDraftForms({ scope, role }: { scope: OfflineScope; role: OfflineAccess["role"] }) {
  const [context, setContext] = useState<OfflineContext | null>(null);
  const [courseId, setCourseId] = useState("");
  const [slot, setSlot] = useState("period_1");
  const [studentId, setStudentId] = useState("");
  const [status, setStatus] = useState<"graded" | "not_graded" | "absent">("graded");
  const [score, setScore] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [attendanceDate, setAttendanceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attendanceStatus, setAttendanceStatus] = useState<"present" | "absent">("present");
  const [reason, setReason] = useState("");
  // 24/12/2026 (Pacifique) : pas d'absence sans terminal connecté, ni avant le premier envoi (le serveur le revérifie).
  const canMarkAbsent = role !== "teacher" && role !== "cashier" && absenceCountedOn(rememberedAttendanceConnection(scope.schoolId), attendanceDate);
  useEffect(() => { if (!canMarkAbsent && attendanceStatus === "absent") setAttendanceStatus("present"); }, [attendanceStatus, canMarkAbsent]);
  const [classId, setClassId] = useState("");
  const [chosenSection, setChosenSection] = useState<SchoolSection | "">("");
  const [nom, setNom] = useState("");
  const [postnom, setPostnom] = useState("");
  const [prenom, setPrenom] = useState("");
  const [sexe, setSexe] = useState<"M" | "F">("M");
  const [birthDate, setBirthDate] = useState("");
  const [feeTypeId, setFeeTypeId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  // Présence manuelle du personnel (Pacifique, 25/12/2026) : possible sans Internet, envoyée au retour du réseau.
  const [staffMode, setStaffMode] = useState(false);
  const [personId, setPersonId] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [message, setMessage] = useState("");
  // 14/12/2026 : après chaque paiement gardé hors ligne, demander au téléphone de ne pas l'effacer ; refus = un seul avertissement.
  useEffect(() => {
    if (role !== "cashier") return;
    let alive = true;
    const onQueued = () => { void requestPersistentOfflineStorage(scope.userId).then((warning) => { if (alive && warning) setMessage(`Brouillon local enregistré. ${warning}`); }); };
    window.addEventListener("acadea:offline-operation-queued", onQueued);
    return () => { alive = false; window.removeEventListener("acadea:offline-operation-queued", onQueued); };
  }, [role, scope.userId]);
  useEffect(() => {
    let active = true;
    setContext(null);
    const refresh = () => { void loadOfflineContext(scope).then((value) => { if (active) setContext(value?.role === role ? value : null); }); };
    refresh();
    window.addEventListener("acadea:offline-context-ready", refresh);
    return () => { active = false; window.removeEventListener("acadea:offline-context-ready", refresh); };
  }, [scope, role]);
  const course = useMemo(() => context?.courses.find((item) => item.assignmentId === courseId), [context, courseId]);
  const config = course?.configs.find((item) => item.slot === slot) ?? course?.configs.find((item) => item.slot === "legacy");
  const existingGrade = course?.entries.find((item) => item.studentId === studentId && item.slot === slot);
  const enrollmentClasses = offlineEnrollmentClasses(context);
  const selectedClass = enrollmentClasses.find((item) => item.id === classId);
  const parentClass = selectedClass?.parentClassId
    ? context?.classes.find((item) => item.id === selectedClass.parentClassId) : selectedClass;
  // 14/12/2026 (lot 1.74.9) : section certaine de la classe, sinon demandée (jamais « Primaire » d'office).
  const knownSection = offlineEnrollmentSection(context, classId);
  const enrollmentSection = knownSection ?? (chosenSection || undefined);
  const fees = offlineFeeChoices(context, studentId);
  const fee = fees.find((item) => item.id === feeTypeId);
  const students = sortedOfflineStudents(role === "teacher" ? course?.students ?? [] : context?.students ?? []);

  const forStaff = (role === "school_admin" || role === "secretary") && staffMode && Boolean(context?.staff?.length);

  async function save() {
    if (!context || savingRef.current) return;
    savingRef.current = true;
    setSaving(true); setMessage("");
    try {
      if (role === "teacher") {
        if (!course || !config || !studentId || (existingGrade && !confirmationMatches(confirmation, "MODIFIER LA COTE"))) {
          throw new Error(existingGrade ? "Saisissez exactement MODIFIER LA COTE." : "Cours, élève ou maximum préchargé indisponible.");
        }
        await captureOfflineDraft(scope.userId, "grade", { assignmentId: course.assignmentId, classId: course.classId,
          subjectId: course.subjectId, studentId, gradingSlot: slot, status,
          score: status === "graded" ? score.trim() ? Number(score) : Number.NaN : null, maximumAtCapture: config.maxScore,
          expectedMaximumVersion: config.version, expectedGradeVersion: existingGrade?.version ?? null });
      } else if (role === "discipline_director") {
        if (!studentId || context.existingAttendanceIds.includes(attendanceRecordId(scope.schoolId, scope.schoolYearId, studentId, attendanceDate))) {
          throw new Error("Une présence existe déjà au dernier chargement. Vérifiez-la en ligne.");
        }
        await captureOfflineDraft(scope.userId, "attendance", { studentId, attendanceDate,
          status: attendanceStatus, manualReason: reason, expectedAttendanceVersion: null });
      } else if ((role === "school_admin" || role === "secretary") && forStaff) {
        const person = context.staff?.find((item) => item.id === personId);
        if (!person) throw new Error("Choisissez un membre du personnel.");
        await captureOfflineDraft(scope.userId, "staff_attendance", { personId: person.id, personName: person.name, date: attendanceDate, status: attendanceStatus, reason: reason.trim() });
        setPersonId("");
      } else if (role === "school_admin" || role === "secretary") {
        if (!selectedClass || !parentClass) throw new Error("Classe préchargée indisponible.");
        if (!enrollmentSection) throw new Error(`La section de la classe « ${parentClass.name} » est inconnue : choisissez la section de l’élève (${UNKNOWN_SECTION_CHOICES}).`);
        await captureOfflineDraft(scope.userId, "student_enrollment", { nom, postnom, prenom, sexe, birthDate,
          classId: parentClass.id, className: parentClass.name,
          ...(selectedClass.parentClassId ? { subClassId: selectedClass.id } : {}),
          ...(selectedClass.classOptionKey ? { classOptionKey: selectedClass.classOptionKey } : {}),
          ...(selectedClass.option ? { option: selectedClass.option } : {}),
          section: enrollmentSection });
      } else if (role === "cashier") {
        if (!studentId || !fee) throw new Error("Élève ou frais préchargé indisponible.");
        await captureOfflineDraft(scope.userId, "payment_proposal", { studentId, feeTypeId: fee.id,
          amount: Number(amount.replace(",", ".")), currency: fee.currency, expectedFeeAmount: fee.amount, note,
          // Seulement pour montrer l'élève et le frais dans la liste des paiements gardés.
          feeName: fee.name, studentName: context.students?.find((item) => item.id === studentId)?.name });
        // The durable local queue has acknowledged the proposal, not a server
        // payment. Reset only the form; never remove or mark the queue synced.
        setStudentId(""); setFeeTypeId("");
      }
      setMessage("Brouillon local enregistré. Aucune opération n'est encore confirmée par le serveur.");
      if ((role === "school_admin" || role === "secretary") && !forStaff) {
        setNom(""); setPostnom(""); setPrenom(""); setSexe("M"); setBirthDate(""); setClassId(""); setChosenSection("");
      }
      setConfirmation(""); setScore(""); setReason(""); setAmount(""); setNote("");
    } catch (cause) { setMessage(userFacingError(cause, "Brouillon local impossible.")); }
    finally { setSaving(false); savingRef.current = false; }
  }

  if (!context) return <Notice tone="wait" className="mt-3">Références locales non préchargées sur cet appareil. Reconnectez-vous pour les télécharger.</Notice>;
  return <section className="mt-4 grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 text-sm shadow-sm" aria-label="Préparer une opération hors connexion">
    <h3 className="font-semibold">Préparer un brouillon local</h3>
    <Notice tone="wait">Données préchargées le {formatDateAtHour(context.savedAt)}. Le serveur revérifiera tout à la reconnexion.</Notice>
    {role === "teacher" && <>
      <select className="input" aria-label="Cours préchargé" value={courseId} onChange={(event) => { setCourseId(event.target.value); setStudentId(""); }}><option value="">Choisir un cours</option>{context.courses.map((item) => <option key={item.assignmentId} value={item.assignmentId}>{item.className} · {item.subjectName}</option>)}</select>
      <select className="input" aria-label="Période" value={slot} onChange={(event) => setSlot(event.target.value)}>{slots.map((item) => <option key={item} value={item}>{slotLabel[item]}</option>)}</select>
      <select className="input" aria-label="Élève" value={studentId} onChange={(event) => setStudentId(event.target.value)}><option value="">Choisir un élève</option>{students.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <p>Maximum préchargé : {config?.maxScore ?? "indisponible"}</p>
      <select className="input" aria-label="Statut de la cote" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="graded">Coté</option><option value="not_graded">Non coté</option><option value="absent">Absent</option></select>
      {status === "graded" && <input className="input" aria-label="Cote locale" type="number" min="0" max={config?.maxScore} step="0.01" value={score} onChange={(event) => setScore(event.target.value)} />}
      {existingGrade && <input className="input" aria-label="Confirmation de modification de cote" placeholder="MODIFIER LA COTE" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />}
    </>}
    {role === "discipline_director" && <>
      <select className="input" aria-label="Élève" value={studentId} onChange={(event) => setStudentId(event.target.value)}><option value="">Choisir un élève</option>{students.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <input className="input" aria-label="Date de présence" type="date" value={attendanceDate} onChange={(event) => setAttendanceDate(event.target.value)} />
      <select className="input" aria-label="Présence" value={attendanceStatus} onChange={(event) => setAttendanceStatus(event.target.value as typeof attendanceStatus)}><option value="present">Présent</option>{canMarkAbsent && <option value="absent">Absent</option>}</select>
      <input className="input" aria-label="Motif manuel" value={reason} onChange={(event) => setReason(event.target.value)} />
    </>}
    {(role === "school_admin" || role === "secretary") && Boolean(context.staff?.length) && <select className="input" aria-label="Opération à préparer" value={staffMode ? "staff" : "enrollment"} onChange={(event) => { setStaffMode(event.target.value === "staff"); setMessage(""); }}><option value="enrollment">Inscription d'élève</option><option value="staff">Présence manuelle du personnel</option></select>}
    {forStaff && <>
      <select className="input" aria-label="Membre du personnel" value={personId} onChange={(event) => setPersonId(event.target.value)}><option value="">Choisir une personne</option>{context.staff?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <input className="input" aria-label="Jour concerné" type="date" value={attendanceDate} onChange={(event) => setAttendanceDate(event.target.value)} />
      <select className="input" aria-label="Statut" value={attendanceStatus} onChange={(event) => setAttendanceStatus(event.target.value as typeof attendanceStatus)}><option value="present">Présent</option>{canMarkAbsent && <option value="absent">Absent</option>}</select>
      <input className="input" aria-label="Motif obligatoire" placeholder="Motif (obligatoire)" maxLength={120} value={reason} onChange={(event) => setReason(event.target.value)} />
    </>}
    {(role === "school_admin" || role === "secretary") && !forStaff && <>
      <select className="input" aria-label="Classe préchargée" value={classId} onChange={(event) => { setClassId(event.target.value); setChosenSection(""); }}><option value="">Choisir une classe</option>{enrollmentClasses.map((item) => <option key={item.id} value={item.id}>{item.label ?? item.name}</option>)}</select>
      {selectedClass && !knownSection && <label className="grid min-w-0 gap-1 font-medium">
        <span className="text-amber-800">Section de l’élève, à choisir</span>
        <select className="input" aria-label="Section de l'élève" required value={chosenSection} onChange={(event) => setChosenSection(event.target.value as SchoolSection | "")}><option value="">Choisir une section</option>{OFFLINE_SECTION_CHOICES.map((item) => <option key={item} value={item}>{item}</option>)}</select>
      </label>}
      {!enrollmentClasses.length && <Notice tone="info" role="status">Aucune classe opérationnelle préchargée. Actualisez les références en ligne avant une inscription.</Notice>}
      <input className="input" aria-label="Nom" placeholder="Nom" value={nom} onChange={(event) => setNom(event.target.value)} />
      <input className="input" aria-label="Post-nom" placeholder="Post-nom" value={postnom} onChange={(event) => setPostnom(event.target.value)} />
      <input className="input" aria-label="Prénom" placeholder="Prénom" value={prenom} onChange={(event) => setPrenom(event.target.value)} />
      <select className="input" aria-label="Sexe" value={sexe} onChange={(event) => setSexe(event.target.value as typeof sexe)}><option value="M">Masculin</option><option value="F">Féminin</option></select>
      <input className="input" aria-label="Date de naissance" type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} />
    </>}
    {role === "cashier" && <>
      <select className="input" aria-label="Élève" value={studentId} onChange={(event) => { setStudentId(event.target.value); setFeeTypeId(""); }}><option value="">Choisir un élève</option>{students.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <select className="input" aria-label="Type de frais" value={feeTypeId} onChange={(event) => setFeeTypeId(event.target.value)}><option value="">Choisir un frais</option>{fees.map((item) => <option key={item.id} value={item.id}>{offlineFeeLabel(item, students.find((row) => row.id === studentId))}</option>)}</select>
      {studentId && !fees.length && <Notice tone="info" role="status">Aucune obligation identifiable dans le cache pour cet élève. Actualisez les références en ligne.</Notice>}
      <input className="input" aria-label="Montant provisoire" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
      <input className="input" aria-label="Note facultative" value={note} onChange={(event) => setNote(event.target.value)} />
      <Notice tone="wait">Proposition provisoire uniquement&nbsp;: aucun reçu ni solde actualisé avant validation serveur.</Notice>
    </>}
    {message && <Notice tone="info" role="status">{espacesInsecables(message)}</Notice>}
    <button type="button" className="primary-button justify-center" disabled={saving} onClick={() => void save()}>Enregistrer le brouillon local</button>
  </section>;
}
