// Décision du 13/12/2026 : une option ne se retire que par le serveur, et jamais tant que des élèves actifs la suivent.
// La règle de la base interdit le retrait par écriture directe ; seul ce chemin peut retirer une option.

const confirmationText = "SUPPRIMER CETTE OPTION";
export const OPTION_IN_USE_MESSAGE = "Cette option est encore utilisée par des élèves. Placez d'abord ses élèves dans une autre classe.";
const sciencesAliases = new Set(["science", "sciences", "scientifique", "section scientifique"]);

function reject(message, statusCode, code) {
  throw Object.assign(new Error(message), { statusCode, code });
}

/** Même clé que l'écran : sans accents, sans espaces doubles, minuscules, alias de « Sciences » réunis. */
export function schoolOptionMatchKey(value) {
  const key = String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
  return sciencesAliases.has(key) ? "sciences" : key;
}

const activeStudent = (student) => String(student.status ?? "ACTIVE").toUpperCase() === "ACTIVE" && !student.deletedAt && !student.archivedAt;

export async function removeSchoolOption({ db, caller, body }) {
  const schoolId = typeof body.schoolId === "string" ? body.schoolId.trim() : "";
  const option = typeof body.option === "string" ? body.option.trim() : "";
  if (!schoolId || !option) reject("École et option requises.", 400, "invalid-argument");
  if (body.confirmation !== confirmationText) reject("Confirmation de suppression invalide.", 400, "invalid-confirmation");
  if (!["school_admin", "secretary"].includes(caller?.role) || caller.schoolId !== schoolId || !caller.uid) {
    reject("Suppression d'option non autorisée.", 403, "permission-denied");
  }
  const key = schoolOptionMatchKey(option);
  const schoolRef = db.doc(`schools/${schoolId}`);
  const callerRef = db.doc(`users/${caller.uid}`);
  const students = db.collection("students").where("schoolId", "==", schoolId).select("option", "status", "archivedAt", "deletedAt");
  return db.runTransaction(async (transaction) => {
    const [actorSnapshot, schoolSnapshot, studentSnapshots] = await Promise.all([
      transaction.get(callerRef), transaction.get(schoolRef), transaction.get(students),
    ]);
    const actor = actorSnapshot.exists ? actorSnapshot.data() : undefined;
    if (!actor || actor.role !== caller.role || actor.schoolId !== schoolId || actor.status === "inactive" || actor.active === false) {
      reject("Compte utilisateur inactif ou non autorisé.", 403, "permission-denied");
    }
    if (!schoolSnapshot.exists) reject("École introuvable.", 404, "not-found");
    const current = Array.isArray(schoolSnapshot.data().schoolOptions) ? schoolSnapshot.data().schoolOptions : [];
    const kept = current.filter((item) => schoolOptionMatchKey(item) !== key);
    if (kept.length === current.length) return { option, schoolOptions: current, status: "already-removed" };
    // Élèves archivés ou supprimés : ils ne bloquent pas (ils ne sont plus en classe).
    if (studentSnapshots.docs.some((snapshot) => activeStudent(snapshot.data()) && schoolOptionMatchKey(snapshot.data().option) === key)) {
      reject(OPTION_IN_USE_MESSAGE, 409, "option-in-use");
    }
    transaction.update(schoolRef, { schoolOptions: kept, updatedAt: new Date().toISOString(), updatedBy: caller.uid });
    return { option, schoolOptions: kept, status: "removed" };
  });
}
