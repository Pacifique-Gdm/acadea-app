// TOUR DES PRÉSENCES (décisions définitives de Pacifique, 26/12/2026) : lancé par le programme existant de 10 minutes, à chaque état
// envoyé par le terminal, et après une présence manuelle. Il fait seulement ce qui est dû : panne du terminal (2), liste après la
// récréation (4), verdict et message aux parents (5 et 6), relance (5.8). Les présences elles-mêmes ne changent jamais ici.
import { resolveDeskActor, resolveSchoolTimeZone, wallTimeToInstant } from "./biometricSync.js";
import { absenceCountedOn, readAttendanceConnection } from "./attendanceConnection.js";
import { familiesOf, firstNameOf, writePresenceNotices } from "./familyNotices.js";
import { addDays, schoolToday } from "./leaveRules.js";
import { attendanceSettingsPath, classLines, loadPresenceContext, openRanges, readPeriodsOn, studentSection } from "./presenceDay.js";
import { arrivalTimeText, correctionText, familyVerdictText, missingListText, outageSince, reminderText, studentVerdict, terminalBackText, terminalDownText, terminalSilent } from "./presenceVerdict.js";
import { readClassHours } from "./schoolClosed.js";
import { readPauses } from "./schoolLeave.js";
import { getSchoolSections, resolveSectionAuthority } from "./sectionAuthority.js";
import { readEnrollments, studentStates } from "./studentPresence.js";
import { TERMINAL_COVERAGE, contactOf, coverageOf } from "./terminalCoverage.js";
import { blocksDocumentPath, storedBlocks } from "./timetableBlocks.js";

const MINUTE_MS = 60_000, HOUR_MS = 60 * MINUTE_MS;
/** Après une coupure, le message part à la reprise, trois jours au plus. */
const DAYS_BACK = 3;
/** Jamais de message la nuit. */
const DAY_START = "05:00", DAY_END = "22:00";
/** Un seul tour à la fois par école : deux tours en même temps écriraient deux messages. */
const LOCK_MS = 60_000;
/** Présences encore attendues : relues toutes les 10 minutes pendant une heure, puis toutes les heures. */
const RETRY_MS = 9 * MINUTE_MS, SLOW_RETRY_MS = 55 * MINUTE_MS;
/**
 * V2 : un seul message pour les enfants dont le verdict tombe à la MÊME heure. Si les données du terminal manquent encore pour l'un
 * d'eux, l'autre attend 20 minutes au plus. Un enfant « À vérifier » ou « Excusé » ne fait jamais attendre.
 */
const SAME_VERDICT_WAIT_MS = 20 * MINUTE_MS;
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
const clock = (ms, timeZone) => new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
const unique = (values) => [...new Set(values)].sort();

/** Présences faites hors connexion puis reçues : le tour suivant relit ces jours (écrit par offlineAttendance.js). */
export const recheckPath = (schoolId) => `${TERMINAL_COVERAGE}/presence-recheck__${part(schoolId)}`;

const emptyDay = () => ({ lists: [], verdicts: [], reminded: [], skipped: [], unsetTold: false, open: false, triedAt: null });
/**
 * Règle de Pacifique (02/01/2027) : aucune heure d'arrivée pour une classe (ni classe, ni section, ni vacation, ni règle générale) =
 * aucune notification pour elle, même si ses heures de cours sont connues. Seul le rappel « Heure d'arrivée à régler » part.
 */
const silentWithoutArrival = (line) => (line.arrival ? line : { ...line, rollCallMs: null, verdictMs: null });
/** Classes qui ont cours à cet instant. */
const during = (lines, ms) => (lines ?? []).filter((line) => line.startMs <= ms && ms < line.endMs);
/**
 * Ce qui est dû maintenant. days : ce qui est déjà fait, par jour. outage : panne déjà annoncée. Une panne d'école commence avec le
 * premier terminal en panne et finit quand TOUS fonctionnent : une alerte et un retour, quel que soit le nombre de terminaux.
 */
function dueWork({ linesByDate, days, outage, today, nowMs, isDown, allBack, recheck, force }) {
  // 29/12/2026 (Pacifique) : UNE SEULE alerte par panne et par personne, même sur plusieurs jours, jamais avant l'heure de sa section.
  // sections : celles déjà prévenues ; une panne annoncée par une version plus ancienne n'en a pas, tout le monde l'a déjà été.
  const now = during(linesByDate.get(today), nowMs), told = (line) => Boolean(outage) && (!outage.sections || outage.sections.includes(line.section));
  const work = { down: isDown ? now.filter((line) => line.alertMs !== null && line.alertMs <= nowMs && !told(line)) : [], back: Boolean(outage) && allBack(outage), lists: [], verdictDates: [], unset: [] };
  for (const [date, lines] of linesByDate) {
    const done = days[date] ?? emptyDay();
    if (date === today) {
      work.lists = lines.filter((line) => line.rollCallMs !== null && line.verdictMs !== null && line.rollCallMs <= nowMs && nowMs < line.verdictMs && !done.lists.includes(line.rollCallAt));
      // V6 : aucune heure d'arrivée : rappel une fois par jour de cours.
      if (!done.unsetTold) work.unset = now.filter((line) => line.verdictMs === null);
    }
    const passed = lines.filter((line) => line.verdictMs !== null && line.verdictMs <= nowMs);
    if (!passed.length) continue;
    const fresh = passed.some((line) => !done.verdicts.includes(line.verdictAt)), triedMs = done.triedAt ? Date.parse(done.triedAt) : 0, since = nowMs - triedMs;
    const wait = date === today && nowMs - Math.max(...passed.map((line) => line.verdictMs)) < HOUR_MS ? RETRY_MS : SLOW_RETRY_MS;
    // V1 : présence manuelle faite après le verdict. force : demandée à l'instant ; recheck : gardée hors connexion ; sinon relue
    // toutes les heures jusqu'à une heure après la fin des cours, si la demande s'est perdue.
    const corrected = force === date || (recheck[date] && Date.parse(recheck[date]) + MINUTE_MS > triedMs && since >= RETRY_MS)
      || (date === today && since >= SLOW_RETRY_MS && nowMs < Math.max(...passed.map((line) => line.endMs)) + HOUR_MS);
    if (fresh || corrected || (done.open && since >= wait)) work.verdictDates.push(date);
  }
  return work;
}
const nothing = (work) => !work.down.length && !work.back && !work.lists.length && !work.verdictDates.length && !work.unset.length;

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

/** Une école. force : jour d'une présence manuelle qui vient d'être faite ; ce jour est relu tout de suite. */
export async function runPresenceRound({ db, schoolId, school: known, nowMs = Date.now(), force = null }) {
  const none = { sent: 0 };
  const school = known ?? (await db.doc(`schools/${schoolId}`).get()).data();
  if (!school || school.status !== "active" || !school.activeSchoolYearId) return none;
  const timeZone = resolveSchoolTimeZone(school.timeZone), today = schoolToday(nowMs, timeZone), yearId = school.activeSchoolYearId;
  if (nowMs < instantOf(today, DAY_START, timeZone) || nowMs >= instantOf(today, DAY_END, timeZone)) return none;
  const connection = await readAttendanceConnection({ db, schoolId, timeZone });
  if (!absenceCountedOn(connection, today)) return none;

  const ref = db.doc(`${TERMINAL_COVERAGE}/presence-round__${part(schoolId)}`);
  const [hours, settingsSnapshot, pauses, blocksSnapshot, stateSnapshot, recheckSnapshot, terminals] = await Promise.all([
    readClassHours({ db, schoolId, schoolYearId: yearId, nowMs }), db.doc(attendanceSettingsPath(schoolId, yearId)).get(), readPauses(db, schoolId), db.doc(blocksDocumentPath(schoolId, yearId)).get(), ref.get(), db.doc(recheckPath(schoolId)).get(),
    db.collection("biometricTerminals").where("schoolId", "==", schoolId).get().then(rowsOf),
  ]);
  const inService = terminals.filter((terminal) => terminal.status !== "disabled" && !terminal.replacedByTerminalId);
  const states = await Promise.all(inService.map(async (terminal) => { const found = await db.doc(`${TERMINAL_COVERAGE}/${terminal.id}`).get(); const state = coverageOf(found.exists ? found.data() : null, schoolId); return { ...state, id: terminal.id, contactMs: contactOf(terminal, state.stateAt) }; }));
  const rules = { classes: hours.classes, periods: hours.periods, settings: settingsSnapshot.exists ? settingsSnapshot.data() : undefined, pauses, sections: getSchoolSections(school), blocks: storedBlocks(blocksSnapshot, schoolId, yearId), timeZone };

  // Un jour passé garde ses heures : une nouvelle heure ne crée jamais un nouveau verdict pour ce jour-là.
  rules.periodsOn = await readPeriodsOn({ db, schoolId, yearId, ...rules });
  const prior = stateSnapshot.exists ? stateSnapshot.data() : null, since = prior?.since ?? today;
  const dates = Array.from({ length: DAYS_BACK + 1 }, (_, index) => addDays(today, index - DAYS_BACK)).filter((date) => date >= since && absenceCountedOn(connection, date));
  const linesByDate = new Map(dates.map((date) => [date, classLines({ ...rules, date }).map(silentWithoutArrival)]));
  // Premier tour de l'école : ce qui est déjà passé aujourd'hui ne part pas, jamais de vieux messages.
  const old = (linesByDate.get(today) ?? []).filter((line) => line.verdictMs !== null && line.verdictMs <= nowMs - 2 * RETRY_MS);
  const skipped = unique(old.map((line) => line.verdictAt)), first = { schoolId, since: today, days: { [today]: { ...emptyDay(), verdicts: skipped, skipped, triedAt: new Date(nowMs).toISOString() } } };
  // Panne à annoncer : 40 minutes de cours sans réponse (un état écrit un autre jour ne dit rien d'aujourd'hui), ou silence complet (V4).
  const ranges = openRanges(linesByDate.get(today) ?? classLines({ ...rules, date: today })), silent = states.filter((state) => terminalSilent(state, ranges, nowMs)).map(({ id }) => id);
  const downs = states.filter((state) => silent.includes(state.id) || (state.stateAt && schoolToday(Date.parse(state.stateAt), timeZone) === today)).map((state) => outageSince(state, ranges, nowMs)).filter((ms) => ms !== null);
  const isDown = downs.length > 0;
  // Après un silence, le terminal est revenu quand il a de nouveau donné son état.
  const allBack = (told) => states.every((state) => !state.downSince && !silent.includes(state.id) && (!told.silent?.includes(state.id) || state.stateAt >= told.alertedAt));
  const recheck = recheckSnapshot.exists && recheckSnapshot.data().schoolId === schoolId ? recheckSnapshot.data().dates ?? {} : {};
  const due = ({ days = {}, outage }) => dueWork({ linesByDate, days, outage, today, nowMs, isDown, allBack, recheck, force });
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
        // 2.1 à 2.7 : ceux dont une classe a cours en ce moment, avec le début de la panne.
        const from = Math.min(...downs), day = schoolToday(from, timeZone), body = terminalDownText({ time: clock(from, timeZone), date: day === today ? null : day });
        const notices = staff.filter(({ userId, covers }) => !outage?.userIds.includes(userId) && work.down.some((line) => covers(line.section))).map(({ userId }) => ({ userId, key: nowIso, title: "Terminal à vérifier", body }));
        await write("terminal_down", today, notices, new Date(Math.max(...work.down.map((line) => line.endMs))).toISOString());
        if (notices.length || outage) outage = { date: today, alertedAt: nowIso, silent, ...outage, userIds: [...(outage?.userIds ?? []), ...notices.map(({ userId }) => userId)], sections: unique([...(outage?.sections ?? []), ...work.down.map((line) => line.section)]) };
      }
      if (work.back) {
        // 2.8 et 2.9 : aux personnes prévenues de la panne, seulement si le terminal est revenu pendant les heures de cours.
        const last = states.map((state) => state.back).filter((back) => back && back.seenAt >= outage.alertedAt).sort((left, right) => left.seenAt.localeCompare(right.seenAt)).at(-1);
        const open = during(linesByDate.get(today), nowMs);
        if (last && open.length && during(open, Date.parse(last.seenAt)).length) {
          const time = last.at ? clock(Date.parse(last.at), timeZone) : null;
          await write("terminal_back", today, staff.filter(({ userId }) => outage.userIds.includes(userId)).map(({ userId }) => ({ userId, key: outage.alertedAt, title: "Terminal rétabli", body: terminalBackText(time) })), new Date(Math.max(...open.map((line) => line.endMs))).toISOString());
        }
        outage = null;
      }
      if (work.unset.length) {
        await write("arrival_time_missing", today, directors.flatMap(({ userId, covers }) => {
          const names = unique(work.unset.filter((line) => covers(line.section)).map((line) => className(line.schoolClass)));
          return names.length ? [{ userId, title: "Heure d'arrivée à régler", body: arrivalTimeText(names) }] : [];
        }), new Date(Math.max(...work.unset.map((line) => line.endMs))).toISOString());
        days[today].unsetTold = true;
      }
      if (work.lists.length || work.verdictDates.length) {
        const [context, students] = await Promise.all([loadPresenceContext({ db, schoolId, school, nowMs, yearId }).then((loaded) => ({ ...loaded, blocks: rules.blocks })),
          db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).get().then((found) => rowsOf(found).filter((student) => (student.status ?? "ACTIVE") === "ACTIVE" && !student.deletedAt))]);
        const readDay = async (date) => {
          const [passages, attendance] = await Promise.all([db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get().then(rowsOf),
            db.collection("attendance").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).where("attendanceDate", "==", date).get().then(rowsOf)]);
          return { records: new Map(attendance.map((record) => [record.studentId, record])), states: (await studentStates({ db, context, students, days: [{ date, passages }] }))[0] };
        };
        const perDate = new Map(await Promise.all(unique([...work.verdictDates, ...(work.lists.length ? [today] : [])]).map(async (date) => [date, await readDay(date)])));
        /** Élèves choisis, rangés par classe, pour les sections d'une personne. */
        const byClass = (covers, inGroup, chosen) => {
          const groups = new Map();
          for (const student of students) {
            const { line } = perDate.get(today).states.get(student.id);
            if (!line?.works || !line.arrival || !inGroup(line) || !covers(studentSection(student) ?? line.section)) continue;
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
          // Absence justifiée : l'école sait où est l'élève, il n'est ni à chercher ni à enregistrer aujourd'hui.
          const came = (id) => ["present", "late", "justified"].includes(seen.get(id).state);
          // V3 : pas encore enregistrés (ni empreinte ni carte), à part de ceux qui ne sont pas passés.
          const known = await readEnrollments({ db, schoolId, timeZone, ids: students.map(({ id }) => id).filter((id) => seen.get(id).line?.works && !came(id)) });
          for (const time of unique(work.lists.map((line) => line.rollCallAt))) {
            const until = Math.max(...work.lists.filter((line) => line.rollCallAt === time).map((line) => line.verdictMs));
            await write("roll_call_list", today, directors.flatMap(({ userId, covers }) => {
              const list = (chosen) => byClass(covers, (line) => line.rollCallAt === time, ({ id }) => !came(id) && chosen(id));
              const classes = list((id) => known.has(id) && !records.has(id)), others = list((id) => !known.has(id)), unregistered = others.reduce((total, item) => total + item.missing.length, 0);
              return classes.length || unregistered ? [{ userId, key: time, title: classes.length ? "Élèves sans passage" : "Élèves à enregistrer", ...missingListText(classes, others), ...(unregistered ? { extra: { unregistered } } : {}) }] : [];
            }), new Date(until).toISOString());
            days[today].lists = unique([...days[today].lists, time]);
          }
        }
        for (const date of work.verdictDates) {
          const { records, states: seen } = perDate.get(date), passed = linesByDate.get(date).filter((line) => line.verdictMs !== null && line.verdictMs <= nowMs);
          const verdicts = new Map(students.map((student) => {
            const { line, state, arrivedAt, unregistered } = seen.get(student.id), verdictMs = line?.arrival && line.verdictAt ? instantOf(date, line.verdictAt, timeZone) : null;
            return [student.id, { verdictMs, verdictAt: line?.verdictAt ?? null, unregistered: Boolean(unregistered), time: arrivedAt, verdict: studentVerdict({ record: records.get(student.id), state, works: Boolean(line?.works && verdictMs !== null), passed: verdictMs !== null && verdictMs <= nowMs }) }];
          }));
          // Un élève pas encore enregistré n'attend rien du terminal : seule la présence manuelle compte.
          const unsure = (id) => ["to_verify", "waiting"].includes(verdicts.get(id).verdict) && !verdicts.get(id).unregistered;
          const rows = (await db.collection("notifications").where("schoolId", "==", schoolId).where("event", "==", "attendance_verdict").where("attendanceDate", "==", date).get().then(rowsOf)).sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)));
          const told = new Map(rows.flatMap((row) => Object.entries(row.verdicts ?? {}))), past = date === today ? null : date, skippedTimes = days[date].skipped;
          const families = await familiesOf({ db, schoolId, students });
          await write("attendance_verdict", date, families.flatMap(({ userIds, students: children }) => {
            const of = ({ id }) => verdicts.get(id);
            const known = children.filter((child) => ["present", "absent"].includes(of(child).verdict) && !skippedTimes.includes(of(child).verdictAt));
            const message = (chosen, text, key, extra = {}) => {
              const summary = Object.fromEntries(chosen.map((child) => [child.id, of(child).verdict]));
              const body = text(chosen.map((child) => ({ firstName: firstNameOf(child), sex: child.sexe, verdict: of(child).verdict, time: of(child).time })), past);
              return userIds.map((userId) => ({ userId, studentIds: chosen.map(({ id }) => id), key, title: "Présence", body, extra: { verdicts: summary, ...extra } }));
            };
            // V2 : un message par heure de verdict.
            const fresh = known.filter(({ id }) => !told.has(id));
            const first = unique(fresh.map((child) => of(child).verdictAt)).flatMap((time) => {
              const waits = children.some((child) => of(child).verdictAt === time && of(child).verdict === "waiting" && nowMs < of(child).verdictMs + SAME_VERDICT_WAIT_MS);
              return waits ? [] : message(fresh.filter((child) => of(child).verdictAt === time), familyVerdictText, "");
            });
            // V1 : la présence manuelle change un verdict déjà annoncé, dans un sens ou dans l'autre ; un message par changement.
            const corrected = known.filter(({ id }) => told.has(id) && told.get(id) !== verdicts.get(id).verdict && records.has(id) && records.get(id).source !== "biometric");
            const count = rows.filter((row) => corrected.some(({ id }) => id in (row.verdicts ?? {}))).length;
            return [...first, ...(corrected.length ? message(corrected, correctionText, `correction-${count}`, { correction: true }) : [])];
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
  return runPresenceRound({ db, schoolId: body.schoolId, school: actor.school, nowMs, force: date });
}
