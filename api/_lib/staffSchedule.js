// « Horaires du personnel » (oui de Pacifique, 25/12/2026) : l'Administrateur règle, pour chaque FONCTION, journée complète,
// heures propres ou présence manuelle seulement, avec des horaires spéciaux par personne. Les enseignants suivent leur horaire.
// Espace « staffSchedules » (une fiche par école) : écrit et lu par le serveur seulement, aucune règle de la base changée.
// Chaque choix garde sa date de départ : changer un horaire ne change jamais les retards des jours passés.
import { BiometricSyncError, deskAudit, listDeskPeople, resolveDeskActor, resolveSchoolTimeZone } from "./biometricSync.js";
import { addDays, schoolToday } from "./leaveRules.js";
import { loadPresenceContext } from "./presenceDay.js";
import { STAFF_RULE_MODES, functionKey, schoolFullDay, staffFunctionName, staffRule } from "./presenceRules.js";
import { resolveAllAttendanceSchoolDays } from "./timetableValidationBundle.js";

export const STAFF_SCHEDULES = "staffSchedules";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const refuse = (statusCode, code, message) => new BiometricSyncError(statusCode, code, message);
const MODE_LABEL = { full_day: "journée complète", own_hours: "heures propres", manual_only: "présence manuelle seulement" };

async function administrator(db, caller, body) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  if (actor.role !== "school_admin") throw refuse(403, "permission-denied", "Les horaires du personnel sont réglés par l'Administrateur.");
  return { schoolId, actor };
}
const today = (actor, nowMs) => schoolToday(nowMs, resolveSchoolTimeZone(actor.school.timeZone));
const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_LABEL = { monday: "lundi", tuesday: "mardi", wednesday: "mercredi", thursday: "jeudi", friday: "vendredi", saturday: "samedi" };

/** « Journée complète » d'aujourd'hui, sinon du prochain jour de cours (deux semaines au plus) ; hours null = vacations non réglées. */
function nextFullDay(context, date) {
  for (let day = date, tries = 0; tries < 14; tries += 1, day = addDays(day, 1)) {
    const found = schoolFullDay({ classes: context.classes, periods: context.periods, settings: context.settings, pauses: context.pauses, sections: context.sections, date: day });
    if (found.works && new Date(`${day}T12:00:00Z`).getUTCDay() !== 0) return { date: day, hours: found.hours };
  }
  return null;
}

/** Fonctions présentes dans l'école, avec leurs personnes et leur horaire du jour. Enseignants non compris. */
export async function readStaffSchedule({ db, caller, body, nowMs = Date.now() }) {
  const { schoolId, actor } = await administrator(db, caller, body);
  const date = today(actor, nowMs);
  const [snapshot, everyone, context] = await Promise.all([db.doc(`${STAFF_SCHEDULES}/${schoolId}`).get(), listDeskPeople(db, actor, schoolId, new Map()),
    loadPresenceContext({ db, schoolId, school: actor.school, nowMs })]);
  const schedule = snapshot.exists ? snapshot.data() : null;
  const functions = new Map();
  for (const person of everyone.filter((item) => item.personType === "staff")) {
    const name = staffFunctionName(person);
    const key = functionKey(name);
    if (!functions.has(key)) functions.set(key, { key, name, rule: staffRule(schedule, { functionName: name, date }), people: [] });
    const exception = staffRule(schedule, { personId: person.personId, functionName: name, date, onlyException: true });
    functions.get(key).people.push({ personId: person.personId, name: person.name, exception });
  }
  return { today: date, fullDay: nextFullDay(context, date), schoolDays: resolveAllAttendanceSchoolDays(context.settings), functions: [...functions.values()].sort((left, right) => left.name.localeCompare(right.name, "fr")), updatedAt: schedule?.updatedAt ?? null, updatedByName: schedule?.updatedByName ?? null };
}

function cleanRule(rule) {
  if (!STAFF_RULE_MODES.includes(rule?.mode)) throw refuse(400, "invalid-argument", "Choisissez journée complète, heures propres ou présence manuelle seulement.");
  if (rule.mode === "manual_only") return { mode: rule.mode };
  // Jours choisis : facultatif ; sans choix, les jours de l'école. Le dimanche n'est jamais accepté.
  if (rule.days !== undefined && rule.days !== null && (!Array.isArray(rule.days) || !rule.days.length || rule.days.some((day) => !WEEK.includes(day)))) throw refuse(400, "invalid-argument", "Choisissez au moins un jour, du lundi au samedi.");
  const days = rule.days ? { days: WEEK.filter((day) => rule.days.includes(day)) } : {};
  if (rule.mode === "full_day") return { mode: rule.mode, ...days };
  if (!TIME.test(rule.start ?? "") || !TIME.test(rule.end ?? "")) throw refuse(400, "invalid-argument", "Indiquez l'heure d'arrivée et l'heure de fin.");
  if (rule.start >= rule.end) throw refuse(400, "invalid-argument", "L'heure de fin doit être après l'heure d'arrivée.");
  return { mode: rule.mode, start: rule.start, end: rule.end, ...days };
}

/** Un seul choix à la fois : une fonction, ou l'horaire spécial d'une personne (rule null = elle suit de nouveau sa fonction). */
export async function saveStaffSchedule({ db, caller, body, nowMs = Date.now() }) {
  const { schoolId, actor } = await administrator(db, caller, body);
  const personId = typeof body?.personId === "string" ? body.personId : "";
  const people = (await listDeskPeople(db, actor, schoolId, new Map())).filter((item) => item.personType === "staff");
  const person = personId ? people.find((item) => item.personId === personId) : null;
  if (personId && !person) throw refuse(404, "not-found", "Personne introuvable parmi les administratifs de l'école.");
  const key = functionKey(body?.functionName);
  const known = people.find((item) => functionKey(staffFunctionName(item)) === key);
  if (!personId && !known) throw refuse(404, "not-found", "Fonction introuvable dans l'école.");
  const rule = personId && body?.rule === null ? { mode: null } : cleanRule(body?.rule);
  const [group, entry, label] = personId ? ["people", personId, person.name] : ["functions", key, staffFunctionName(known)];
  const nowIso = new Date(nowMs).toISOString();
  const from = today(actor, nowMs);
  return db.runTransaction(async (transaction) => {
    const ref = db.doc(`${STAFF_SCHEDULES}/${schoolId}`);
    const snapshot = await transaction.get(ref);
    const prior = snapshot.exists ? snapshot.data() : {};
    const versions = (prior[group]?.[entry] ?? []).filter((item) => item.from !== from);
    transaction.set(ref, {
      schoolId, functions: prior.functions ?? {}, people: prior.people ?? {},
      [group]: { ...prior[group], [entry]: [...versions, { ...rule, from, by: actor.uid, byName: actor.name, at: nowIso }] },
      updatedAt: nowIso, updatedBy: actor.uid, updatedByName: actor.name,
    });
    const text = rule.mode === null ? "suit de nouveau sa fonction" : `${MODE_LABEL[rule.mode]}${rule.start ? `, ${rule.start} à ${rule.end}` : ""}${rule.days ? `, ${rule.days.map((day) => DAY_LABEL[day]).join(", ")}` : ""}`;
    deskAudit(db, transaction, actor, schoolId, "staff_schedule.saved", `Horaire du personnel : ${label}, ${text}, à partir du ${from}`, STAFF_SCHEDULES, entry, nowIso);
    return { saved: true, from };
  });
}
