// « Absence justifiée » des élèves (décisions de Pacifique, 28 et 29/12/2026). Tout passe par le serveur : les fiches sont dans l'espace
// déjà existant « staffAttendance », fermé à tous les écrans (règle générale « tout refuser » de firestore.rules, inchangée). Elles n'ont pas
// de champ « date » : la fiche de présence du personnel ne les lit jamais.
// Qui fait quoi : le parent demande pour SES enfants ; le Directeur de discipline (ses sections) et l'Administrateur (toute l'école)
// répondent ; le Directeur des études lit ses sections ; l'enseignant sait seulement qui est en absence justifiée, SANS motif.
// Le motif et la raison d'un refus ne sont jamais dans un message, le journal, un PDF ni une réponse à un enseignant.
// Une absence validée est relue à chaque calcul : aucune présence enregistrée n'est créée ni changée ici.
import { createHash } from "node:crypto";
import { BiometricSyncError, deskAudit, resolveSchoolTimeZone } from "./biometricSync.js";
import { familiesOf, firstNameOf } from "./familyNotices.js";
import { addDays, schoolToday } from "./leaveRules.js";
import { member } from "./schoolLeave.js";
import { normalizeSchoolSection, resolveSectionAuthority } from "./sectionAuthority.js";
import { absenceDatesProblem, absenceDatesText, absenceDays, absenceReasonProblem, covers, ABSENCE_REASONS, REFUSAL_MAX } from "./studentAbsenceRules.js";
import { studentMatchesAssignment } from "./teacherGrading.js";
import { getClassSection } from "./timetableValidationBundle.js";
import { operationalBaseClassId } from "../../src/utils/studentYearTransition.js";

export const STUDENT_ABSENCES = "staffAttendance";
const KIND = "student_absence";
const FUNCTIONS = Object.freeze({ discipline_director: "Directeur de discipline", school_admin: "Administrateur", study_director: "Directeur des études" });
const DECIDERS = ["discipline_director", "school_admin"];
const PERIODS = ["month", "year"];
const CHILDREN_MAX = 20;
const ID = /^[A-Za-z0-9_-]{1,160}$/;

const refuse = (statusCode, code, message) => new BiometricSyncError(statusCode, code, message);
const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const hash = (...parts) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32);
const part = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "_");
const fullName = (student) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ");
const activeStudent = (student, schoolId, yearId) => student?.schoolId === schoolId && student.schoolYearId === yearId && (student.status ?? "ACTIVE") === "ACTIVE" && !student.deletedAt;
const monthOf = (date) => date.slice(0, 7);
const blocks = (item) => item.status === "pending" || item.status === "validated";

async function docsById(db, collection, ids) {
  const wanted = [...new Set(ids)], found = new Map();
  for (let start = 0; start < wanted.length; start += 100) await Promise.all(wanted.slice(start, start + 100).map(async (id) => { const snapshot = await db.doc(`${collection}/${id}`).get(); if (snapshot.exists) found.set(id, { ...snapshot.data(), id }); }));
  return found;
}

/** Sections de ce compte, d'après la classe de l'élève : même règle que l'écran Présence. Sans section : rien. */
function coverage(actor) {
  if (actor.role === "school_admin") return { wholeSchool: true, sections: [], covers: () => true };
  const { wholeSchool, sections } = resolveSectionAuthority({ ...actor.user, role: actor.role }, actor.school);
  return { wholeSchool, sections, covers: (student) => {
    if (wholeSchool) return true;
    const section = normalizeSchoolSection(student?.className ? getClassSection(student.className) : undefined);
    return Boolean(section) && sections.includes(section);
  } };
}

async function actorOf(db, caller, body, roles) {
  const actor = await member(db, caller, body, (role) => roles.includes(role)), yearId = actor.school.activeSchoolYearId;
  if (!yearId) throw refuse(409, "failed-precondition", "Aucune année scolaire active.");
  return { ...actor, yearId, function: FUNCTIONS[actor.role] ?? "parent", timeZone: resolveSchoolTimeZone(actor.school.timeZone) };
}
const absences = (db, schoolId) => db.collection(STUDENT_ABSENCES).where("schoolId", "==", schoolId).where("kind", "==", KIND);

/** Ses enfants : l'élève et la fiche du parent se désignent l'un l'autre, dans la même école, année en cours. */
async function childrenOf(db, actor) {
  const { parentId } = actor.user;
  if (typeof parentId !== "string" || !ID.test(parentId)) return [];
  const [parent, students] = await Promise.all([db.doc(`parents/${parentId}`).get(), db.collection("students").where("schoolId", "==", actor.schoolId).where("parentId", "==", parentId).get().then(rowsOf)]);
  if (!parent.exists || parent.data().schoolId !== actor.schoolId || parent.data().status === "inactive") return [];
  return students.filter((student) => activeStudent(student, actor.schoolId, actor.yearId) && parent.data().studentIds?.includes(student.id)).sort((left, right) => fullName(left).localeCompare(fullName(right), "fr"));
}

/** Absences validées qui couvrent ces jours : date → élèves. Une absence dure 14 jours au plus : son premier jour est dans le mois, ou celui d'avant. */
export async function justifiedStudents({ db, schoolId, dates }) {
  const months = [...new Set(dates.flatMap((date) => [monthOf(date), monthOf(addDays(date, -13))]))];
  const rows = (await Promise.all(months.map((month) => absences(db, schoolId).where("status", "==", "validated").where("fromMonth", "==", month).get().then(rowsOf)))).flat();
  return new Map(dates.map((date) => [date, new Set(rows.filter((item) => covers(item, date)).map((item) => item.studentId))]));
}

const person = (by) => (by ? { name: by.name ?? "", function: by.function ?? "" } : null);
const view = (item, student, actor) => ({
  id: item.id, studentId: item.studentId, studentName: student ? fullName(student) : item.studentName, className: student?.className ?? item.className, sex: student?.sexe ?? null, from: item.from, to: item.to, days: absenceDays(item).length,
  status: item.status, reason: ABSENCE_REASONS[item.reason] ?? "Autre", detail: item.detail || null, inPerson: item.source === "in_person",
  requestedBy: person(item.requestedBy), requestedAt: item.requestedAt, decidedBy: person(item.decidedBy), decidedAt: item.decidedAt ?? null, refusal: item.refusal ?? null,
  cancelledBy: person(item.cancelledBy), cancelledAt: item.cancelledAt ?? null, mine: item.cancelledBy?.uid === actor.uid,
});

/** Jours où le parent a déjà reçu « absent » pour cet élève. Le dernier message du jour compte. */
async function toldAbsentDays({ db, schoolId, userId, studentId, days }) {
  const told = await Promise.all(days.map(async (date) => {
    const rows = rowsOf(await db.collection("notifications").where("schoolId", "==", schoolId).where("recipientUserId", "==", userId).where("event", "==", "attendance_verdict").where("attendanceDate", "==", date).get());
    const last = rows.filter((row) => row.verdicts && studentId in row.verdicts).sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt))).at(-1);
    return last?.verdicts[studentId] === "absent" ? date : null;
  }));
  return told.filter(Boolean);
}
/** Jours, déjà arrivés, où l'élève a une présence enregistrée : il reste présent. */
async function presentDays({ db, schoolId, yearId, item, today }) {
  const days = absenceDays(item).filter((date) => date <= today);
  const found = await Promise.all(days.map((date) => db.doc(`attendance/attendance__${[schoolId, yearId, item.studentId, date].map(part).join("__")}`).get()));
  return days.filter((_date, index) => found[index].exists && ["present", "late"].includes(found[index].data().status));
}

const SEEN_FIRST = (left, right) => String(right.decidedAt ?? right.requestedAt).localeCompare(String(left.decidedAt ?? left.requestedAt));

/** Lecture : chaque rôle reçoit seulement ce qu'il a le droit de voir. */
export async function readStudentAbsences({ db, caller, body, nowMs = Date.now() }) {
  const actor = await actorOf(db, caller, body, ["parent", "teacher", "discipline_director", "school_admin", "study_director"]);
  const { schoolId, yearId } = actor, today = schoolToday(nowMs, actor.timeZone);
  if (actor.role === "teacher") return { today, justified: await justifiedForTeacher(db, actor, today) };
  if (actor.role === "parent") {
    const children = await childrenOf(db, actor), byId = new Map(children.map((child) => [child.id, child]));
    const items = (await Promise.all(children.map((child) => absences(db, schoolId).where("studentId", "==", child.id).get().then(rowsOf)))).flat().filter((item) => item.schoolYearId === yearId);
    return { today, children: children.map((child) => ({ id: child.id, name: fullName(child), className: child.className ?? "" })),
      items: items.sort((left, right) => String(right.requestedAt).localeCompare(String(left.requestedAt))).map((item) => view(item, byId.get(item.studentId), actor)) };
  }
  const scope = coverage(actor), canDecide = DECIDERS.includes(actor.role), ofYear = (query) => query.get().then(rowsOf).then((rows) => rows.filter((item) => item.schoolYearId === yearId));
  const pendingRows = await ofYear(absences(db, schoolId).where("status", "==", "pending"));
  // Le nombre du Menu et du bandeau : rien d'autre n'est lu ni envoyé.
  if (body?.countOnly === true) {
    const students = await docsById(db, "students", pendingRows.map((item) => item.studentId));
    return { today, pending: pendingRows.filter((item) => scope.covers(students.get(item.studentId) ?? item)).length };
  }
  const period = PERIODS.includes(body?.period) ? body.period : "month";
  const settled = (period === "year" ? await ofYear(absences(db, schoolId))
    : (await Promise.all([...new Set([monthOf(today), monthOf(addDays(`${monthOf(today)}-01`, -1)), monthOf(addDays(today, 31))])].map((month) => ofYear(absences(db, schoolId).where("fromMonth", "==", month))))).flat()).filter((item) => !["pending", "cancelled"].includes(item.status)); // Une demande retirée par le parent ne concerne plus l'école.
  const students = await docsById(db, "students", [...pendingRows, ...settled].map((item) => item.studentId));
  const visible = (rows) => rows.filter((item) => scope.covers(students.get(item.studentId) ?? item));
  const waiting = visible(pendingRows).sort((left, right) => left.from.localeCompare(right.from) || String(left.requestedAt).localeCompare(String(right.requestedAt)));
  const families = canDecide && waiting.length ? await familiesOf({ db, schoolId, students: [...new Map(waiting.flatMap((item) => (students.has(item.studentId) ? [[item.studentId, students.get(item.studentId)]] : []))).values()] }) : [];
  const userOf = new Map(families.flatMap((family) => family.students.map((student) => [student.id, family.userIds[0]])));
  const items = await Promise.all([
    ...waiting.map(async (item) => ({ ...view(item, students.get(item.studentId), actor), ...(userOf.has(item.studentId) ? { toldAbsent: await toldAbsentDays({ db, schoolId, userId: userOf.get(item.studentId), studentId: item.studentId, days: absenceDays(item).filter((date) => date <= today) }) } : {}) })),
    ...visible(settled).sort(SEEN_FIRST).map(async (item) => ({ ...view(item, students.get(item.studentId), actor), ...(item.status === "validated" && item.to >= addDays(today, -31) ? { presentDays: await presentDays({ db, schoolId, yearId, item, today }) } : {}) })),
  ]);
  return { today, canDecide, wholeSchool: scope.wholeSchool, sections: scope.sections, period, items };
}

/** Enseignant : élèves de SES classes, aujourd'hui, et le dernier jour. Jamais le motif, ni une demande en attente ou refusée. */
async function justifiedForTeacher(db, actor, today) {
  const { schoolId, yearId } = actor, scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId);
  const teachers = rowsOf(await scoped("teachers").where("userId", "==", actor.uid).get()).filter((teacher) => teacher.status !== "inactive");
  if (!teachers.length) return [];
  const months = [...new Set([monthOf(today), monthOf(addDays(today, -13))])];
  const rows = (await Promise.all(months.map((month) => absences(db, schoolId).where("status", "==", "validated").where("fromMonth", "==", month).get().then(rowsOf)))).flat().filter((item) => item.schoolYearId === yearId && covers(item, today));
  if (!rows.length) return [];
  const own = async (name) => (await Promise.all(teachers.map((teacher) => scoped(name).where("teacherId", "==", teacher.id).get().then(rowsOf)))).flat().filter((item) => item.active === true);
  const [assignments, titulars, classes, students] = await Promise.all([own("pedagogicalAssignments"), own("classTitulars"), scoped("classes").get().then(rowsOf), docsById(db, "students", rows.map((item) => item.studentId))]);
  const classById = new Map(classes.map((item) => [item.id, item]));
  const targets = [...assignments, ...titulars.map(({ classId }) => ({ classId, schoolId, schoolYearId: yearId }))];
  const taught = (student) => targets.some((target) => { const schoolClass = classById.get(target.classId); return Boolean(schoolClass) && studentMatchesAssignment(student, target, schoolClass, classById.get(operationalBaseClassId(schoolClass))); });
  const mine = rows.filter((item) => students.has(item.studentId) && activeStudent(students.get(item.studentId), schoolId, yearId) && taught(students.get(item.studentId)));
  // Un élève qui a pointé aujourd'hui est présent.
  const here = await Promise.all(mine.map((item) => presentDays({ db, schoolId, yearId, item: { ...item, from: today, to: today }, today })));
  return mine.filter((_item, index) => !here[index].length).map((item) => ({ studentId: item.studentId, to: item.to }));
}

/** Message au parent : la décision, jamais le motif ni la raison d'un refus. Un message par compte de la famille. */
function writeNotices({ transaction, db, actor, item, family, event, title, body, nowIso }) {
  for (const userId of family?.userIds ?? []) {
    const id = `student-absence-${hash(item.id, event, userId)}`;
    transaction.set(db.doc(`notifications/${id}`), { id, schoolId: actor.schoolId, schoolYearId: actor.yearId, recipientUserId: userId, studentId: item.studentId, type: "student_absence", event, destination: "/dashboard", title, body, createdAt: nowIso, read: false });
  }
}
const agreed = (word, sex) => (sex === "F" ? `${word}e` : word);
const daysText = (days) => days.map((date) => date.split("-").reverse().join("/")).join(", ").replace(/, ([^,]*)$/, " et le $1").replaceAll(", ", ", le ");
const FROM_PART = ({ from, to }) => (from === to ? `du ${absenceDatesText({ from, to }).slice(3)}` : absenceDatesText({ from, to }));
const TEXTS = {
  student_absence_validated: ({ first, item, told, sex }) => (told.length
    ? { title: "Correction : absence justifiée", body: `${first} était ${agreed("absent", sex)} le ${daysText(told)} : cette absence est maintenant justifiée.` }
    : { title: "Absence justifiée : demande validée", body: `La demande de ${first} ${FROM_PART(item)} est validée.` }),
  student_absence_refused: ({ first, item }) => ({ title: "Absence justifiée : demande refusée", body: `La demande de ${first} ${FROM_PART(item)} est refusée. La raison est dans « Mes demandes ».` }),
  student_absence_recorded: ({ first, item, told, sex }) => (told.length ? TEXTS.student_absence_validated({ first, item, told, sex })
    : { title: "Absence justifiée : enregistrée", body: `L'absence de ${first} ${FROM_PART(item)} est enregistrée et validée par l'école.` }),
  student_absence_revoked: ({ first, item }) => ({ title: "Correction : absence non justifiée", body: `La validation de l'absence de ${first} ${FROM_PART(item)} est annulée. Cette absence n'est plus justifiée.` }),
};

/** Famille de l'élève et jours déjà annoncés « absent », lus avant l'écriture. */
async function familyOf({ db, actor, student, item, today }) {
  const [family] = await familiesOf({ db, schoolId: actor.schoolId, students: [student] });
  const told = family ? await toldAbsentDays({ db, schoolId: actor.schoolId, userId: family.userIds[0], studentId: student.id, days: absenceDays(item).filter((date) => date <= today) }) : [];
  return { family, told };
}

const signature = (actor) => ({ uid: actor.uid, role: actor.role, name: actor.name, function: actor.function });
/** Journal : lisible par d'autres rôles, donc jamais le motif ni la raison. */
const audit = ({ db, transaction, actor, event, item, text, nowIso }) => deskAudit(db, transaction, actor, actor.schoolId, `student_absence.${event}`, `Absence justifiée ${text} : ${item.studentName}, ${absenceDatesText(item)}`, STUDENT_ABSENCES, item.id, nowIso);

function cleanInput(body, today) {
  const value = { from: body?.from, to: body?.to, reason: body?.reason, detail: body?.reason === "other" ? clean(body?.detail) : "" };
  const problem = absenceDatesProblem(value, today) || absenceReasonProblem(value);
  if (problem) throw refuse(400, "invalid-argument", problem);
  return value;
}

/**
 * Crée une fiche par élève, toutes ou aucune : jamais deux demandes en attente ou validées pour le même jour. Le même envoi répété
 * (connexion coupée, double appui) retrouve ses fiches et ne crée rien de plus.
 */
async function createAll({ db, actor, students, value, requestId, extra, event, text, today, nowIso, notice }) {
  const prepared = await Promise.all(students.map(async (student) => {
    const id = `absence__${hash(actor.schoolId, actor.uid, requestId, student.id)}`;
    const item = { id, kind: KIND, schoolId: actor.schoolId, schoolYearId: actor.yearId, studentId: student.id, studentName: fullName(student), className: student.className ?? "", ...value, fromMonth: monthOf(value.from), requestedBy: signature(actor), requestedAt: nowIso, ...extra };
    return { student, item, ref: db.doc(`${STUDENT_ABSENCES}/${id}`), ...(notice ? await familyOf({ db, actor, student, item, today }) : {}) };
  }));
  return db.runTransaction(async (transaction) => {
    const existing = await Promise.all(prepared.map(({ student }) => transaction.get(absences(db, actor.schoolId).where("studentId", "==", student.id)).then(rowsOf)));
    const fresh = prepared.filter(({ item }, index) => !existing[index].some((other) => other.id === item.id));
    for (const { item } of fresh) {
      const clash = existing[prepared.findIndex((row) => row.item === item)].find((other) => blocks(other) && other.from <= item.to && item.from <= other.to);
      if (clash) throw refuse(409, "absence-overlap", `Une demande existe déjà pour ${item.studentName} ${absenceDatesText({ from: clash.from > item.from ? clash.from : item.from, to: clash.to < item.to ? clash.to : item.to })}. Choisissez d'autres dates.`);
    }
    for (const { student, item, ref, family, told } of fresh) {
      transaction.create(ref, item);
      audit({ db, transaction, actor, event, item, text, nowIso });
      if (notice) writeNotices({ transaction, db, actor, item, family, event: notice, ...TEXTS[notice]({ first: firstNameOf(student), item, told, sex: student.sexe }), nowIso });
    }
    return { created: fresh.length };
  });
}

async function request({ db, caller, body, today, nowIso }) {
  const actor = await actorOf(db, caller, body, ["parent"]), value = cleanInput(body, today(actor));
  const ids = Array.isArray(body.studentIds) ? [...new Set(body.studentIds)] : [];
  if (!ids.length || ids.length > CHILDREN_MAX) throw refuse(400, "invalid-argument", "Choisissez au moins un enfant.");
  const children = new Map((await childrenOf(db, actor)).map((child) => [child.id, child]));
  if (ids.some((id) => !children.has(id))) throw refuse(403, "permission-denied", "Cet élève n'est pas votre enfant.");
  return createAll({ db, actor, students: ids.map((id) => children.get(id)), value, requestId: requestIdOf(body), extra: { source: "parent", status: "pending" }, event: "requested", text: "demandée", today: today(actor), nowIso });
}
function requestIdOf(body) {
  if (typeof body.requestId !== "string" || !ID.test(body.requestId)) throw refuse(400, "invalid-argument", "Demande invalide. Recommencez.");
  return body.requestId;
}

async function studentInScope({ db, actor, studentId }) {
  const snapshot = typeof studentId === "string" && ID.test(studentId) ? await db.doc(`students/${studentId}`).get() : null;
  const student = snapshot?.exists ? { ...snapshot.data(), id: studentId } : null;
  if (student?.schoolId !== actor.schoolId || !coverage(actor).covers(student)) throw refuse(403, "permission-denied", "Élève hors de vos sections.");
  return student;
}

/** Absence apportée en personne : validée tout de suite, au nom de celui qui l'enregistre. */
async function record({ db, caller, body, today, nowIso }) {
  const actor = await actorOf(db, caller, body, DECIDERS), value = cleanInput(body, today(actor));
  const student = await studentInScope({ db, actor, studentId: body.studentId });
  if (!activeStudent(student, actor.schoolId, actor.yearId)) throw refuse(409, "failed-precondition", "Cet élève n'est plus inscrit cette année.");
  return createAll({ db, actor, students: [student], value, requestId: requestIdOf(body), extra: { source: "in_person", status: "validated", decidedBy: signature(actor), decidedAt: nowIso }, event: "recorded", text: "enregistrée en personne", today: today(actor), nowIso, notice: "student_absence_recorded" });
}

async function itemOf({ db, actor, id }) {
  const ref = typeof id === "string" && ID.test(id) ? db.doc(`${STUDENT_ABSENCES}/${id}`) : null, snapshot = ref ? await ref.get() : null;
  const item = snapshot?.exists ? { ...snapshot.data(), id } : null;
  if (item?.kind !== KIND || item.schoolId !== actor.schoolId) throw refuse(404, "not-found", "Cette demande n'existe plus. La liste est rechargée.");
  return { ref, item };
}
const already = ({ status, decidedBy, cancelledBy }) => ({ already: true, status, by: person(status === "cancelled" || status === "revoked" ? cancelledBy : decidedBy) });

/** Change l'état seulement s'il est encore celui attendu : la première réponse compte, les suivantes ne changent rien. */
async function change({ db, actor, ref, item, from, patch, event, text, notice, nowIso, student, today }) {
  const { family, told } = notice ? await familyOf({ db, actor, student, item, today }) : {};
  return db.runTransaction(async (transaction) => {
    const current = (await transaction.get(ref)).data();
    if (current?.status !== from) return already(current ?? { status: "cancelled" });
    transaction.set(ref, { ...current, ...patch });
    audit({ db, transaction, actor, event, item, text, nowIso });
    if (notice) writeNotices({ transaction, db, actor, item, family, event: notice, ...TEXTS[notice]({ first: firstNameOf(student), item, told, sex: student.sexe }), nowIso });
    return { saved: true, status: patch.status };
  });
}

async function cancel({ db, caller, body, nowIso }) {
  const actor = await actorOf(db, caller, body, ["parent"]), { ref, item } = await itemOf({ db, actor, id: body.id });
  if (!(await childrenOf(db, actor)).some((child) => child.id === item.studentId)) throw refuse(403, "permission-denied", "Cet élève n'est pas votre enfant.");
  return change({ db, actor, ref, item, from: "pending", patch: { status: "cancelled", cancelledBy: signature(actor), cancelledAt: nowIso }, event: "cancelled", text: "annulée par le parent", nowIso });
}

async function decide({ db, caller, body, today, nowIso }) {
  const actor = await actorOf(db, caller, body, DECIDERS), { ref, item } = await itemOf({ db, actor, id: body.id });
  const student = await studentInScope({ db, actor, studentId: item.studentId }), common = { db, actor, ref, item, student, nowIso, today: today(actor) };
  const decided = { decidedBy: signature(actor), decidedAt: nowIso };
  if (body.operation === "validate") return change({ ...common, from: "pending", patch: { status: "validated", ...decided }, event: "validated", text: "validée", notice: "student_absence_validated" });
  if (body.operation === "revoke") return change({ ...common, from: "validated", patch: { status: "revoked", cancelledBy: signature(actor), cancelledAt: nowIso }, event: "revoked", text: ": validation annulée", notice: "student_absence_revoked" });
  const refusal = clean(body.refusal);
  if (!refusal) throw refuse(400, "invalid-argument", "Écrivez la raison du refus.");
  if (refusal.length > REFUSAL_MAX) throw refuse(400, "invalid-argument", `Raison trop longue : ${REFUSAL_MAX} caractères au plus.`);
  return change({ ...common, from: "pending", patch: { status: "refused", refusal, ...decided }, event: "refused", text: "refusée", notice: "student_absence_refused" });
}

const OPERATIONS = { request, cancel, record, validate: decide, refuse: decide, revoke: decide };
export async function saveStudentAbsence({ db, caller, body, nowMs = Date.now() }) {
  const run = Object.hasOwn(OPERATIONS, String(body?.operation)) ? OPERATIONS[body.operation] : null;
  if (!run) throw refuse(400, "invalid-argument", "Action inconnue.");
  return run({ db, caller, body, nowIso: new Date(nowMs).toISOString(), today: (actor) => schoolToday(nowMs, actor.timeZone) });
}
