import { GradingApiError } from "./teacherGrading.js";
import { GRADE_SLOTS } from "./consolidatedGrading.js";
import { comparableSection } from "./studySectionScope.js";
import { requireActiveSchoolYear } from "./schoolYear.js";
import { createClassSectionResolver } from "../../src/utils/classSection.js";
import { studentDisplayName } from "../../src/utils/personDisplay.js";
import { NOTE_WRITER_FUNCTIONS, ORIENTATION_ADVISOR, SLOT_LABELS, STUDY_DIRECTOR, advisorReports, authorIdentity, loadGradingSources, requireSchoolActor } from "./advisors.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";

// Lot 11 : Conseiller d'orientation.
// - Résultats des élèves en LECTURE (pourcentage et rang de la dernière période complète).
// - Notes de suivi CONFIDENTIELLES : écrites par le Conseiller d'orientation ; lues par lui (ses notes),
//   par la Direction des études (élèves de ses sections) et par l'administrateur. JAMAIS par les enseignants
//   ni par les parents. Collection fermée au navigateur : tout passe par ce fichier.
// AUCUN accès à l'argent.
const MAX_TEXT = 4000;
const NOTE_KINDS = new Set(["interview", "observation", "orientation", "other"]);
const fail = (status, message) => { throw new GradingApiError(status, status === 403 ? "permission-denied" : status === 404 ? "not-found" : status === 409 ? "failed-precondition" : "invalid-argument", message); };
const serialize = (snapshot) => (snapshot.docs ?? []).map((item) => ({ id: item.id, ...item.data() }));
const textField = (value) => typeof value === "string" ? value.trim() : "";
const required = (value, label) => {
  if (typeof value !== "string" || !value.trim()) fail(400, `${label} invalide.`);
  return value.trim();
};
const inSections = (sections, section) => !sections.length || sections.includes(comparableSection(section));
// 11/12/2026 : les élèves ont nom, postnom, prenom (même ordre que partout).
const studentName = (student) => studentDisplayName(student);
// 14/12/2026 : le rang est calculé dans la sous-classe ou l'option : son nom complet est affiché
// (« 1ère Sciences », « 1ère Primaire A »), sinon deux « 1er » semblent dans la même classe.
export function advisorClassLabel(schoolClass) {
  const name = textField(schoolClass.name) || "Classe";
  const option = textField(schoolClass.option);
  let label = option ? `${name.replace(/\s+Humanit[ée]s?$/i, "").trim() || name} ${option}` : name;
  const letter = textField(schoolClass.subClassLabel);
  if (letter && !label.split(/\s+/).includes(letter)) label = `${label} ${letter}`;
  return label;
}

/** Calcul pur : résultat de chaque élève à la dernière période complète de sa classe (pourcentage, rang, effectif évalué). */
export function computeAdvisorResults(input) {
  // Une classe divisée contient aussi les élèves de ses sous-classes : chaque élève n'est affiché qu'une fois, dans sa
  // sous-classe si elle est là (même pourcentage ; rang parmi sa sous-classe), sinon dans la classe la plus précise.
  const rowByStudent = new Map();
  const precision = (schoolClass, student) => schoolClass.id === student.subClassId ? 2 : schoolClass.parentClassId ? 1 : 0;
  const sectionOfClass = createClassSectionResolver({ classes: input.classes, students: input.students });
  for (const { schoolClass, report } of advisorReports(input)) {
    const slot = [...GRADE_SLOTS].reverse().find((candidate) => report.students.some((row) => row.evaluations[candidate]?.complete));
    for (const row of report.students) {
      const level = precision(schoolClass, row.student);
      if ((rowByStudent.get(row.student.id)?.level ?? -1) >= level) continue;
      const evaluation = slot ? row.evaluations[slot] : undefined;
      rowByStudent.set(row.student.id, { level, result: {
        studentId: row.student.id, studentName: studentName(row.student), className: advisorClassLabel(schoolClass),
        section: sectionOfClass(schoolClass) ?? "",
        slot: slot ?? null, slotLabel: slot ? SLOT_LABELS[slot] : null,
        percentage: evaluation?.complete ? Math.round(evaluation.percentage * 10) / 10 : null,
        rank: evaluation?.complete ? evaluation.rank : null,
        evaluated: slot ? report.students.filter((item) => item.evaluations[slot]?.complete).length : 0,
      } });
    }
  }
  const rows = [...rowByStudent.values()].map((item) => item.result);
  return { sections: [...input.sections], results: rows.sort((a, b) => a.className.localeCompare(b.className, "fr") || a.studentName.localeCompare(b.studentName, "fr")) };
}

export async function loadAdvisorResults({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, [ORIENTATION_ADVISOR]);
  return computeAdvisorResults({ sections, ...await loadGradingSources(db, schoolId, schoolYearId, sections) });
}

export const NOTE_READER_ROLES = [ORIENTATION_ADVISOR, "study_director", "school_admin", "admin"];
// 17/12/2026 (lot C, décision de Pacifique) : sans Conseiller d'orientation, le Préfet d'études et le Directeur des
// études écrivent aussi SES notes, pour les élèves de SES sections. Jamais le Directeur primaire ni la Directrice maternelle.
// Le Conseiller d'orientation voit ses notes ET celles de la Direction de ses sections.
export const NOTE_WRITER_ROLES = [ORIENTATION_ADVISOR, STUDY_DIRECTOR];
const date = (value, label) => {
  const raw = textField(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) fail(400, `${label} invalide.`);
  return raw;
};

/** Calcul pur : contrôle et nettoie une note envoyée par l'écran. */
export function normalizeNoteInput(input = {}) {
  const content = textField(input.content);
  if (!content) fail(400, "Écrivez le contenu de la note.");
  if (content.length > MAX_TEXT) fail(400, `Note : ${MAX_TEXT} caractères au plus.`);
  return {
    studentId: required(input.studentId, "Élève"),
    noteDate: date(input.noteDate, "Date"),
    kind: NOTE_KINDS.has(input.kind) ? input.kind : "interview",
    content,
  };
}

/** Calcul pur : notes visibles par un compte. Enseignant, parent, caissier… : aucune. */
export function visibleNotes({ role, uid, sections, notes }) {
  return notes.filter((note) => {
    if (role === ORIENTATION_ADVISOR) return note.authorId === uid || (note.authorRole === STUDY_DIRECTOR && inSections(sections, note.section));
    if (role === "study_director") return inSections(sections, note.section);
    return role === "school_admin" || role === "admin";
  }).sort((a, b) => String(b.noteDate ?? "").localeCompare(String(a.noteDate ?? "")) || String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
}

const noteView = (note) => ({
  id: note.id, studentId: note.studentId, studentName: note.studentName, className: note.className, section: note.section,
  noteDate: note.noteDate, kind: note.kind, content: note.content, authorId: note.authorId, authorName: note.authorName ?? "",
  // 17/12/2026 : « Créé par [nom, fonction] ». Les anciennes notes sont toutes du Conseiller d'orientation.
  authorRole: note.authorRole || ORIENTATION_ADVISOR, authorFunction: textField(note.authorFunction) || "Conseiller d'orientation",
  createdAt: note.createdAt, updatedAt: note.updatedAt,
});

export async function listOrientationNotes({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, NOTE_READER_ROLES, "Notes de suivi non autorisées.");
  // Le Conseiller lit aussi les notes de la Direction de ses sections : le tri se fait dans visibleNotes.
  const notes = serialize(await db.collection("orientationNotes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get());
  return { notes: visibleNotes({ role: caller.role, uid: caller.uid, sections, notes }).map(noteView) };
}

export async function saveOrientationNote({ db, caller, body, now = () => new Date().toISOString() }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { profile, sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, NOTE_WRITER_ROLES, "Seuls le Conseiller d'orientation, le Préfet et le Directeur des études écrivent les notes de suivi.");
  const author = authorIdentity(caller.role, profile, NOTE_WRITER_FUNCTIONS, "Seuls le Préfet d'études et le Directeur des études écrivent les notes de suivi.", "Conseiller d'orientation");
  await requireActiveSchoolYear(db, schoolId, schoolYearId).catch((error) => fail(error?.statusCode === 409 ? 409 : 400, error?.message || "Année scolaire invalide."));
  const input = normalizeNoteInput(body.note);
  const studentSnap = await db.doc(`students/${input.studentId}`).get();
  const student = studentSnap.exists ? studentSnap.data() : undefined;
  if (!student || student.schoolId !== schoolId || student.schoolYearId !== schoolYearId || student.deletedAt) fail(400, "Élève introuvable dans cette année scolaire.");
  if (!inSections(sections, student.section)) fail(403, "Cet élève n'est pas dans vos sections.");
  const stamp = now();
  const content = { ...input, studentName: studentName(student), className: textField(student.className), section: comparableSection(student.section) ?? textField(student.section), updatedAt: stamp };
  const noteId = textField(body.noteId);
  if (!noteId) {
    const ref = db.collection("orientationNotes").doc();
    const note = { ...content, schoolId, schoolYearId, authorId: caller.uid, ...author, createdAt: stamp };
    await ref.set(note);
    return { note: noteView({ id: ref.id, ...note }) };
  }
  const ref = db.doc(`orientationNotes/${noteId}`);
  const saved = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : undefined;
    if (!current || current.schoolId !== schoolId || current.schoolYearId !== schoolYearId) fail(404, "Note de suivi introuvable.");
    if (current.authorId !== caller.uid) fail(403, "Vous ne pouvez modifier que vos propres notes.");
    const next = { ...current, ...content };
    transaction.set(ref, next);
    return next;
  });
  return { note: noteView({ id: noteId, ...saved }) };
}

// 15/12/2026 (décision de Pacifique) : suppression par l'auteur ET par l'administrateur de l'école, notée dans
// l'Historique (qui, quand, la classe et l'auteur) SANS le contenu.
// Décision de Pacifique (15/12) : le NOM DE L'ÉLÈVE n'est jamais écrit dans l'Historique (ni texte, ni données). Année archivée : lecture et PDF seulement.
// 17/12/2026 : le Préfet et le Directeur des études suppriment aussi SES notes (jamais celles d'un autre).
export const NOTE_DELETER_ROLES = [ORIENTATION_ADVISOR, STUDY_DIRECTOR, "school_admin", "admin"];

/** Calcul pur : ce qui est écrit dans l'Historique quand une note est supprimée : la classe et l'auteur seulement. */
export function noteDeletionAuditDetails(note) {
  return ["Note de suivi supprimée", `Classe : ${textField(note.className) || "inconnue"}`, `Auteur : ${textField(note.authorName) || "Conseiller d'orientation"}`].join(" · ");
}

export async function deleteOrientationNote({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { profile } = await requireSchoolActor(db, caller, schoolId, schoolYearId, NOTE_DELETER_ROLES, "Seuls l'auteur de la note et l'administrateur peuvent la supprimer.");
  await requireActiveSchoolYear(db, schoolId, schoolYearId).catch((error) => fail(error?.statusCode === 409 ? 409 : 400, error?.message || "Année scolaire invalide."));
  const noteId = required(body.noteId, "Note de suivi");
  const ref = db.doc(`orientationNotes/${noteId}`);
  const auditRef = db.collection("auditLogs").doc();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : undefined;
    if (!current || current.schoolId !== schoolId || current.schoolYearId !== schoolYearId) fail(404, "Note de suivi introuvable.");
    if (caller.role !== "school_admin" && caller.role !== "admin" && current.authorId !== caller.uid) fail(403, "Vous ne pouvez supprimer que vos propres notes.");
    transaction.delete(ref);
    transaction.create(auditRef, { ...buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.ORIENTATION_NOTE_DELETED, actor: { ...caller, name: textField(profile?.name) || undefined },
      schoolId, schoolYearId, resourceType: "orientationNote", resourceId: noteId,
      metadata: { className: textField(current.className), authorName: textField(current.authorName) } }),
    details: noteDeletionAuditDetails(current) });
  });
  return { deleted: noteId };
}
