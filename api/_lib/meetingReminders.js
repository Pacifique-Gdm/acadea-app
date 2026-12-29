// Rappels d'une réunion (Pacifique, 15 et 26/12/2026) : la veille à 18 h et le matin même à 6 h 30, aux enseignants convoqués, pas plus.
// Lancés par le programme existant de 10 minutes ; un passage manqué est rattrapé. Un enseignant en congé ce jour-là n'est pas rappelé.
import { resolveSchoolTimeZone } from "./biometricSync.js";
import { addDays, leaveOn } from "./leaveRules.js";
import { whenText } from "./meetingRules.js";
import { readLeaves } from "./schoolLeave.js";
import { STAFF_MEETINGS, activeAccount, meetingNotice, quietHours, schoolInstant, schoolNow, withoutKnown } from "./staffMeetings.js";

const KINDS = [
  // Rattrapage jusqu'à 22 h : jamais une alerte dans la nuit.
  { key: "eve", day: (date) => addDays(date, -1), from: "18:00", until: () => "22:00", title: "Réunion demain", body: (when) => `Rappel : vous avez une réunion demain, ${when}. Ouvrez «\u00a0Mes réunions\u00a0» pour le détail.` },
  { key: "morning", day: (date) => date, from: "06:30", until: (meeting) => meeting.startTime, title: "Réunion aujourd'hui", body: (when) => `Rappel : vous avez une réunion aujourd'hui, ${when}. Ouvrez «\u00a0Mes réunions\u00a0» pour le détail.` },
];
/** Le rappel à envoyer maintenant, ou undefined. Réunion ajoutée ou déplacée après l'heure du rappel : l'enseignant vient d'être prévenu, pas de rappel en plus. */
export function reminderDue(meeting, nowMs, timeZone) {
  const now = schoolNow(nowMs, timeZone);
  return KINDS.find((kind) => {
    const day = kind.day(meeting.date);
    return meeting.status === "planned" && now.date === day && now.time >= kind.from && now.time < kind.until(meeting) && Date.parse(meeting.scheduledAt) < schoolInstant(day, kind.from, timeZone) && !(meeting.reminded ?? []).includes(`${kind.key}|${meeting.date}`);
  });
}

async function remind({ db, meeting, school, leaves, nowMs }) {
  const timeZone = resolveSchoolTimeZone(school.timeZone), kind = reminderDue(meeting, nowMs, timeZone);
  if (!kind) return 0;
  const sendBefore = schoolInstant(kind.day(meeting.date), kind.until(meeting), timeZone), nowIso = new Date(nowMs).toISOString(), ref = db.doc(`${STAFF_MEETINGS}/${meeting.id}`);
  const sent = await Promise.all(meeting.teacherUserIds.filter((userId) => !leaveOn(leaves, userId, meeting.date)).map((userId) => db.runTransaction(async (transaction) => {
    const id = `staff_meeting_${kind.key}_${meeting.id}_${meeting.date}_${userId}`, noteRef = db.doc(`notifications/${id}`);
    const [existing, account, latest] = await Promise.all([transaction.get(noteRef), transaction.get(db.doc(`users/${userId}`)), transaction.get(ref)]);
    const user = account.exists ? account.data() : null, current = latest.exists ? latest.data() : null;
    // Relue ici : annulée, déplacée ou sans cet enseignant à l'instant, elle n'est plus rappelée.
    if (existing.exists || !activeAccount(user) || user.schoolId !== meeting.schoolId || current?.version !== meeting.version) return 0;
    transaction.create(noteRef, meetingNotice({ id, userId, meeting, title: kind.title, body: kind.body(whenText(meeting)), sendBefore, nowIso }));
    return 1;
  })));
  // Noté seulement quand tout est passé : après une erreur, le passage suivant recommence, sans doublon.
  await db.runTransaction(async (transaction) => {
    const latest = await transaction.get(ref);
    if (latest.exists && latest.data().version === meeting.version) transaction.update(ref, { reminded: [...(meeting.reminded ?? []).filter((item) => item.endsWith(`|${meeting.date}`)), `${kind.key}|${meeting.date}`] });
  });
  return sent.reduce((total, count) => total + count, 0);
}

/** Messages gardés la nuit : envoyés au premier passage après 5 h. Réunion déjà finie ou compte fermé : rien. */
async function sendWaiting({ db, meetingId, nowMs }) {
  return db.runTransaction(async (transaction) => {
    const ref = db.doc(`${STAFF_MEETINGS}/${meetingId}`), snapshot = await transaction.get(ref), meeting = snapshot.exists ? snapshot.data() : null;
    if (!meeting?.hasWaiting) return 0;
    const schoolSnapshot = await transaction.get(db.doc(`schools/${meeting.schoolId}`)), school = schoolSnapshot.exists ? schoolSnapshot.data() : null;
    if (school?.status === "active" && quietHours(nowMs, resolveSchoolTimeZone(school.timeZone))) return 0;
    const accounts = await Promise.all(meeting.waiting.map((notice) => transaction.get(db.doc(`users/${notice.recipientUserId}`))));
    const ready = school?.status !== "active" || school.activeSchoolYearId !== meeting.schoolYearId ? [] : meeting.waiting.filter((notice, index) => {
      const user = accounts[index].exists ? accounts[index].data() : null;
      return activeAccount(user) && user.schoolId === meeting.schoolId && Date.parse(notice.sendBefore) > nowMs;
    });
    for (const notice of ready) transaction.set(db.doc(`notifications/${notice.id}`), { ...withoutKnown(notice), createdAt: new Date(nowMs).toISOString() });
    transaction.update(ref, { waiting: [], hasWaiting: false });
    return ready.length;
  });
}

/** Toutes les écoles. Deux lectures quand aucune réunion n'est proche ; une réunion en erreur n'empêche pas les autres. */
export async function runMeetingReminders({ db, nowMs = Date.now() }) {
  const held = await db.collection(STAFF_MEETINGS).where("hasWaiting", "==", true).get();
  const released = await Promise.allSettled(held.docs.map((doc) => sendWaiting({ db, meetingId: doc.id, nowMs })));
  const day = new Date(nowMs).toISOString().slice(0, 10);
  // Aujourd'hui et demain, quel que soit le fuseau de l'école.
  const found = await db.collection(STAFF_MEETINGS).where("date", "in", [day, addDays(day, 1), addDays(day, 2)]).get();
  const meetings = found.docs.map((doc) => ({ ...doc.data(), id: doc.id })).filter((item) => item.status === "planned");
  const context = new Map(await Promise.all([...new Set(meetings.map((item) => item.schoolId))].map(async (schoolId) => {
    const snapshot = await db.doc(`schools/${schoolId}`).get(), school = snapshot.exists ? snapshot.data() : null;
    return [schoolId, school?.status === "active" ? school : null];
  })));
  const due = meetings.filter((item) => { const school = context.get(item.schoolId); return school?.activeSchoolYearId === item.schoolYearId && reminderDue(item, nowMs, resolveSchoolTimeZone(school.timeZone)); });
  const leaves = new Map();
  const leavesOf = (schoolId) => { if (!leaves.has(schoolId)) leaves.set(schoolId, readLeaves(db, schoolId)); return leaves.get(schoolId); };
  const reminded = await Promise.allSettled(due.map(async (meeting) => remind({ db, meeting, school: context.get(meeting.schoolId), leaves: await leavesOf(meeting.schoolId), nowMs })));
  const results = [...released, ...reminded];
  return { meetings: due.length, sent: results.reduce((total, item) => total + (item.status === "fulfilled" ? item.value : 0), 0), failed: results.filter((item) => item.status === "rejected").length };
}
