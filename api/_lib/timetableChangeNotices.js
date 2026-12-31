// Messages d'un changement d'horaire (F1, Pacifique, 26/12/2026) : seulement les enseignants touchés, avec leurs cours, et les
// parents des classes touchées, sans nom d'enseignant. Un seul message par personne, même si l'envoi est relancé.
import { createHash } from "node:crypto";
import { dayBefore, longDay, shortDay } from "./timetableChangeDates.js";
import { loadCourseRoster } from "./teacherGrading.js";
import { changesForStudents, momentText, operationalClassLabel, periodsForTimetable, timetableChanges } from "./timetableValidationBundle.js";

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const lots = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size));
const noticeId = (changeId, event, userId) => `timetable_change_${createHash("sha256").update(`${changeId}\0${event}\0${userId}`).digest("hex").slice(0, 32)}`;
const activeAccount = (user, schoolId) => user.schoolId === schoolId && user.status !== "inactive" && user.status !== "archived" && user.active !== false && !user.archivedAt;
const SIGNATURE = "La Direction des études";
const list = (names) => names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names.at(-1)}` : names[0] ?? "";
const lower = (text) => text.charAt(0).toLocaleLowerCase("fr") + text.slice(1);
const place = (moment, missing) => moment ? lower(momentText(moment)) : missing;
const classLabel = (item) => item ? operationalClassLabel(item) : "Classe";

const noticeBody = (blocks, closing) => [...blocks.flatMap((block) => [block.intro, ...block.items.map((item) => `${item.label}\nAvant : ${item.before}\nAprès : ${item.after}`)]), closing, SIGNATURE].join("\n\n");

/** Pacifique, 31/12/2026 : plus de 5 cours changés pour une personne = message court ; le détail reste gardé avec le message et se lit dans Acadéa. */
const DETAILED_UP_TO = 5;
const withLength = (notice, start) => {
  if (notice.blocks.reduce((sum, block) => sum + block.items.length, 0) <= DETAILED_UP_TO) return notice;
  const body = `Un nouvel horaire commence le ${start}. Ouvrez Acadéa pour le voir.`;
  return { ...notice, body, push: { ...notice.push, body } };
};

/** Message d'un enseignant : ses cours seulement. */
export function teacherNotice({ changes, teacherIds, effectiveFrom, subjects, classes }) {
  const items = changes.flatMap((change) => {
    const had = teacherIds.includes(change.teacherBefore), has = teacherIds.includes(change.teacherAfter);
    if (!had && !has) return [];
    return [{ label: `${subjects.get(change.subjectId)?.name ?? "Cours"} · ${classLabel(classes.get(change.classId))}`,
      before: had ? place(change.before, "pas de cours") : "vous n’aviez pas ce cours", after: has ? place(change.after, "ce cours est retiré") : "vous n’avez plus ce cours" }];
  });
  if (!items.length) return null;
  const start = longDay(effectiveFrom), closing = `Vos autres cours ne changent pas. Jusqu’au ${longDay(dayBefore(effectiveFrom))}, suivez votre horaire actuel.`;
  const blocks = [{ intro: items.length === 1 ? `Un de vos cours change à partir du ${start}.` : `${items.length} de vos cours changent à partir du ${start}.`, items }];
  return withLength({ title: `Votre horaire change le ${start}`, blocks, closing, signature: SIGNATURE, body: noticeBody(blocks, closing), push: { title: "Votre horaire change", body: `Le nouvel horaire commence le ${start}. Ouvrez Acadéa pour voir vos cours.` } }, start);
}

/** Message d'un parent : ses enfants réunis, une partie par classe. Jamais le nom d'un enseignant. children : [{ name, className, changes }]. */
export function parentNotice({ children, effectiveFrom, subjects }) {
  const groups = new Map();
  for (const child of children) {
    if (!child.changes.length) continue;
    const key = JSON.stringify([child.className, child.changes]);
    groups.set(key, { ...child, names: [...(groups.get(key)?.names ?? []), child.name] });
  }
  if (!groups.size) return null;
  const start = longDay(effectiveFrom), total = [...groups.values()].reduce((sum, group) => sum + group.names.length, 0);
  const blocks = [...groups.values()].map((group) => ({
    intro: `L’horaire de la ${group.className}, la classe de ${group.names.length > 1 ? "vos enfants" : "votre enfant"} ${list(group.names)}, change à partir du ${start}.`,
    items: group.changes.map((change) => ({ label: subjects.get(change.subjectId)?.name ?? "Cours", before: place(change.before, "pas de cours"), after: place(change.after, "ce cours est retiré") })),
  }));
  const closing = `Les autres cours ne changent pas. Jusqu’au ${longDay(dayBefore(effectiveFrom))}, l’horaire actuel reste le même.`;
  // Sur l'écran verrouillé : ni le nom de l'enfant, ni sa classe.
  return withLength({ title: `Horaire de ${total > 1 ? "vos enfants" : "votre enfant"} : changement le ${start}`, blocks, closing, signature: SIGNATURE, body: noticeBody(blocks, closing), push: { title: "Changement d’horaire", body: `Le nouvel horaire commence le ${start}. Ouvrez Acadéa pour le détail.` } }, start);
}

/** Heures écrites dans cet horaire : les nouvelles s'il est encore prévu, sinon celles de sa publication. */
const hoursOf = (periods, schedule) => schedule.changeState === "scheduled" ? periods.map((period) => ({ ...period, ...schedule.plannedHours?.[period.id] })) : periodsForTimetable(periods, { ...schedule, status: "PUBLISHED", memberIds: [schedule.id] });

/** Écrit les messages manquants par petits lots ; s'arrête si le changement a été annulé entre-temps. */
async function writeNotices({ db, schedule, notices, nowMs, allowed }) {
  const { schoolId, schoolYearId, changeId, effectiveFrom } = schedule;
  let written = 0;
  for (const lot of lots(notices, 100)) {
    const going = await db.runTransaction(async (transaction) => {
      const [state, ...existing] = await Promise.all([transaction.get(db.doc(`timetables/${schedule.id}`)), ...lot.map((item) => transaction.get(db.doc(`notifications/${item.id}`)))]);
      if (!allowed.includes(state.data()?.changeState)) return false;
      lot.forEach((item, index) => {
        if (existing[index].exists) return;
        written += 1;
        const { push, blocks, closing, signature, ...rest } = item.notice;
        transaction.create(db.doc(`notifications/${item.id}`), { id: item.id, schoolId, schoolYearId, recipientUserId: item.userId, type: "timetable_change", event: item.event, changeId, effectiveFrom, audience: item.audience, destination: "/dashboard",
          ...rest, ...(blocks ? { timetableChange: { blocks, closing, signature } } : {}), pushTitle: push.title, pushBody: push.body, createdAt: new Date(nowMs).toISOString(), read: false });
      });
      return true;
    });
    if (!going) return null;
  }
  return written;
}

/** Messages aux enseignants et aux parents touchés. Les lectures en plus ont lieu ici, une fois par publication. */
export async function sendChangeNotices({ db, changeId, nowMs = Date.now() }) {
  const next = await db.collection("timetables").where("changeId", "==", changeId).get().then(rowsOf);
  const none = { teachers: 0, parents: 0 };
  if (!next.length || !["scheduled", "applied"].includes(next[0].changeState)) return none;
  const { schoolId, schoolYearId, effectiveFrom } = next[0], replaces = next.flatMap((item) => item.replaces);
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const entriesOf = (scheduleId) => scoped("timetableEntries").where("scheduleId", "==", scheduleId).get().then((snapshot) => rowsOf(snapshot).filter((item) => item.active !== false));
  const [periods, subjectRows, classRows, teachers, before, after, ...old] = await Promise.all([
    scoped("schedulePeriods").get().then(rowsOf), scoped("subjects").get().then(rowsOf), scoped("classes").get().then(rowsOf), scoped("teachers").get().then(rowsOf),
    Promise.all(replaces.map(entriesOf)), Promise.all(next.map((item) => entriesOf(item.id))), ...replaces.map((item) => db.doc(`timetables/${item}`).get()),
  ]);
  const changes = next.flatMap((item, index) => timetableChanges({ before: before[index], after: after[index], beforePeriods: hoursOf(periods, { ...old[index].data(), id: replaces[index] }), afterPeriods: hoursOf(periods, item) }));
  const subjects = new Map(subjectRows.map((item) => [item.id, item])), classes = new Map(classRows.map((item) => [item.id, item]));

  // Enseignants touchés, avec un compte actif.
  const byAccount = new Map();
  for (const teacher of teachers) if (teacher.userId && changes.some((change) => [change.teacherBefore, change.teacherAfter].includes(teacher.id))) byAccount.set(teacher.userId, [...(byAccount.get(teacher.userId) ?? []), teacher.id]);
  const accounts = (await Promise.all([...byAccount.keys()].map((userId) => db.doc(`users/${userId}`).get()))).filter((item) => item.exists).map((item) => ({ ...item.data(), id: item.id })).filter((user) => user.role === "teacher" && activeAccount(user, schoolId));
  const event = "timetable_changed", notices = [];
  for (const user of accounts) {
    const notice = teacherNotice({ changes, teacherIds: byAccount.get(user.id), effectiveFrom, subjects, classes });
    if (notice) notices.push({ id: noticeId(changeId, event, user.id), userId: user.id, event, audience: "teacher", notice });
  }

  // Parents : élèves des classes touchées (options comprises), puis leurs comptes.
  const groups = new Map();
  for (const change of changesForStudents(changes)) { const key = JSON.stringify([change.classId, change.targetOptionIds ?? []]); groups.set(key, [...(groups.get(key) ?? []), change]); }
  const students = new Map();
  for (const own of groups.values()) {
    const { classId, targetOptionIds } = own[0];
    const roster = await loadCourseRoster(db, { classId, schoolId, schoolYearId, ...(targetOptionIds?.length ? { targetOptionIds, courseScope: targetOptionIds.length > 1 ? "common" : "option" } : {}) }, schoolId, schoolYearId);
    for (const student of roster.students) { const known = students.get(student.id) ?? { student, changes: [], classIds: [] }; known.changes.push(...own); known.classIds.push(classId); students.set(student.id, known); }
  }
  const children = new Map([...students].map(([studentId, { student, changes: own, classIds }]) => {
    // Classe la plus précise de l'élève : sa subdivision ou son option, sinon la classe commune.
    const ownClass = classes.get(student.subClassId) ?? classIds.map((item) => classes.get(item)).sort((left, right) => Number(Boolean(right?.classOptionKey)) - Number(Boolean(left?.classOptionKey)))[0];
    return [studentId, { name: [student.prenom, student.nom].filter(Boolean).join(" "), className: classLabel(ownClass), changes: own }];
  }));
  const parents = new Map();
  for (const chunk of lots([...children.keys()], 30)) for (const parent of rowsOf(await db.collection("parents").where("studentIds", "array-contains-any", chunk).get())) if (parent.schoolId === schoolId && parent.status === "active") parents.set(parent.id, parent);
  for (const chunk of lots([...parents.keys()], 30)) for (const user of rowsOf(await db.collection("users").where("parentId", "in", chunk).get())) {
    if (user.role !== "parent" || !activeAccount(user, schoolId)) continue;
    const notice = parentNotice({ children: [...new Set(parents.get(user.parentId).studentIds)].flatMap((item) => children.get(item) ?? []), effectiveFrom, subjects });
    if (notice) notices.push({ id: noticeId(changeId, event, user.id), userId: user.id, event, audience: "parent", notice });
  }

  if (await writeNotices({ db, schedule: next[0], notices, nowMs, allowed: ["scheduled", "applied"] }) === null) return none;
  const count = { teachers: notices.filter((item) => item.audience === "teacher").length, parents: notices.filter((item) => item.audience === "parent").length };
  await db.runTransaction(async (transaction) => {
    const ownRefs = next.map((item) => db.doc(`timetables/${item.id}`)), baseRefs = replaces.map((item) => db.doc(`timetables/${item}`));
    const [own, bases] = await Promise.all([Promise.all(ownRefs.map((ref) => transaction.get(ref))), Promise.all(baseRefs.map((ref) => transaction.get(ref)))]);
    own.forEach((item, index) => { if (item.exists) transaction.update(ownRefs[index], { noticesPending: false, changeNotices: count }); });
    // `updatedAt` ne change pas : un horaire ouvert à l'écran reste utilisable.
    bases.forEach((item, index) => { if (item.data()?.nextChange?.changeId === changeId) transaction.update(baseRefs[index], { nextChange: { ...item.data().nextChange, noticesPending: false } }); });
  });
  return count;
}

/** Annulation : seulement aux personnes prévenues, sauf celles qui viennent de recevoir le changement qui le remplace. */
export async function sendCancelNotices({ db, change, nowMs = Date.now() }) {
  const versions = await db.collection("timetables").where("changeId", "==", change.changeId).get().then(rowsOf);
  const schedule = versions[0];
  if (!schedule) return 0;
  const told = (await db.collection("notifications").where("changeId", "==", change.changeId).get().then(rowsOf)).filter((item) => item.event === "timetable_changed");
  const bases = await Promise.all([...new Set(versions.flatMap((item) => item.replaces))].map((item) => db.doc(`timetables/${item}`).get()));
  const replacement = bases.map((item) => item.data()?.nextChange?.changeId).find(Boolean);
  const again = new Set(replacement ? (await db.collection("notifications").where("changeId", "==", replacement).get().then(rowsOf)).map((item) => item.recipientUserId) : []);
  const day = shortDay(change.effectiveFrom), event = "timetable_change_cancelled";
  const text = (audience) => ({ title: "Changement d’horaire annulé", body: `Le changement d’horaire prévu le ${day} est annulé. ${audience === "parent" ? "L’horaire actuel reste le même." : "Votre horaire actuel reste le même."}`, push: { title: "Changement d’horaire annulé", body: `Le changement d’horaire prévu le ${day} est annulé.` } });
  const notices = told.filter((item) => !again.has(item.recipientUserId)).map((item) => ({ id: noticeId(change.changeId, event, item.recipientUserId), userId: item.recipientUserId, event, audience: item.audience, notice: text(item.audience) }));
  const written = await writeNotices({ db, schedule, notices, nowMs, allowed: ["cancelled"] });
  // L'annulation est notée sur l'horaire publié du moment (l'ancien, ou celui qui l'a remplacé depuis).
  const waiting = await db.collection("timetables").where("schoolId", "==", schedule.schoolId).where("schoolYearId", "==", schedule.schoolYearId).where("activePublished", "==", true).get().then(rowsOf);
  for (const item of waiting.filter((row) => row.cancelNotices?.some((one) => one.changeId === change.changeId))) await db.runTransaction(async (transaction) => {
    const ref = db.doc(`timetables/${item.id}`), current = await transaction.get(ref);
    transaction.update(ref, { cancelNotices: (current.data()?.cancelNotices ?? []).filter((one) => one.changeId !== change.changeId) });
  });
  return written ?? 0;
}
