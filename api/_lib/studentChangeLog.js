// Lot C : historique des fiches élèves (qui, quand, avant / après), écrit par le serveur seul,
// dans la même transaction que la fiche. Lu par l'administrateur de l'école.

/** Champs suivis. La photo n'est jamais copiée : seul son changement est noté. */
export const STUDENT_TRACKED_FIELDS = Object.freeze([
  "matricule", "nom", "postnom", "prenom", "sexe", "birthDate", "address", "phone",
  "className", "classId", "subClassId", "classOptionKey", "section", "option", "parentId", "status",
]);

const textValue = (value) => (value === undefined || value === null ? "" : String(value));
const photoKey = (student) => textValue(student?.photoPath) || (student?.photoUrl ? `integree:${String(student.photoUrl).length}` : "");

/** Champs modifiés entre deux fiches : { before, after, fields }. Une création compare à une fiche vide. */
export function studentChanges(previous, next) {
  const before = {};
  const after = {};
  for (const field of STUDENT_TRACKED_FIELDS) {
    const oldValue = textValue(previous?.[field]);
    const newValue = textValue(next?.[field]);
    if (oldValue === newValue) continue;
    if (previous) before[field] = oldValue;
    after[field] = newValue;
  }
  if (photoKey(previous) !== photoKey(next)) {
    if (previous) before.photo = photoKey(previous) ? "présente" : "aucune";
    after.photo = photoKey(next) ? (previous ? "modifiée" : "présente") : "aucune";
  }
  return { before, after, fields: Object.keys(after) };
}

/** Ligne d'historique prête à écrire dans `studentChangeLogs`. */
export function buildStudentChangeLog({ id, actor, previous, student, now }) {
  const changes = studentChanges(previous, student);
  return {
    id,
    schoolId: student.schoolId,
    schoolYearId: student.schoolYearId,
    studentId: student.id,
    matricule: textValue(student.matricule),
    studentName: [student.nom, student.postnom, student.prenom].map(textValue).filter(Boolean).join(" "),
    action: previous ? "update" : "create",
    actorId: actor.uid,
    actorRole: actor.role,
    actorName: textValue(actor.name) || actor.uid,
    before: changes.before,
    after: changes.after,
    fields: changes.fields,
    createdAt: now,
  };
}

const FIELD_LABELS = Object.freeze({
  matricule: "Matricule", nom: "Nom", postnom: "Post-nom", prenom: "Prénom", sexe: "Sexe", birthDate: "Date de naissance",
  address: "Adresse", phone: "Téléphone", className: "Classe", classId: "Classe (référence)", subClassId: "Sous-classe",
  classOptionKey: "Option (référence)", section: "Section", option: "Option", parentId: "Parent", status: "Statut", photo: "Photo",
});
// Les références internes ne disent rien à l'administrateur : seuls les champs lisibles sont résumés.
// Le matricule est déjà affiché avec le nom de l'élève.
const HIDDEN_IN_SUMMARY = new Set(["classId", "classOptionKey", "subClassId", "parentId", "matricule"]);
const STATUS_LABELS = Object.freeze({ ACTIVE: "Actif", TRANSFERRED: "Transféré", DROPPED: "Abandon", EXCLUDED: "Exclu", DECEASED: "Décédé", GRADUATED: "Fin de scolarité", ARCHIVED: "Archivé" });
const SEX_LABELS = Object.freeze({ M: "Masculin", F: "Féminin" }); // 11/12/2026 : même écriture partout (décision de Pacifique)
const readable = (field, value) => (!value ? "vide" : field === "status" ? STATUS_LABELS[value] ?? value : field === "sexe" ? SEX_LABELS[value] ?? value : value);

/** Résumé lisible pour l'historique de l'administrateur : « Adresse : vide → Avenue 2 · Classe : 1ère → 2ème ». */
export function summarizeStudentChanges(changeLog, maxLength = 900) {
  const parts = changeLog.fields.filter((field) => !HIDDEN_IN_SUMMARY.has(field)).map((field) => {
    const label = FIELD_LABELS[field] ?? field;
    const after = readable(field, changeLog.after[field]);
    return changeLog.action === "update" ? `${label} : ${readable(field, changeLog.before[field])} → ${after}` : `${label} : ${after}`;
  });
  const summary = parts.join(" · ") || (changeLog.fields.length ? "Références internes mises à jour" : "");
  return summary.length > maxLength ? `${summary.slice(0, maxLength - 1)}…` : summary;
}
