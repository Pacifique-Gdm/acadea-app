// Essai réel du départ anticipé (PR 430) : école fictive, heures, gestes et réponses OUI / NON. Aucun accès direct au réseau ici : tout passe
// par « env » { db, send, call, now, log }, donné par essaiDepart.mjs (site d'essai) ou par aBlanc.mjs (base en mémoire, sans réseau).
import { randomUUID } from 'node:crypto';
import { attendanceSettingsId, enrollmentId } from '../../api/_lib/biometricSync.js';
import { STAFF_EVENT, STUDENT_EVENT } from '../../api/_lib/departureNotices.js';
import { addDays, schoolToday } from '../../api/_lib/leaveRules.js';
import { weekDayOf } from '../../api/_lib/presenceRules.js';
import { SCHOOL_PAUSES } from '../../api/_lib/schoolLeave.js';
import { STAFF_ATTENDANCE } from '../../api/_lib/staffManualAttendance.js';
import { STAFF_SCHEDULES } from '../../api/_lib/staffSchedule.js';
import { TERMINAL_COVERAGE } from '../../api/_lib/terminalCoverage.js';

export const timeZone = 'Africa/Kinshasa';
export const TAG = /^e2e-depart-[a-f0-9]{32}$/;
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MIN = 60_000;
export const clock = (ms) => new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const minute = (ms) => Math.floor(ms / MIN) * MIN;
/** « 07:20 » d'aujourd'hui, à l'heure de Kinshasa (une heure de plus que l'heure universelle, toute l'année). */
const today = (nowMs) => schoolToday(nowMs, timeZone);
const at = (nowMs, time) => Date.parse(`${today(nowMs)}T${time}:00+01:00`);
const plain = (text) => String(text ?? '').replace(/\u00a0/g, ' ');

/** Élèves : prénom, sexe, classe, parent (1 = celui de Pacifique, 2 = témoin). */
const PUPILS = { mireille: ['Mireille', 'F', 'A', 1], jonathan: ['Jonathan', 'M', 'A', 1], grace: ['Grâce', 'F', 'A', 1], samuel: ['Samuel', 'M', 'A', 2],
  ruth: ['Ruth', 'F', 'D', 2], david: ['David', 'M', 'F', 2], esther: ['Esther', 'F', 'C', 2], joel: ['Joël', 'M', 'C', 2] };
/** A : cours en cours ; C : cours finis ; D et F : aucun horaire, limite de retard seulement ; E : classe des enseignants, sans élève. */
const CLASSES = { A: '1ère Primaire', C: '2ème Primaire', D: '3ème Primaire', F: '4ème Primaire', E: '5ème Primaire' };
/** Comptes : libellé, rôle, adresse. Les trois du personnel qui passent au terminal ont un matricule. */
export const ACCOUNTS = { parent: ['Parent (Mireille, Jonathan, Grâce)', 'parent', 'parent'], discipline: ['Directeur de discipline', 'discipline_director', 'discipline'], admin: ['Administrateur', 'school_admin', 'admin'],
  secretaire: ['Secrétaire', 'secretary', 'secretaire'], temoin: ['Parent témoin (outil seulement)', 'parent', 'temoin'], caissier: ['Caissier (outil seulement)', 'cashier', 'caissier'],
  profEntre: ['Enseignant entre deux cours (outil seulement)', 'teacher', 'prof1'], profDernier: ['Enseignant au dernier cours (outil seulement)', 'teacher', 'prof2'] };
const STAFF_NAMES = { discipline: 'Directeur FICTIF', admin: 'Administrateur FICTIF', secretaire: 'Secrétaire FICTIF', parent: 'Parent FICTIF', temoin: 'Témoin FICTIF', caissier: 'Caissier FICTIF', profEntre: 'Enseignant UN', profDernier: 'Enseignant DEUX' };
const WORKERS = ['profEntre', 'profDernier', 'caissier'];

export function ids(tag) {
  const id = { school: `${tag}-ecole`, year: `${tag}-annee`, terminal: `${tag}-terminal`, timetable: `${tag}-horaire`, subject: `${tag}-matiere`, parents: { 1: `${tag}-parent-un`, 2: `${tag}-parent-deux` } };
  id.user = Object.fromEntries(Object.keys(ACCOUNTS).map((key) => [key, `${tag}-${key}`]));
  id.pupil = Object.fromEntries(Object.keys(PUPILS).map((key) => [key, `${tag}-eleve-${key}`]));
  id.class = Object.fromEntries(Object.keys(CLASSES).map((key) => [key, `${tag}-classe-${key}`]));
  id.period = Object.fromEntries(['A', 'C', 'E1', 'E2', 'E3'].map((key) => [key, `${tag}-heure-${key}`]));
  id.settings = attendanceSettingsId(id.school, id.year);
  return id;
}
const scopeOf = (id) => ({ schoolId: id.school, schoolYearId: id.year });
/** Numéro au terminal : matricule sans tiret. */
const numberOf = (key) => (PUPILS[key] ? `ACD26000${Object.keys(PUPILS).indexOf(key) + 1}` : `PER00000${WORKERS.indexOf(key) + 1}`);

/** Tout ce que « preparer » écrit : [{ path, data }], et les comptes de connexion. */
export function fixture(tag, short, nowMs) {
  const id = ids(tag), scope = scopeOf(id), day = addDays(today(nowMs), -1), before = `${day}T07:00:00.000Z`, documents = [];
  const add = (collection, docId, data) => documents.push({ path: `${collection}/${docId}`, data: { id: docId, fixtureId: tag, ...data } });
  const users = Object.entries(ACCOUNTS).map(([key, [label, role, address]]) => {
    const parentId = key === 'parent' ? id.parents[1] : key === 'temoin' ? id.parents[2] : null;
    return { key, label, uid: id.user[key], email: `${address}.${short}@example.invalid`, claims: { role, schoolId: id.school, ...(parentId ? { parentId } : {}) } };
  });
  add('schools', id.school, { name: 'École fictive — essai départ anticipé', status: 'active', active: true, currency: 'CDF', activeSchoolYearId: id.year, timeZone, schoolOptions: [], schoolType: 'Primaire uniquement', educationLevels: ['Primaire'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', id.year, { schoolId: id.school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  for (const user of users) add('users', user.uid, { ...user.claims, active: true, status: 'active', activeSchoolYearId: id.year, name: STAFF_NAMES[user.key], email: user.email, ...(['discipline_director', 'teacher'].includes(user.claims.role) ? { sectionIds: ['Primaire'] } : {}) });
  for (const key of WORKERS) add('personnelProfiles', id.user[key], { schoolId: id.school, personnelId: id.user[key], name: STAFF_NAMES[key], matricule: `PER-${numberOf(key).slice(3)}`, status: 'active' });
  for (const number of [1, 2]) add('parents', id.parents[number], { schoolId: id.school, fullName: STAFF_NAMES[number === 1 ? 'parent' : 'temoin'], email: users.find((user) => user.claims.parentId === id.parents[number]).email, status: 'active',
    studentIds: Object.keys(PUPILS).filter((key) => PUPILS[key][3] === number).map((key) => id.pupil[key]) });
  for (const [key, name] of Object.entries(CLASSES)) add('classes', id.class[key], { ...scope, name, section: 'Primaire', active: true, vacation: 'morning', saturdayVacation: 'morning', saturdayEnabled: true });
  for (const [key, [prenom, sexe, group, parent]] of Object.entries(PUPILS)) {
    add('students', id.pupil[key], { ...scope, nom: 'FICTIF', postnom: 'ESSAI', prenom, sexe, matricule: `ACD-26-${numberOf(key).slice(5)}`, className: CLASSES[group], classId: id.class[group], section: 'Primaire', status: 'ACTIVE', parentId: id.parents[parent] });
    documents.push({ path: `biometricPersonNumbers/${enrollmentId(id.school, 'student', id.pupil[key])}`, data: { schoolId: id.school, personType: 'student', personId: id.pupil[key], firstCardAt: before } });
  }
  add('subjects', id.subject, { ...scope, name: 'Mathématiques', active: true });
  for (const key of ['profEntre', 'profDernier']) {
    add('teachers', `${tag}-fiche-${key}`, { ...scope, userId: id.user[key], name: STAFF_NAMES[key], status: 'active', active: true });
    add('pedagogicalAssignments', `${tag}-attribution-${key}`, { ...scope, teacherId: `${tag}-fiche-${key}`, classId: id.class.E, subjectId: id.subject, active: true });
  }
  add('timetables', id.timetable, { ...scope, status: 'PUBLISHED', activePublished: true });
  add('attendanceSettings', id.settings, { ...scope, schoolDays: DAYS });
  add('biometricTerminals', id.terminal, { schoolId: id.school, name: 'Terminal fictif essai', brand: 'Essai', model: 'Faux', serialNumber: `ESSAI-DEPART-${short.toUpperCase()}`, status: 'connected', verificationRule: 'card_or_fingerprint', createdAt: before, updatedAt: before, lastSyncAt: before, firstSync: { schoolId: id.school, at: before, sure: true } });
  add('biometricPassages', `${tag}-passage-veille`, { ...scope, terminalId: id.terminal, personType: 'student', personId: id.pupil.mireille, localDate: day, localTime: '08:00', occurredAt: before, receivedAt: before, outcome: 'present', flags: [] });
  // Écrits plus tard, mais notés dès maintenant au manifeste : « effacer » les connaît même après un arrêt au milieu.
  const later = [...Object.values(id.period).map((path) => `schedulePeriods/${path}`), ...['1', '2', '3', '4'].map((number) => `timetableEntries/${tag}-cours-${number}`), `${STAFF_SCHEDULES}/${id.school}`,
    `biometricTerminalKeys/${id.terminal}`, `${TERMINAL_COVERAGE}/${id.terminal}`, `${TERMINAL_COVERAGE}/presence-round__${id.school}`];
  return { users, documents, later };
}

/** L'heure du lancement permet-elle l'essai ? Texte du refus, ou null. */
export function badTime(nowMs) {
  if (weekDayOf(today(nowMs)) === 'sunday') return 'Dimanche : aucune école n\'a cours. L\'essai se fait du lundi au samedi.';
  return clock(nowMs) < '07:46' || clock(nowMs) > '21:29' ? 'L\'essai se lance entre 7 h 46 et 21 h 29, heure de Kinshasa.' : null;
}
/** Après ce délai, les cours fictifs du jour sont trop près de leur fin : tout reprendre à « parent ». */
const DAY_VALID_MS = 95 * MIN;

/** Notifications de l'essai avec leur trace d'envoi. */
export const dispatchIds = (id) => [`personal__${id}`, `attendance__student_late__${id}`, `attendance__student_absent__${id}`];

export function essai(env, tag) {
  const { db, log } = env, id = ids(tag), scope = scopeOf(id);
  const read = async (path) => { const found = await db.doc(path).get(); return found.exists ? found.data() : null; };
  const rows = async (name, ...filters) => { let query = db.collection(name).where('schoolId', '==', id.school); for (const [field, value] of filters) query = query.where(field, '==', value); return (await query.get()).docs; };
  const wipe = async (docs) => { await Promise.all(docs.map((row) => row.ref.delete())); };
  async function forget(keep = () => false) {
    const found = (await rows('notifications')).filter((row) => !keep(row.data()));
    await Promise.all(found.flatMap((row) => dispatchIds(row.id).map((name) => db.doc(`pushDispatches/${name}`).delete())));
    await wipe(found);
  }
  const date = () => today(env.now());
  const passage = (key, ms) => { const time = `${date()}T${clock(ms)}:00+01:00`; return { idempotencyKey: randomUUID(), employeeNo: numberOf(key), terminalTime: time, eventTime: time, eventTimeUtc: new Date(ms).toISOString(), verification: 'card', clockDriftSeconds: 0 }; };
  const outcomes = (answer) => answer.results.map((item) => item.outcome ?? item.status).join(', ');

  const period = (key, classKey, startMs, endMs) => db.doc(`schedulePeriods/${id.period[key]}`).set({ id: id.period[key], fixtureId: tag, ...scope, startTime: clock(startMs), endTime: clock(endMs), type: 'course', active: true, targetPairs: [`${id.class[classKey]}|${weekDayOf(date())}`] });
  /** Personnel : un enseignant entre deux de ses cours, un autre pendant son dernier cours, un caissier qui finit dans deux heures. */
  async function staffHours(T) {
    const course = (number, teacher, key) => db.doc(`timetableEntries/${tag}-cours-${number}`).set({ id: `${tag}-cours-${number}`, fixtureId: tag, ...scope, scheduleId: id.timetable, teacherId: `${tag}-fiche-${teacher}`, classId: id.class.E, periodId: id.period[key], subjectId: id.subject, dayOfWeek: weekDayOf(date()), active: true });
    await Promise.all([period('E1', 'E', T - 180 * MIN, T - 135 * MIN), period('E2', 'E', T + 30 * MIN, T + 75 * MIN), period('E3', 'E', T - 30 * MIN, T + 60 * MIN),
      course('1', 'profEntre', 'E1'), course('2', 'profEntre', 'E2'), course('3', 'profDernier', 'E1'), course('4', 'profDernier', 'E3'),
      db.doc(`${STAFF_SCHEDULES}/${id.school}`).set({ fixtureId: tag, schoolId: id.school, functions: {}, people: { [id.user.caissier]: [{ from: date(), mode: 'own_hours', start: clock(T - 190 * MIN), end: clock(T + 120 * MIN), by: id.user.admin, byName: STAFF_NAMES.admin, at: new Date(env.now()).toISOString() }] } })]);
  }
  /** Journée neuve autour de l'heure du lancement, tout le monde est arrivé. ended : la classe C a déjà fini ses cours (gestes 8 et 11). */
  async function journee(ended) {
    const refused = badTime(env.now()); if (refused) throw Error(refused);
    const T = minute(env.now());
    await forget();
    await Promise.all([rows('attendance', ['attendanceDate', date()]).then(wipe), rows('biometricPassages', ['localDate', date()]).then(wipe), rows(STAFF_ATTENDANCE).then(wipe), rows(SCHOOL_PAUSES).then(wipe),
      ...[id.terminal, `presence-round__${id.school}`].map((name) => db.doc(`${TERMINAL_COVERAGE}/${name}`).delete())]);
    const limitF = ended ? T - 310 * MIN : at(T, '07:30');
    await Promise.all([staffHours(T), period('A', 'A', T - 200 * MIN, T + 150 * MIN), period('C', 'C', T - 200 * MIN, ended ? T - 10 * MIN : T + 150 * MIN),
      db.doc(`attendanceSettings/${id.settings}`).set({ id: id.settings, fixtureId: tag, ...scope, schoolDays: DAYS, classLateAfter: { [CLASSES.D]: '07:30', [CLASSES.F]: clock(limitF) } })]);
    const early = ['mireille', 'jonathan', 'grace', 'samuel', 'esther', ...(ended ? [] : ['joel']), ...WORKERS];
    const answer = await env.send([...early.map((key) => passage(key, T - 205 * MIN)), passage('ruth', at(T, '07:20')), passage('david', limitF - 10 * MIN)]);
    if (!answer.results.every((item) => item.outcome === 'present')) throw Error(`Arrivées fictives mal reçues : ${outcomes(answer)}. Arrêt.`);
    return { T, day: { date: date(), T, ended } };
  }
  const usable = (day) => { if (!day || day.date !== date() || day.ended || env.now() - day.T > DAY_VALID_MS) throw Error('La journée fictive n\'est plus bonne : relancez « parent ».'); };

  const notices = async (event, userKey) => (await rows('notifications', ['event', event], ['recipientUserId', id.user[userKey]])).map((row) => ({ ...row.data(), id: row.id }));
  const about = (list, key) => list.filter((item) => item.departureIds?.includes(id.pupil[key] ?? id.user[key]));
  const waitFor = async (test) => { for (let turn = 0; turn < 6; turn += 1) { if (await test()) return; await env.pause(2_000); } };
  /** Départs déjà envoyés de ces personnes : passages après l'arrivée et messages, retirés pour recommencer. */
  async function again(keys, event) {
    const people = keys.map((key) => id.pupil[key] ?? id.user[key]);
    await forget((notice) => !(notice.event === event && notice.departureIds?.some((person) => people.includes(person))));
    for (const person of people) {
      const own = (await rows('biometricPassages', ['localDate', date()], ['personId', person])).sort((left, right) => left.data().localTime.localeCompare(right.data().localTime));
      await wipe(own.slice(1));
    }
  }
  async function pair() {
    const T = minute(env.now()), list = [passage('mireille', T - 2 * MIN), passage('jonathan', T - MIN)];
    await env.send(list);
    await waitFor(async () => (await notices(STUDENT_EVENT, 'parent')).length && (await notices(STUDENT_EVENT, 'discipline')).length);
    return { list, times: [clock(T - 2 * MIN), clock(T - MIN)] };
  }
  const departures = async (role) => { const answer = await env.call(role, 'early-departures', { schoolId: id.school, schoolYearId: id.year, dates: [date()] }); return { status: answer.status, day: answer.body?.departures?.[date()] ?? {} }; };
  const record = (role, key, extra) => env.call(role, 'record-manual-departure', { schoolId: id.school, date: date(), personIds: [id.pupil[key] ?? id.user[key]], ...extra });
  const cancel = (key) => env.call('discipline', 'cancel-manual-departure', { schoolId: id.school, date: date(), personId: id.pupil[key] });
  const attendance = async (key) => (await rows('attendance', ['studentId', id.pupil[key]], ['attendanceDate', date()]))[0]?.data() ?? null;

  /** Gestes sans téléphone. Chaque ligne : OUI (conforme) ou NON (avec ce qui a été vu). Renvoie le nombre de NON. */
  async function verifier() {
    let no = 0;
    const say = (title, checks) => {
      const wrong = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
      if (wrong.length) no += 1;
      log(`${wrong.length ? 'NON' : 'OUI'} — ${title}${wrong.length ? ` : pas conforme → ${wrong.join(' ; ')}` : ''}`);
    };
    const guarded = async (title, run) => { try { say(title, await run()); } catch (error) { no += 1; log(`NON — ${title} : arrêt → ${error.message}`); } };
    const { T } = await journee(true);
    log(`Journée fictive prête à ${clock(T)}. Vérification sans téléphone :`);

    let sent = null;
    await guarded('Gestes 1 et 10 : deux enfants dans un envoi, un seul message', async () => {
      sent = await pair();
      const [parent, director, { day }, first, second] = [await notices(STUDENT_EVENT, 'parent'), await notices(STUDENT_EVENT, 'discipline'), await departures('discipline'), await attendance('mireille'), await attendance('jonathan')];
      return { 'un message au parent': parent.length === 1, 'les deux prénoms pour le parent': ['Mireille', 'Jonathan'].every((name) => parent[0]?.body.includes(name)), 'un message au Directeur de discipline': director.length === 1,
        'les deux noms pour le Directeur de discipline': ['Mireille', 'Jonathan'].every((name) => director[0]?.body.includes(name)), 'aucun nom sur l\'écran verrouillé du Directeur': Boolean(director[0]?.pushBody) && !/FICTIF|Mireille|Jonathan/.test(director[0].pushBody),
        'toujours présents': first?.status === 'present' && second?.status === 'present', 'les deux heures dans la liste': day[id.pupil.mireille]?.[0].time === sent.times[0] && day[id.pupil.jonathan]?.[0].time === sent.times[1] };
    });
    await guarded('Renvoi des mêmes passages : aucun second message', async () => {
      const answer = await env.send(sent.list); await env.pause(3_000);
      return { 'passages reconnus comme déjà reçus': answer.results.every((item) => item.status === 'duplicate'), 'parent : toujours un': (await notices(STUDENT_EVENT, 'parent')).length === 1, 'Directeur : toujours un': (await notices(STUDENT_EVENT, 'discipline')).length === 1 };
    });
    await guarded('Geste 2 : classe sans horaire (limite 7 h 30, donc fin à 12 h 30)', async () => {
      const leave = Math.min(at(T, '11:00'), T - MIN);
      const answer = await env.send([passage('ruth', leave), passage('david', T - 5 * MIN)]);
      await waitFor(async () => about(await notices(STUDENT_EVENT, 'temoin'), 'ruth').length);
      const { day } = await departures('discipline'), told = await notices(STUDENT_EVENT, 'temoin');
      return { [`départ à ${clock(leave)}`]: day[id.pupil.ruth]?.[0].time === clock(leave), 'un message au parent': about(told, 'ruth').length === 1, 'passage après « limite + 5 heures » sans effet': !day[id.pupil.david] && !about(told, 'david').length && answer.results[1].outcome === 'after_classes' };
    });
    let staffDay = {};
    await guarded('Geste 3 : enseignant entre deux cours → rien ; pendant son dernier cours → départ', async () => {
      await env.send([passage('profEntre', T - MIN), passage('profDernier', T - 2 * MIN), passage('caissier', T - MIN)]);
      await waitFor(async () => (await notices(STAFF_EVENT, 'admin')).length);
      staffDay = (await departures('admin')).day; const told = await notices(STAFF_EVENT, 'admin');
      return { 'entre deux cours : aucun départ': !staffDay[id.user.profEntre] && !about(told, 'profEntre').length, 'dernier cours : départ': staffDay[id.user.profDernier]?.[0].time === clock(T - 2 * MIN), 'message à l\'Administrateur': about(told, 'profDernier').length === 1 };
    });
    await guarded('Geste 4 : caissier avant la fin de son horaire', async () => {
      const secretary = (await departures('secretaire')).day, director = await departures('discipline'), told = await notices(STAFF_EVENT, 'admin');
      return { 'vu par l\'Administrateur': staffDay[id.user.caissier]?.[0].time === clock(T - MIN), 'vu par le Secrétaire': Boolean(secretary[id.user.caissier]), 'un message à l\'Administrateur': about(told, 'caissier').length === 1,
        'invisible pour le Directeur de discipline': director.status === 200 && ![id.user.caissier, id.user.profDernier].some((person) => director.day[person]), 'aucun message du personnel au Directeur de discipline': !(await notices(STAFF_EVENT, 'discipline')).length };
    });
    const WRITTEN = `Motif écrit ${tag.slice(-6)}`, time = clock(T - 3 * MIN);
    let before = null, samuelNotice = null;
    await guarded('Geste 6 : « Autre » refusé sans motif écrit, accepté avec', async () => {
      before = JSON.stringify(await attendance('samuel'));
      const empty = await record('discipline', 'samuel', { time, reason: 'Autre' }), full = await record('discipline', 'samuel', { time, reason: 'Autre', other: WRITTEN });
      await waitFor(async () => about(await notices(STUDENT_EVENT, 'temoin'), 'samuel').length);
      const { day } = await departures('discipline'); [samuelNotice] = about(await notices(STUDENT_EVENT, 'temoin'), 'samuel');
      const mine = await env.call('temoin', 'departure-reasons', { schoolId: id.school, notificationId: samuelNotice?.id });
      return { 'refusé sans motif': empty.status === 400 && /motif/i.test(empty.body?.error ?? ''), 'accepté avec motif': full.status === 200 && full.body?.created === 1, 'motif dans la liste': day[id.pupil.samuel]?.[0].reason === WRITTEN,
        'un message au parent': Boolean(samuelNotice), 'motif lu par son parent': mine.status === 200 && mine.body?.reasons?.[0]?.reason === WRITTEN, 'aucun message au Directeur pour sa propre saisie': !about(await notices(STUDENT_EVENT, 'discipline'), 'samuel').length };
    });
    await guarded('Droits : chacun voit seulement ce qui le concerne', async () => {
      const refused = async (role, action, body) => (await env.call(role, action, body)).status === 403, list = { schoolId: id.school, dates: [date()] };
      const written = (await Promise.all(['notifications', 'auditLogs', 'attendance'].map((name) => rows(name)))).flat();
      return { 'parent, caissier et enseignant sans la liste': (await Promise.all(['parent', 'caissier', 'profDernier'].map((role) => refused(role, 'early-departures', list)))).every(Boolean),
        'une autre école refusée': await refused('discipline', 'early-departures', { ...list, schoolId: `${tag}-autre` }), 'motif refusé à un autre parent': Boolean(samuelNotice) && await refused('parent', 'departure-reasons', { schoolId: id.school, notificationId: samuelNotice.id }),
        'motif refusé au Directeur par cette lecture': await refused('discipline', 'departure-reasons', { schoolId: id.school, notificationId: samuelNotice?.id }), 'Directeur ne note pas le caissier': (await record('discipline', 'caissier', { time, reason: 'Malade' })).status === 404,
        'Administrateur ne note pas un élève': (await record('admin', 'samuel', { time, reason: 'Malade' })).status === 404, 'motif écrit nulle part ailleurs': written.length > 0 && !written.some((row) => JSON.stringify(row.data()).includes(WRITTEN)) };
    });
    await guarded('Geste 7 (par le serveur) : départ annulé, présence gardée', async () => {
      const answer = await cancel('samuel'), { day } = await departures('discipline');
      return { 'annulation acceptée': answer.status === 200, 'départ disparu': !day[id.pupil.samuel], 'présence inchangée': before !== 'null' && before === JSON.stringify(await attendance('samuel')) };
    });
    await guarded('Gestes 8 et 11 : passages après la fin des cours', async () => {
      const kept = JSON.stringify(await attendance('esther')), answer = await env.send([passage('esther', T - 5 * MIN), passage('joel', T - 5 * MIN)]); await env.pause(3_000);
      const { day } = await departures('discipline'), all = (await rows('notifications')).map((row) => row.data()).filter((notice) => notice.recipientUserId === id.user.temoin || [STUDENT_EVENT, 'student_late'].includes(notice.event));
      const named = (key) => all.some((notice) => notice.studentId === id.pupil[key] || notice.studentIds?.includes(id.pupil[key]) || notice.departureIds?.includes(id.pupil[key])), history = await rows('biometricPassages', ['personId', id.pupil.joel], ['localDate', date()]);
      return { 'geste 8 : présence inchangée': kept !== 'null' && kept === JSON.stringify(await attendance('esther')), 'geste 8 : aucun départ': !day[id.pupil.esther], 'geste 8 : aucun message de départ': !about(all, 'esther').length,
        'geste 11 : aucune présence': (await attendance('joel')) === null, 'geste 11 : aucun départ ni message': !day[id.pupil.joel] && !named('joel'), 'geste 11 : passage gardé dans l\'historique': history.length === 1 && answer.results[1].outcome === 'after_classes' };
    });
    await guarded('Geste 9 : pause de l\'école ce jour', async () => {
      const count = async () => (await Promise.all([STUDENT_EVENT, STAFF_EVENT].map((event) => rows('notifications', ['event', event])))).flat().length, told = await count();
      const pause = await env.call('admin', 'save-school-pause', { schoolId: id.school, name: 'Pause fictive', ranges: [{ section: null, from: date(), to: date() }] });
      const [director, admin, typed] = [await departures('discipline'), await departures('admin'), await record('discipline', 'samuel', { time: clock(T - 4 * MIN), reason: 'Malade' })];
      await env.send([passage('grace', T - MIN)]); await env.pause(3_000);
      return { 'pause enregistrée': pause.status === 200, 'aucun départ élève': director.status === 200 && !Object.keys(director.day).length, 'aucun départ du personnel': admin.status === 200 && !Object.keys(admin.day).length, 'saisie refusée': typed.status === 409, 'passage pendant la pause : aucun message': (await count()) === told };
    });
    await wipe(await rows(SCHOOL_PAUSES));
    log(no ? `RÉSULTAT : ${no} point(s) NON. Ne pas appeler Pacifique avant de comprendre.` : 'RÉSULTAT : tout est OUI. Le téléphone de Pacifique peut commencer (étape « parent »).');
    return no;
  }

  /** Téléphone, 1 : compte Parent ouvert. Journée neuve, puis les deux passages dans un seul envoi. */
  async function parent() {
    const { day } = await journee(false), { times } = await pair(), told = await notices(STUDENT_EVENT, 'parent');
    log(`${told.length === 1 ? 'OUI' : 'NON'} — ${told.length} message au parent : « ${plain(told[0]?.body)} » (passages de ${times.join(' et ')}).`);
    return day;
  }
  /** Téléphone, 2 : compte Directeur de discipline ouvert. Les deux mêmes départs, envoyés de nouveau pour son téléphone. */
  async function directeur(day) {
    usable(day);
    await again(['mireille', 'jonathan'], STUDENT_EVENT); await pair();
    const told = about(await notices(STUDENT_EVENT, 'discipline'), 'mireille');
    log(`${told.length === 1 ? 'OUI' : 'NON'} — ${told.length} message au Directeur de discipline : « ${plain(told[0]?.body)} ». Écran verrouillé : « ${plain(told[0]?.pushBody)} ».`);
  }
  /** Téléphone, 3 : compte Parent rouvert. Le départ de Grâce est noté par le serveur au nom du Directeur, à une nouvelle heure. */
  async function motif(day) {
    usable(day);
    const path = (await rows(STAFF_ATTENDANCE, ['personId', id.pupil.grace])).map((row) => row.data()).find((row) => row.departureDate === date());
    log(path ? `Saisie de Pacifique vue : Grâce, ${path.time}, ${path.cancelledAt ? 'annulée ensuite (geste 7 : OUI)' : 'PAS annulée (geste 7 : NON), l\'outil l\'annule'}.` : 'Aucune saisie de Pacifique pour Grâce : gestes 5 et 7 pas encore faits sur l\'écran.');
    if (path && !path.cancelledAt) await cancel('grace');
    const T = minute(env.now()), time = [3, 4].map((back) => clock(T - back * MIN)).find((item) => item !== path?.time);
    const known = new Set((await notices(STUDENT_EVENT, 'parent')).map((notice) => notice.id)), fresh = async () => about(await notices(STUDENT_EVENT, 'parent'), 'grace').filter((notice) => !known.has(notice.id));
    const saved = await record('discipline', 'grace', { time, reason: 'Renvoyé pour frais' });
    if (saved.status !== 200) throw Error(`Départ de Grâce refusé : ${saved.body?.error ?? saved.status}`);
    await waitFor(async () => (await fresh()).length);
    const told = await fresh(), text = plain(`${told[0]?.title} ${told[0]?.body} ${told[0]?.pushBody}`), reasons = await env.call('parent', 'departure-reasons', { schoolId: id.school, notificationId: told[0]?.id });
    const good = told.length === 1 && !/frais|renvoy|motif/i.test(text) && reasons.body?.reasons?.[0]?.reason === 'Renvoyée pour frais' && (await attendance('grace'))?.status === 'present';
    log(`${good ? 'OUI' : 'NON'} — ${told.length} message au parent : « ${plain(told[0]?.body)} », sans motif ; motif lu dans l'application : « ${reasons.body?.reasons?.[0]?.reason ?? 'non lu'} ».`);
  }
  /** Téléphone, 4 : compte Administrateur ouvert. Un enseignant et le caissier partent dans le même envoi. */
  async function administrateur(day) {
    usable(day);
    const T = minute(env.now());
    await again(['profDernier', 'caissier'], STAFF_EVENT); await staffHours(T);
    await env.send([passage('profDernier', T - 2 * MIN), passage('caissier', T - MIN)]);
    await waitFor(async () => (await notices(STAFF_EVENT, 'admin')).length);
    const told = await notices(STAFF_EVENT, 'admin');
    log(`${told.length === 1 ? 'OUI' : 'NON'} — ${told.length} message à l'Administrateur : « ${plain(told[0]?.body)} ». Écran verrouillé : « ${plain(told[0]?.pushBody)} ».`);
  }
  async function etat() {
    for (const key of ['parent', 'discipline', 'admin']) log(`${ACCOUNTS[key][0]} : ${(await db.collection(`users/${id.user[key]}/pushTokens`).where('active', '==', true).get()).docs.length} téléphone(s) inscrit(s)`);
    const found = (await rows('notifications')).sort((left, right) => String(left.data().createdAt).localeCompare(String(right.data().createdAt)));
    for (const row of found) {
      const trace = (await Promise.all(dispatchIds(row.id).map((name) => read(`pushDispatches/${name}`)))).find(Boolean), key = Object.keys(id.user).find((name) => id.user[name] === row.data().recipientUserId);
      log(`${clock(Date.parse(row.data().createdAt))} — ${ACCOUNTS[key]?.[0] ?? 'autre'} — ${plain(row.data().body)} — envoi : ${trace ? `${trace.status}, ${trace.successCount ?? 0} accepté(s), ${trace.failureCount ?? 0} refusé(s)` : 'aucun'}`);
    }
    if (!found.length) log('Aucune notification créée pour le moment.');
  }
  return { verifier, parent, directeur, motif, administrateur, etat, forget, id };
}
