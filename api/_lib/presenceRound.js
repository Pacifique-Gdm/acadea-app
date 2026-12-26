// TOUR DES PRÉSENCES (décisions définitives de Pacifique, 26/12/2026) : lancé par le programme existant de 10 minutes, à chaque état
// envoyé par le terminal, et après une présence manuelle. Il fait seulement ce qui est dû : panne du terminal (2), liste après la
// récréation (4), verdict et message aux parents (5 et 6), relance (5.8). Les présences elles-mêmes ne changent jamais ici.
import { resolveDeskActor, resolveSchoolTimeZone, wallTimeToInstant } from "./biometricSync.js";
import { absenceCountedOn, readAttendanceConnection } from "./attendanceConnection.js";
import { familiesOf, firstNameOf, writePresenceNotices } from "./familyNotices.js";
import { addDays, schoolToday } from "./leaveRules.js";
import { attendanceSettingsPath, loadPresenceContext, studentSection } from "./presenceDay.js";
import { CHOICES, classTimeline, familyVerdictText, missingListText, reminderText, studentVerdict, terminalBackText, terminalDown, terminalDownText } from "./presenceVerdict.js";
import { readClassHours } from "./schoolClosed.js";
import { readPauses } from "./schoolLeave.js";
import { getSchoolSections, resolveSectionAuthority } from "./sectionAuthority.js";
import { studentDayStates } from "./studentPresence.js";
import { TERMINAL_COVERAGE, coverageOf } from "./terminalCoverage.js";
import { blocksDocumentPath, storedBlocks } from "./timetableBlocks.js";
import { studyClassSection } from "./timetableValidationBundle.js";

const MINUTE_MS = 60_000, HOUR_MS = 60 * MINUTE_MS;
/** Après une coupure, le message part à la reprise, trois jours au plus. */
const DAYS_BACK = 3;
/** Jamais de message la nuit. */
const DAY_START = "05:00", DAY_END = "22:00";
/** Un seul tour à la fois par école : deux tours en même temps écriraient deux messages. */
const LOCK_MS = 60_000;
/** Présences encore attendues : relues toutes les 10 minutes pendant une heure, puis toutes les heures. */
const RETRY_MS = 9 * MINUTE_MS, SLOW_RETRY_MS = 55 * MINUTE_MS;
/** Un enfant « À vérifier » fait attendre l'unique message de ses parents jusqu'à la fin des cours, 40 minutes après le verdict. */
const WAIT_MS = 40 * MINUTE_MS;
const STAFF_ROLES = ["discipline_director", "secretary", "school_admin", "study_director"];

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const part = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "_");
const refuse = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
const instantOf = (date, time, timeZone) => {
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = time.split(":").map(Number);
  return wallTimeToInstant({ year, month, day, hour, minute, second: 0 }, timeZone);
};
const className = (item) => (item.subClassLabel && !String(item.name).trim().endsWith(item.subClassLabel) ? `${item.name} ${item.subClassLabel}` : item.name);
const fullName = (student) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ");
const unique = (values) => [...new Set(values)].sort();

/** Une ligne par classe qui a cours ce jour-là : ses heures en millisecondes. École sans aucune classe : une ligne par section. */
function linesOf({ classes, sections, date, timeZone, ...rules }) {
  const open = classes.filter((item) => item.active !== false);
  const all = open.length ? open : sections.map((section) => ({ id: `sans:${section}`, name: section, section }));
  return all.map((schoolClass) => ({ schoolClass, ...classTimeline({ schoolClass, classes: open, date, ...rules }) })).filter((line) => line.works).map((line) => {
    const ms = (time) => (time ? instantOf(date, time, timeZone) : null);
    // Panne pendant les heures de cours : heures inconnues, la journée de 8 h à 16 h (comme « terminal muet »).
    return { ...line, section: studyClassSection(line.schoolClass), startMs: ms(line.hours?.start ?? line.arrival ?? "08:00"), rollCallMs: ms(line.rollCallAt), verdictMs: ms(line.verdictAt), endMs: ms(line.endAt ?? "16:00") };
  });
}

const emptyDay = () => ({ lists: [], verdicts: [], reminded: [], open: false, triedAt: null });
/** Classes qui ont cours à cet instant. */
const during = (lines, ms) => (lines ?? []).filter((line) => line.startMs <= ms && ms < line.endMs);
/**
 * Ce qui est dû maintenant. days : ce qui est déjà fait, par jour. outage : panne déjà annoncée. Une panne d'école commence avec le
 * premier terminal en panne et finit quand TOUS fonctionnent : une alerte et un retour, quel que soit le nombre de terminaux.
 */
function dueWork({ linesByDate, days, outage, today, nowMs, isDown, allBack, force }) {
  const told = outage && !(CHOICES.alertEveryDay && outage.date !== today);
  const work = { down: isDown && !told ? during(linesByDate.get(today), nowMs) : [], back: Boolean(outage) && allBack, lists: [], verdictDates: [] };
  for (const [date, lines] of linesByDate) {
    const done = days[date] ?? emptyDay();
    if (date === today) {
      work.lists = lines.filter((line) => line.rollCallMs !== null && line.verdictMs !== null && line.rollCallMs <= nowMs && nowMs < line.verdictMs && !done.lists.includes(line.rollCallAt));
    }
    const passed = lines.filter((line) => line.verdictMs !== null && line.verdictMs <= nowMs);
    const fresh = passed.some((line) => !done.verdicts.includes(line.verdictAt));
    const wait = date === today && nowMs - Math.max(0, ...passed.map((line) => line.verdictMs)) < HOUR_MS ? RETRY_MS : SLOW_RETRY_MS;
    if (passed.length && (fresh || (done.open && (force || !done.triedAt || nowMs - Date.parse(done.triedAt) >= wait)))) work.verdictDates.push(date);
  }
  return work;
}
const nothing = (work) => !work.down.length && !work.back && !work.lists.length && !work.verdictDates.length;

/** Réserve le tour et relit ce qui est fait ; null si un autre tour travaille déjà. */
async function claim(db, ref, { nowMs, fresh }) {
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref), stored = snapshot.exists ? snapshot.data() : fresh;
    if (stored.lockUntil && Date.parse(stored.lockUntil) > nowMs) return null;
    transaction.set(ref, { ...stored, lockUntil: new Date(nowMs + LOCK_MS).toISOString() });
    return stored;
  });
}

/** Personnel prévenu : { userId, role, covers(section) }, chacun ses sections. Sans section : rien, comme partout. */
export async function staffOf(db, schoolId, school, roles) {
  const users = (await Promise.all(roles.map((role) => db.collection("users").where("schoolId", "==", schoolId).where("role", "==", role).get().then(rowsOf)))).flat();
  return users.filter((user) => user.status !== "inactive" && user.status !== "archived" && user.active !== false && !user.archivedAt).map((user) => {
    const authority = resolveSectionAuthority(user, school);
    return { userId: user.id, role: user.role, covers: (section) => authority.wholeSchool || authority.sections.includes(section) };
  });
}

/** Une école. force : une présence manuelle vient d'être faite, les présences attendues sont relues tout de suite. */
export async function runPresenceRound({ db, schoolId, school: known, nowMs = Date.now(), force = false }) {
  const none = { sent: 0 };
  const school = known ?? (await db.doc(`schools/${schoolId}`).get()).data();
  if (!school || school.status !== "active" || !school.activeSchoolYearId) return none;
  const timeZone = resolveSchoolTimeZone(school.timeZone), today = schoolToday(nowMs, timeZone), yearId = school.activeSchoolYearId;
  if (nowMs < instantOf(today, DAY_START, timeZone) || nowMs >= instantOf(today, DAY_END, timeZone)) return none;
  const connection = await readAttendanceConnection({ db, schoolId, timeZone });
  if (!absenceCountedOn(connection, today)) return none;

  const ref = db.doc(`${TERMINAL_COVERAGE}/presence-round__${part(schoolId)}`);
  const [hours, settingsSnapshot, pauses, blocksSnapshot, stateSnapshot, terminals] = await Promise.all([
    readClassHours({ db, schoolId, schoolYearId: yearId, nowMs }), db.doc(attendanceSettingsPath(schoolId, yearId)).get(), readPauses(db, schoolId), db.doc(blocksDocumentPath(schoolId, yearId)).get(), ref.get(),
    db.collection("biometricTerminals").where("schoolId", "==", schoolId).get().then(rowsOf),
  ]);
  const inService = terminals.filter((terminal) => terminal.status !== "disabled" && !terminal.replacedByTerminalId);
  const states = await Promise.all(inService.map(async (terminal) => { const found = await db.doc(`${TERMINAL_COVERAGE}/${terminal.id}`).get(); return coverageOf(found.exists ? found.data() : null, schoolId); }));
  // Un état écrit un autre jour ne dit rien d'aujourd'hui.
  const isDown = states.some((state) => terminalDown(state, nowMs) && state.stateAt && schoolToday(Date.parse(state.stateAt), timeZone) === today), allBack = states.every((state) => !state.downSince);
  const rules = { classes: hours.classes, periods: hours.periods, settings: settingsSnapshot.exists ? settingsSnapshot.data() : undefined, pauses, sections: getSchoolSections(school), blocks: storedBlocks(blocksSnapshot, schoolId, yearId), timeZone };

  const prior = stateSnapshot.exists ? stateSnapshot.data() : null, since = prior?.since ?? today;
  const dates = Array.from({ length: DAYS_BACK + 1 }, (_, index) => addDays(today, index - DAYS_BACK)).filter((date) => date >= since && absenceCountedOn(connection, date));
  const linesByDate = new Map(dates.map((date) => [date, linesOf({ ...rules, date })]));
  // Premier tour de l'école : ce qui est déjà passé aujourd'hui ne part pas, jamais de vieux messages.
  const old = (linesByDate.get(today) ?? []).filter((line) => line.verdictMs !== null && line.verdictMs <= nowMs - 2 * RETRY_MS);
  const first = { schoolId, since: today, days: { [today]: { ...emptyDay(), verdicts: unique(old.map((line) => line.verdictAt)) } } };
  const due = ({ days = {}, outage }) => dueWork({ linesByDate, days, outage, today, nowMs, isDown, allBack, force });
  if (nothing(due(prior ?? first))) { if (!prior) await ref.set(first); return none; }
  const claimed = await claim(db, ref, { nowMs, fresh: first });
  if (!claimed) return none;
  const days = Object.fromEntries(dates.map((date) => [date, { ...emptyDay(), ...claimed.days?.[date] }])), work = due({ ...claimed, days }), nowIso = new Date(nowMs).toISOString();
  const endOfDay = new Date(instantOf(addDays(today, 1), "00:00", timeZone)).toISOString();
  let sent = 0, outage = claimed.outage ?? null;
  const write = async (event, date, notices, sendBefore) => { if (notices.length) sent += await writePresenceNotices({ db, schoolId, yearId, event, date, notices, sendBefore, nowIso }); };
  try {
    if (!nothing(work)) {
      const staff = await staffOf(db, schoolId, school, work.down.length || work.back ? STAFF_ROLES : ["discipline_director"]);
      const directors = staff.filter((person) => person.role === "discipline_director");
      if (work.down.length) {
        // 2.1 à 2.7 : chacun, avec l'heure calculée de SES classes.
        const notices = staff.flatMap(({ userId, role, covers }) => {
          const own = work.down.filter((line) => covers(line.section));
          if (!own.length) return [];
          const ahead = own.filter((line) => line.rollCallMs === null || line.rollCallMs > nowMs);
          const text = terminalDownText({ role, hours: unique(ahead.map((line) => line.rollCallAt).filter(Boolean)), late: !ahead.length });
          return [{ userId, key: nowIso, title: "Terminal en panne", body: text }];
        });
        await write("terminal_down", today, notices, new Date(Math.max(...work.down.map((line) => line.endMs))).toISOString());
        if (notices.length) outage = { date: today, alertedAt: nowIso, userIds: notices.map(({ userId }) => userId) };
      }
      if (work.back) {
        // 2.8 et 2.9 : aux personnes prévenues de la panne, seulement si le terminal est revenu pendant les heures de cours.
        const last = states.map((state) => state.back).filter((back) => back && back.seenAt >= outage.alertedAt).sort((left, right) => left.seenAt.localeCompare(right.seenAt)).at(-1);
        const open = during(linesByDate.get(today), nowMs);
        if (last && open.length && during(open, Date.parse(last.seenAt)).length) {
          const time = last.at ? new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(last.at)) : null;
          await write("terminal_back", today, staff.filter(({ userId }) => outage.userIds.includes(userId)).map(({ userId }) => ({ userId, key: outage.alertedAt, title: "Terminal rétabli", body: terminalBackText(time) })), new Date(Math.max(...open.map((line) => line.endMs))).toISOString());
        }
        outage = null;
      }
      if (work.lists.length || work.verdictDates.length) {
        const [context, students] = await Promise.all([loadPresenceContext({ db, schoolId, school, nowMs, yearId }).then((loaded) => ({ ...loaded, blocks: rules.blocks })),
          db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).get().then((found) => rowsOf(found).filter((student) => (student.status ?? "ACTIVE") === "ACTIVE" && !student.deletedAt))]);
        const readDay = async (date) => {
          const [passages, attendance] = await Promise.all([db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get().then(rowsOf),
            db.collection("attendance").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).where("attendanceDate", "==", date).get().then(rowsOf)]);
          return { records: new Map(attendance.map((record) => [record.studentId, record])), states: studentDayStates(context, { date, students, passages }) };
        };
        const perDate = new Map(await Promise.all(unique([...work.verdictDates, ...(work.lists.length ? [today] : [])]).map(async (date) => [date, await readDay(date)])));
        /** Élèves choisis, rangés par classe, pour les sections d'une personne. */
        const byClass = (covers, inGroup, chosen) => {
          const groups = new Map();
          for (const student of students) {
            const { line } = perDate.get(today).states.get(student.id);
            if (!line?.works || !inGroup(line) || !covers(studentSection(student) ?? line.section)) continue;
            const key = line.schoolClass.id, group = groups.get(key) ?? { name: className(line.schoolClass), total: 0, missing: [] };
            group.total += 1;
            if (chosen(student)) group.missing.push(fullName(student));
            groups.set(key, group);
          }
          return [...groups.values()].filter((group) => group.missing.length).map((group) => ({ ...group, missing: group.missing.sort((left, right) => left.localeCompare(right, "fr")) })).sort((left, right) => left.name.localeCompare(right.name, "fr"));
        };
        if (work.lists.length) {
          // 4.1 : une liste par groupe de classes qui a la même récréation.
          const { records, states: seen } = perDate.get(today);
          for (const time of unique(work.lists.map((line) => line.rollCallAt))) {
            const until = Math.max(...work.lists.filter((line) => line.rollCallAt === time).map((line) => line.verdictMs));
            await write("roll_call_list", today, directors.flatMap(({ userId, covers }) => {
              const classes = byClass(covers, (line) => line.rollCallAt === time, (student) => !records.has(student.id) && !["present", "late"].includes(seen.get(student.id).state));
              return classes.length ? [{ userId, key: time, title: "Élèves sans passage", ...missingListText(classes) }] : [];
            }), new Date(until).toISOString());
            days[today].lists = unique([...days[today].lists, time]);
          }
        }
        for (const date of work.verdictDates) {
          const { records, states: seen } = perDate.get(date), passed = linesByDate.get(date).filter((line) => line.verdictMs !== null && line.verdictMs <= nowMs);
          // V3 : seul endroit où l'on regarde si l'élève a déjà une empreinte, une carte ou un passage.
          const enrolled = CHOICES.unknownToTerminal === "absent" ? null : new Set((await db.collection("biometricPersonNumbers").where("schoolId", "==", schoolId).get().then(rowsOf))
            .filter((item) => item.personType === "student" && (item.last || item.firstFingerprintAt || item.firstCardAt)).map((item) => item.personId));
          const verdicts = new Map(students.map((student) => {
            const { line, state, arrivedAt } = seen.get(student.id), verdictMs = line?.verdictAt ? instantOf(date, line.verdictAt, timeZone) : null;
            return [student.id, { verdictMs, time: arrivedAt, verdict: studentVerdict({ record: records.get(student.id), state, works: Boolean(line?.works && verdictMs !== null), passed: verdictMs !== null && verdictMs <= nowMs, knownToTerminal: enrolled?.has(student.id) ?? true }) }];
          }));
          const unsure = (id) => ["to_verify", "waiting"].includes(verdicts.get(id).verdict);
          const told = new Map((await db.collection("notifications").where("schoolId", "==", schoolId).where("event", "==", "attendance_verdict").where("attendanceDate", "==", date).get().then(rowsOf)).flatMap((row) => Object.entries(row.verdicts ?? {})));
          const families = await familiesOf({ db, schoolId, students });
          await write("attendance_verdict", date, families.flatMap(({ userIds, students: children }) => {
            const waits = children.some(({ id }) => verdicts.get(id).verdict === "pending" || (unsure(id) && nowMs < verdicts.get(id).verdictMs + WAIT_MS));
            if (waits && CHOICES.waitForLastChild) return [];
            const ready = children.filter(({ id }) => ["present", "absent"].includes(verdicts.get(id).verdict) && (!told.has(id) || (CHOICES.resendAfterCorrection && told.get(id) !== verdicts.get(id).verdict)));
            if (!ready.length) return [];
            const summary = Object.fromEntries(ready.map(({ id }) => [id, verdicts.get(id).verdict]));
            const body = familyVerdictText(ready.map((student) => ({ firstName: firstNameOf(student), sex: student.sexe, verdict: summary[student.id], time: verdicts.get(student.id).time })), date === today ? null : date);
            return userIds.map((userId) => ({ userId, studentIds: ready.map(({ id }) => id), key: CHOICES.resendAfterCorrection ? Object.values(summary).join() : "", title: "Présence", body, extra: { verdicts: summary } }));
          }), date === today ? endOfDay : null);
          if (date === today) {
            // 5.8 : relance une fois par heure de verdict, pour les élèves encore « À vérifier ».
            for (const time of unique(passed.map((line) => line.verdictAt)).filter((item) => !days[date].reminded.includes(item))) {
              const notices = directors.flatMap(({ userId, covers }) => {
                const classes = byClass(covers, (line) => line.verdictAt === time, (student) => verdicts.get(student.id).verdict === "to_verify");
                return classes.length ? [{ userId, key: time, title: "Présence manuelle à faire", ...reminderText(classes) }] : [];
              });
              await write("roll_call_reminder", date, notices, endOfDay);
              if (notices.length) days[date].reminded = unique([...days[date].reminded, time]);
            }
          }
          days[date] = { ...days[date], verdicts: unique([...days[date].verdicts, ...passed.map((line) => line.verdictAt)]), open: students.some(({ id }) => unsure(id)), triedAt: nowIso };
        }
      }
    }
  } finally {
    await ref.set({ schoolId, since: claimed.since ?? today, days, outage, lockUntil: null, updatedAt: nowIso });
  }
  return { sent };
}

/** Toutes les écoles qui ont un terminal. Une école en erreur n'empêche pas les autres. */
export async function runPresenceRounds({ db, nowMs = Date.now() }) {
  const terminals = await db.collection("biometricTerminals").get().then(rowsOf);
  const schools = unique(terminals.filter((terminal) => terminal.status !== "disabled" && !terminal.replacedByTerminalId && terminal.schoolId).map((terminal) => terminal.schoolId));
  const results = await Promise.allSettled(schools.map((schoolId) => runPresenceRound({ db, schoolId, nowMs })));
  for (const item of results) if (item.status === "rejected") console.error("Tour des présences en échec pour une école.", item.reason instanceof Error ? item.reason.message : item.reason);
  return { schools: schools.length, sent: results.reduce((total, item) => total + (item.status === "fulfilled" ? item.value.sent : 0), 0), failed: results.filter((item) => item.status === "rejected").length };
}

/** Le Directeur de discipline vient de faire des présences à la main : celles qui étaient attendues partent tout de suite. */
export async function requestPresenceRound({ db, caller, body, nowMs = Date.now() }) {
  const actor = await resolveDeskActor(db, caller, body?.schoolId);
  if (actor.teachers || !actor.hasScope) throw refuse(403, "permission-denied", "Action réservée au Directeur de discipline.");
  const { schoolYearId, date, studentIds } = body;
  if (schoolYearId !== actor.school.activeSchoolYearId || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(studentIds) || !studentIds.length || studentIds.length > 500
    || studentIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(id))) throw refuse(400, "invalid-argument", "Demande invalide.");
  // Ses sections seulement : un élève d'une autre section, ou d'une autre école, fait refuser la demande.
  const students = await Promise.all([...new Set(studentIds)].map(async (id) => { const found = await db.doc(`students/${id}`).get(); return found.exists ? { ...found.data(), id } : null; }));
  if (!students.every((student) => student?.schoolId === body.schoolId && actor.coversStudent(student))) throw refuse(403, "permission-denied", "Élève hors de vos sections.");
  return runPresenceRound({ db, schoolId: body.schoolId, school: actor.school, nowMs, force: true });
}
