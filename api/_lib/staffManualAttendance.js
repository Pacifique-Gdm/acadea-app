// Présence manuelle du personnel (oui de Pacifique, 25/12/2026) : exception pour une école connectée à un terminal
// (panne, oubli, doigt non reconnu…). On choisit le JOUR, « Présent » ou « Absent », et un motif obligatoire.
// Jamais d'heure d'arrivée ni de retard. Une présence déjà là (terminal ou manuelle) n'est jamais remplacée.
// Espace « staffAttendance » : écrit et lu par le serveur seulement (règle générale « tout refuser » de firestore.rules).
import { readAttendanceConnection, NOT_CONNECTED_MESSAGE } from "./attendanceConnection.js";
import { BiometricSyncError, deskAudit, listDeskPeople, resolveDeskActor, resolveSchoolTimeZone } from "./biometricSync.js";

export const STAFF_ATTENDANCE = "staffAttendance";
export const MANUAL_STATUSES = Object.freeze(["present", "absent"]);
export const MANUAL_REASON_MAX = 120;
/** Personnes enregistrées en une fois (une présence et sa lecture par personne, sous la limite de la base). */
export const MANUAL_PEOPLE_MAX = 200;

const refuse = (statusCode, code, message) => new BiometricSyncError(statusCode, code, message);
export const staffAttendanceId = (schoolId, date, personId) => `${schoolId}__${date}__${personId}`;

function schoolDay(nowMs, timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));
}

function validDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}

/** Heure déjà comptée (ou acceptée) par le terminal ce jour-là : la saisie manuelle ne la remplace pas. */
export function countedByTerminal(passage) {
  if (passage?.resolution?.action === "ignored") return false;
  return ["present", "late"].includes(passage?.outcome) || ["present", "late"].includes(passage?.acceptedOutcome);
}

export async function recordStaffManualAttendance({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  if (!actor.teachers) throw refuse(403, "permission-denied", "La présence du personnel est saisie par l'Administrateur et le Secrétaire.");
  const timeZone = resolveSchoolTimeZone(actor.school.timeZone);
  const date = validDay(body?.date);
  if (!date) throw refuse(400, "invalid-argument", "Jour invalide.");
  if (date > schoolDay(nowMs, timeZone)) throw refuse(400, "invalid-argument", "Choisissez un jour qui n'est pas dans le futur.");
  if (!MANUAL_STATUSES.includes(body?.status)) throw refuse(400, "invalid-argument", "Choisissez « Présent » ou « Absent ».");
  const reason = typeof body?.reason === "string" ? body.reason.replace(/\s+/g, " ").trim() : "";
  if (!reason) throw refuse(400, "invalid-argument", "Le motif est obligatoire.");
  if (reason.length > MANUAL_REASON_MAX) throw refuse(400, "invalid-argument", `Motif trop long : ${MANUAL_REASON_MAX} caractères au plus.`);
  const ids = Array.isArray(body?.personIds) ? [...new Set(body.personIds)] : [];
  if (!ids.length || ids.length > MANUAL_PEOPLE_MAX || ids.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(id))) {
    throw refuse(400, "invalid-argument", `Choisissez de 1 à ${MANUAL_PEOPLE_MAX} personnes.`);
  }

  const [connection, people, passages] = await Promise.all([
    readAttendanceConnection({ db, schoolId, timeZone }),
    listDeskPeople(db, actor, schoolId, new Map()),
    db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get(),
  ]);
  if (!connection.connected) throw refuse(409, "failed-precondition", NOT_CONNECTED_MESSAGE);
  if (date < connection.since) throw refuse(409, "failed-precondition", "Ce jour est avant le premier envoi du terminal : aucune présence n'y est comptée.");
  const byId = new Map(people.map((person) => [person.personId, person]));
  if (ids.some((id) => !byId.has(id))) throw refuse(404, "not-found", "Membre du personnel introuvable dans l'école.");
  const passed = new Set(passages.docs.map((doc) => doc.data()).filter((passage) => passage.personType !== "student" && countedByTerminal(passage)).map((passage) => passage.personId));

  const nowIso = new Date(nowMs).toISOString();
  return db.runTransaction(async (transaction) => {
    const free = ids.filter((id) => !passed.has(id));
    const refs = free.map((id) => db.doc(`${STAFF_ATTENDANCE}/${staffAttendanceId(schoolId, date, id)}`));
    const known = await Promise.all(refs.map((ref) => transaction.get(ref)));
    let created = 0;
    refs.forEach((ref, index) => {
      if (known[index].exists) return;
      const person = byId.get(free[index]);
      transaction.create(ref, { id: ref.path.split("/")[1], schoolId, date, personType: person.personType, personId: person.personId,
        status: body.status, reason, source: "manual", recordedAt: nowIso, recordedBy: actor.uid, recordedByRole: actor.role, recordedByName: actor.name });
      created += 1;
    });
    if (created) deskAudit(db, transaction, actor, schoolId, "staff_attendance.manual", `Présence manuelle du personnel : ${created} ${created > 1 ? "personnes" : "personne"}, ${body.status === "present" ? "présent" : "absent"}, ${date}, motif : ${reason}`, STAFF_ATTENDANCE, date, nowIso);
    return { created, existing: ids.length - created };
  });
}
