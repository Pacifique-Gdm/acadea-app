// Présence des élèves (règles définitives, Pacifique, 25/12/2026) : ce que veut dire « aucune présence enregistrée » pour chaque
// élève et chaque jour, et l'avis de retard aux parents. « Absent » seulement à l'heure du verdict (26/12/2026, presenceVerdict.js),
// quand le terminal a tout envoyé. Les états sont calculés à la lecture : aucune présence n'est créée ni changée ici.
import { enrollmentId, resolveDeskActor, resolveSchoolTimeZone } from "./biometricSync.js";
import { absenceCountedOn, readAttendanceConnection } from "./attendanceConnection.js";
import { addDays, schoolToday } from "./leaveRules.js";
import { classPresence, countedTime, loadPresenceContext, studentClass, studentSection } from "./presenceDay.js";
import { afterClasses } from "./presenceVerdict.js";
import { justifiedStudents } from "./studentAbsence.js";
import { justifiedState } from "./studentAbsenceRules.js";

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const chunks = (values, size) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, index * size + size));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 7;
const passagesOn = async (db, schoolId, date) => rowsOf(await db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get());

const classOf = new WeakMap();
/** Classe d'un élève, cherchée une seule fois par lecture. */
function classIn(context, student) {
  if (!classOf.has(context)) classOf.set(context, new Map());
  const known = classOf.get(context);
  if (!known.has(student.id)) known.set(student.id, studentClass(context, student));
  return known.get(student.id);
}

/**
 * État de chaque élève ce jour-là, SANS regarder les présences enregistrées : { state, line, arrivedAt }. line : sa classe et ses
 * heures (null = classe inconnue) ; arrivedAt : heure de son premier passage, jamais après la fin des cours. L'écran montre d'abord la présence enregistrée ;
 * seule une pause efface une absence ou un retard.
 */
export function studentDayStates(context, { date, students, passages }) {
  const byClass = new Map(), own = new Map();
  for (const passage of passages) if (passage.personType === "student" && passage.personId && !passage.flags?.includes("clock_unreliable")) own.set(passage.personId, [...(own.get(passage.personId) ?? []), passage]);
  return new Map(students.map((student) => {
    // École sans aucune classe réglée : la classe écrite sur la fiche de l'élève, avec les jours et l'heure d'arrivée de sa section.
    const schoolClass = classIn(context, student) ?? (context.classes.some((item) => item.active !== false) || !student.className ? null : { id: `sans:${student.className}`, name: student.className, section: studentSection(student) });
    const section = schoolClass ? null : studentSection(student), key = schoolClass?.id ?? `sans:${section}`;
    if (!byClass.has(key)) byClass.set(key, classPresence(context, { date, schoolClass, section, passages }));
    const { line, state } = byClass.get(key), mine = own.get(student.id) ?? [];
    const arrivedAt = mine.map(countedTime).filter((time) => time && !afterClasses(time, line?.endAt)).sort()[0]?.slice(0, 5) ?? null;
    let value = state({ personId: student.id, ...(arrivedAt ? { arrival: { time: arrivedAt, late: false } } : {}) });
    // Un passage encore à traiter : cet élève est peut-être venu.
    if (!arrivedAt && !["paused", "no_class"].includes(value) && mine.some((passage) => !passage.resolution && ["to_check", "incomplete"].includes(passage.outcome))) value = "to_verify";
    return [student.id, { state: value, line, arrivedAt }];
  }));
}

/**
 * V3 : élèves déjà enregistrés au terminal (empreinte ou carte), avec le jour où il les a vus la première fois ; absent de la liste =
 * pas encore enregistré. Une fiche par élève demandé, jamais toute l'école.
 */
export async function readEnrollments({ db, schoolId, timeZone, ids }) {
  const known = new Map();
  for (const group of chunks(ids, 100)) await Promise.all(group.map(async (id) => {
    const found = await db.doc(`biometricPersonNumbers/${enrollmentId(schoolId, "student", id)}`).get(), row = found.exists ? found.data() : null;
    if (row?.schoolId !== schoolId || !(row.firstFingerprintAt || row.firstCardAt || row.last)) return;
    const first = [row.firstFingerprintAt, row.firstCardAt].filter(Boolean).sort()[0];
    known.set(id, first ? schoolToday(Date.parse(first), timeZone) : "");
  }));
  return known;
}

/** Comme studentDayStates, pour plusieurs jours : « absent » devient « à vérifier » pour un élève pas encore enregistré ce jour-là (V3). */
export async function studentStates({ db, context, students, days }) {
  const all = days.map((day) => studentDayStates(context, { ...day, students }));
  const ids = students.map(({ id }) => id).filter((id) => all.some((states) => states.get(id).state === "absent"));
  const [known, justified] = await Promise.all([ids.length ? readEnrollments({ db, schoolId: context.schoolId, timeZone: context.timeZone, ids }) : new Map(), justifiedStudents({ db, schoolId: context.schoolId, dates: days.map(({ date }) => date) })]);
  return all.map((states, index) => new Map([...states].map(([id, value]) => {
    // Absence justifiée (29/12/2026) : elle remplace seulement « pas là » ; un élève qui a pointé reste présent, une pause reste une pause.
    if (justified.get(days[index].date).has(id) && justifiedState(value.state) !== value.state) return [id, { ...value, state: "justified" }];
    return [id, value.state === "absent" && !(known.has(id) && known.get(id) <= days[index].date) ? { ...value, state: "to_verify", unregistered: true } : value];
  })));
}

const activeStudents = async (db, schoolId, yearId) => rowsOf(await db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).get())
  .filter((student) => (student.status ?? "ACTIVE") === "ACTIVE" && !student.deletedAt);

/** Écran « Présence des élèves » : une semaine, ses sections seulement. Les élèves de même situation sont réunis (réponse courte). */
export async function readStudentPresence({ db, caller, body, nowMs = Date.now() }) {
  const { schoolId, schoolYearId, dates } = body ?? {};
  const actor = await resolveDeskActor(db, caller, schoolId);
  const refuse = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
  if (actor.teachers) throw refuse(403, "permission-denied", "Lecture réservée au Directeur de discipline.");
  if (typeof schoolYearId !== "string" || !schoolYearId || schoolYearId.length > 160 || !Array.isArray(dates) || !dates.length || dates.length > MAX_DAYS || dates.some((date) => typeof date !== "string" || !DATE.test(date))) throw refuse(400, "invalid-argument", "Demande invalide.");
  const days = [...new Set(dates)].sort();
  const [context, students, passages] = await Promise.all([
    loadPresenceContext({ db, schoolId, school: actor.school, nowMs, yearId: schoolYearId }), activeStudents(db, schoolId, schoolYearId),
    Promise.all(days.map((date) => passagesOn(db, schoolId, date))),
  ]);
  const mine = actor.hasScope ? students.filter((student) => actor.coversStudent(student)) : [];
  const states = await studentStates({ db, context, students: mine, days: days.map((date, index) => ({ date, passages: passages[index] })) });
  const groups = new Map();
  for (const student of mine) {
    const week = Object.fromEntries(days.map((date, index) => [date, states[index].get(student.id).state])), key = JSON.stringify(week);
    if (!groups.has(key)) groups.set(key, { students: [], days: week });
    groups.get(key).students.push(student.id);
  }
  const active = context.terminals.filter((terminal) => !terminal.retired && terminal.since);
  return { connection: context.connection, timeZone: context.timeZone, today: context.today, groups: [...groups.values()], lastSyncAt: active.map((terminal) => terminal.lastSyncAt).filter(Boolean).sort()[0] ?? null };
}

// ---------------------------------------------------------------------------
// Avis de retard aux parents, dès le passage au terminal (Pacifique, 26/12/2026). Présence et absence : presenceRound.js.
// ---------------------------------------------------------------------------
const fullName = (student) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ");
const dayText = (date) => date.split("-").reverse().join("/");
const part = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "_");
const recordIdOf = (schoolId, yearId, studentId, date) => `attendance__${[schoolId, yearId, studentId, date].map(part).join("__")}`;

/** Écrit les avis de retard, un au plus par élève et par jour, au parent lié seulement. L'alerte du téléphone relit la fiche. */
async function writeLateNotices({ db, schoolId, yearId, date, rows, nowIso }) {
  const ready = [];
  for (const group of chunks(rows, 50)) ready.push(...(await Promise.all(group.map(async ({ student, time }) => {
    if (typeof student.parentId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(student.parentId)) return null;
    const recordId = recordIdOf(schoolId, yearId, student.id, date), id = `notif-late-${recordId}`;
    const [parent, known] = await Promise.all([db.doc(`parents/${student.parentId}`).get(), db.doc(`notifications/${id}`).get()]);
    if (known.exists || !parent.exists || parent.data().schoolId !== schoolId || !parent.data().studentIds?.includes(student.id)) return null;
    const studentName = fullName(student), agreed = student.sexe === "F" ? "e" : "";
    return { id, schoolId, schoolYearId: yearId, recipientRole: "parent", parentId: student.parentId, studentId: student.id, studentName, type: "attendance",
      module: "attendance", event: "student_late", attendanceId: recordId, attendanceDate: date, arrivalTime: time, title: "Retard", createdAt: nowIso, read: false,
      body: `Votre enfant ${studentName} est arrivé${agreed} en retard à l'école le ${dayText(date)} à ${time.replace(":", " h ")}.` };
  }))).filter(Boolean));
  for (const group of chunks(ready, 400)) {
    const batch = db.batch();
    for (const notice of group) batch.set(db.doc(`notifications/${notice.id}`), notice);
    await batch.commit();
  }
  return ready.length;
}

const isTerminalLate = (record) => record?.source === "biometric" && record.status === "late";
/** Après une coupure, l'avis part à la reprise, trois jours au plus. */
const DAYS_BACK = 3;
/**
 * Retards, dès la réception des passages (26/12/2026) : à appeler une fois TOUT l'envoi traité, car un passage plus tôt du même
 * envoi peut mettre l'élève à l'heure. La fiche de présence est relue : elle a le dernier mot. École coupée : le message part à
 * la reprise avec la date du retard, trois jours au plus. Pause et jour sans cours : le passage n'est jamais « en retard ».
 */
export async function sendLateNotices({ db, schoolId, school, schoolYearId, arrivals, nowMs = Date.now() }) {
  const timeZone = resolveSchoolTimeZone(school.timeZone), today = schoolToday(nowMs, timeZone), byDate = new Map();
  for (const { studentId, date } of arrivals) if (date >= addDays(today, -DAYS_BACK) && date <= today) byDate.set(date, (byDate.get(date) ?? new Set()).add(studentId));
  if (!byDate.size) return { sent: 0 };
  const connection = await readAttendanceConnection({ db, schoolId, timeZone });
  const hour = new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const sent = await Promise.all([...byDate].filter(([date]) => absenceCountedOn(connection, date)).map(async ([date, studentIds]) => {
    const rows = (await Promise.all([...studentIds].map(async (id) => {
      const [student, record] = await Promise.all([db.doc(`students/${id}`).get(), db.doc(`attendance/${recordIdOf(schoolId, schoolYearId, id, date)}`).get()]);
      if (!student.exists || student.data().schoolId !== schoolId || !record.exists || !isTerminalLate(record.data())) return null;
      return { student: { ...student.data(), id }, time: hour.format(new Date(record.data().recordedAt)) };
    }))).filter(Boolean);
    return writeLateNotices({ db, schoolId, yearId: schoolYearId, date, rows, nowIso: new Date(nowMs).toISOString() });
  }));
  return { sent: sent.reduce((total, count) => total + count, 0) };
}
