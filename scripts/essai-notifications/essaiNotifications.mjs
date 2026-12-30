// Preuve des notifications sur un VRAI téléphone, SITE D'ESSAI SEULEMENT (acadea-staging). École fictive à part, étiquetée.
//   node scripts/essai-notifications/essaiNotifications.mjs preparer     école, comptes enseignant et parent ; mots de passe dans le dossier privé
//   … enseignant   premier cours dans 45 à 55 minutes : les deux rappels partent par le VRAI programme de 10 minutes
//   … parent       passage en retard d'un élève, par le vrai chemin du terminal : l'avis part tout de suite
//   … panne        le terminal fictif « ne répond plus » : école AVEC horaire ; alerte 40 minutes après, récréation finie depuis 30 minutes, par le VRAI programme
//   … panne-sans-horaire   la même panne, école SANS horaire : début des cours (limite de retard) + 3 h 30, puis + 30 minutes
//   … retour       le terminal fictif répond de nouveau : message de retour tout de suite
//   … verdict      un parent, deux enfants (un présent, une absente) : UN seul message, à l'heure du verdict (3 minutes après)
//   (réunions)     aucune commande : le compte « Directeur des études » les crée, change et annule à l'écran ; l'enseignant les reçoit
//   … etat         téléphones inscrits, notifications créées, envois acceptés (lecture seule)
//   … effacer      efface TOUT ce que l'essai a créé
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=(jeton gcloud)
//             ACADEA_ESSAI_DOSSIER=(dossier privé, hors du dépôt). Lancer seulement après le feu vert de la session mère.
// Aucune notification n'est fabriquée ici : le site et les fonctions du site d'essai les créent eux-mêmes.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { attendanceSettingsId, enrollmentId, generateTerminalKey, hashTerminalKey } from '../../api/_lib/biometricSync.js';
import { firstCourse } from '../../api/_lib/firstCourseReminder.js';
import { addDays, schoolToday } from '../../api/_lib/leaveRules.js';
import { classDay, weekDayOf } from '../../api/_lib/presenceRules.js';
import { TERMINAL_COVERAGE } from '../../api/_lib/terminalCoverage.js';
import { guard, projectId, services } from '../socialFinanceStagingFixture.mjs';
import { fixtureLeftovers, purgeStagingFixture } from '../stagingFixturePurge.mjs';

const phase = process.argv[2], PHASES = ['preparer', 'enseignant', 'parent', 'panne', 'panne-sans-horaire', 'retour', 'verdict', 'etat', 'effacer'];
if (!PHASES.includes(phase)) throw Error(`Usage : essaiNotifications.mjs ${PHASES.join(' | ')}`);
guard();
const folder = resolve(process.env.ACADEA_ESSAI_DOSSIER || (() => { throw Error('ACADEA_ESSAI_DOSSIER manquant : dossier privé, hors du dépôt.'); })());
if ((folder + sep).startsWith(process.cwd() + sep)) throw Error('Refusé : le dossier des mots de passe doit être hors du dépôt.');
mkdirSync(folder, { recursive: true });
const manifestPath = `${folder}/manifeste.json`, accountsPath = `${folder}/comptes-essai.txt`;
const origin = 'https://acadea-staging.vercel.app', timeZone = 'Africa/Kinshasa';
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const save = (value) => writeFileSync(manifestPath, JSON.stringify(value, null, 2), { mode: 0o600 });

const now = Date.now(), today = schoolToday(now, timeZone), weekDay = weekDayOf(today);
const clock = (ms) => new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const minute = (ms) => Math.floor(ms / 60_000) * 60_000;
function manifest() {
  if (!existsSync(manifestPath)) throw Error('Rien n\'est préparé : lancez d\'abord « preparer ».');
  const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(m.projectId, 'acadea-staging'); assert.match(m.tag, /^e2e-notif-[a-f0-9]{32}$/);
  return m;
}
const ids = (tag) => ({ school: `${tag}-ecole`, year: `${tag}-annee`, terminal: `${tag}-terminal`, teacherUser: `${tag}-enseignant`, parentUser: `${tag}-parent-compte`, directorUser: `${tag}-directeur`, studiesUser: `${tag}-directeur-etudes`, parent: `${tag}-parent`,
  late: `${tag}-eleve-retard`, absent: `${tag}-eleve-absente`, witness: `${tag}-eleve-temoin`, teacherClass: `${tag}-classe-enseignant`, studentClass: `${tag}-classe-eleves`,
  teacherPeriod: `${tag}-heure-enseignant`, studentPeriod: `${tag}-heure-eleves`, entry: `${tag}-cours`, timetable: `${tag}-horaire`, subject: `${tag}-matiere` });
const dayScope = weekDay === 'saturday' ? 'saturday' : 'weekdays';

const s = services();
try { await { preparer, enseignant, parent, panne, 'panne-sans-horaire': () => panne(false), retour, verdict, etat, effacer }[phase](); } finally { await s.close(); }

async function preparer() {
  if (existsSync(manifestPath) && !manifest().retired) throw Error('Un essai est déjà préparé : lancez « effacer » avant d\'en créer un autre.');
  const tag = `e2e-notif-${randomUUID().replaceAll('-', '')}`, id = ids(tag), short = randomBytes(2).toString('hex');
  const scope = { schoolId: id.school, schoolYearId: id.year }, before = `${addDays(today, -1)}T07:00:00.000Z`;
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789', password = () => `Essai-${Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('')}`;
  const users = [{ uid: id.teacherUser, email: `prof.${short}@example.invalid`, label: 'Enseignant', claims: { role: 'teacher', schoolId: id.school } },
    { uid: id.parentUser, email: `parent.${short}@example.invalid`, label: 'Parent', claims: { role: 'parent', schoolId: id.school, parentId: id.parent } },
    { uid: id.directorUser, email: `discipline.${short}@example.invalid`, label: 'Directeur de discipline', claims: { role: 'discipline_director', schoolId: id.school } },
    { uid: id.studiesUser, email: `etudes.${short}@example.invalid`, label: 'Directeur des études', claims: { role: 'study_director', schoolId: id.school } }];
  const documents = [];
  const add = (collection, docId, data) => documents.push({ path: `${collection}/${docId}`, data: { id: docId, fixtureId: tag, ...data } });
  add('schools', id.school, { name: 'École fictive — essai notifications', status: 'active', active: true, currency: 'CDF', activeSchoolYearId: id.year, timeZone, schoolOptions: [], schoolType: 'Primaire uniquement', educationLevels: ['Primaire'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', id.year, { schoolId: id.school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  const account = { schoolId: id.school, active: true, status: 'active', activeSchoolYearId: id.year };
  add('users', id.teacherUser, { ...account, role: 'teacher', name: 'Enseignant fictif', email: users[0].email, sectionIds: ['Primaire'] });
  add('users', id.parentUser, { ...account, role: 'parent', parentId: id.parent, name: 'Parent fictif', email: users[1].email });
  add('users', id.directorUser, { ...account, role: 'discipline_director', name: 'Directeur fictif', email: users[2].email, sectionIds: ['Primaire'] });
  add('users', id.studiesUser, { ...account, role: 'study_director', studyFunction: 'director_of_studies', name: 'Directeur des études fictif', email: users[3].email, sectionIds: ['Primaire'] });
  add('teachers', `${tag}-fiche-enseignant`, { ...scope, userId: id.teacherUser, name: 'Enseignant fictif', status: 'active', active: true });
  add('parents', id.parent, { schoolId: id.school, fullName: 'Parent fictif', email: users[1].email, studentIds: [id.late, id.absent], status: 'active' });
  // Deux classes à part : les heures de l'essai « enseignant » ne changent jamais celles de l'essai « parent ».
  add('classes', id.teacherClass, { ...scope, name: '2ème Primaire', section: 'Primaire', active: true, vacation: 'afternoon', saturdayVacation: 'afternoon', saturdayEnabled: true });
  add('classes', id.studentClass, { ...scope, name: '1ère Primaire', section: 'Primaire', active: true, vacation: 'morning', saturdayVacation: 'morning', saturdayEnabled: true });
  for (const [studentId, prenom, number, sexe] of [[id.late, 'Jonathan', 1, 'M'], [id.absent, 'Mireille', 2, 'F'], [id.witness, 'Témoin', 3, 'M']]) {
    add('students', studentId, { ...scope, nom: 'FICTIF', postnom: 'ESSAI', prenom, matricule: `ACD-26-000${number}`, className: '1ère Primaire', classId: id.studentClass, section: 'Primaire', status: 'ACTIVE', sexe, ...(studentId === id.witness ? {} : { parentId: id.parent }) });
    // Élève déjà connu du terminal (carte enregistrée la veille).
    documents.push({ path: `biometricPersonNumbers/${enrollmentId(id.school, 'student', studentId)}`, data: { schoolId: id.school, personType: 'student', personId: studentId, firstCardAt: before } });
  }
  add('subjects', id.subject, { ...scope, name: 'Mathématiques', active: true });
  add('timetables', id.timetable, { ...scope, status: 'DRAFT', activePublished: false });
  add('attendanceSettings', attendanceSettingsId(id.school, id.year), { ...scope, schoolDays: DAYS });
  // Terminal fictif, déjà activé la veille par un premier passage.
  add('biometricTerminals', id.terminal, { schoolId: id.school, name: 'Terminal fictif essai', brand: 'Essai', model: 'Faux', serialNumber: `ESSAI-NOTIF-${short.toUpperCase()}`, status: 'connected', verificationRule: 'card_or_fingerprint', createdAt: before, updatedAt: before, lastSyncAt: before, firstSync: { schoolId: id.school, at: before, sure: true } });
  add('biometricPassages', `${tag}-passage-veille`, { ...scope, terminalId: id.terminal, personType: 'student', personId: id.witness, localDate: addDays(today, -1), localTime: '08:00', occurredAt: before, receivedAt: before, outcome: 'present', flags: [] });
  for (const found of await Promise.all(documents.map((row) => s.db.doc(row.path).get()))) if (found.exists) throw Error('Collision de document : arrêt.');
  // Plan écrit AVANT toute écriture : « effacer » marche même après un arrêt au milieu.
  save({ projectId, tag, users: users.map(({ uid }) => uid), documents: documents.map((row) => row.path), createdAt: new Date(now).toISOString(), retired: false });
  const lines = ['SITE D\'ESSAI SEULEMENT — comptes fictifs, à effacer après la preuve.', `Adresse : ${origin}`, ''];
  for (const user of users) {
    const secret = password();
    await s.auth.createUser({ uid: user.uid, email: user.email, password: secret });
    await s.auth.setCustomUserClaims(user.uid, user.claims);
    lines.push(`${user.label} : ${user.email}`, `Mot de passe : ${secret}`, '');
  }
  await Promise.all(documents.map((row) => s.db.doc(row.path).create(row.data)));
  writeFileSync(accountsPath, lines.join('\r\n'), { mode: 0o600 });
  console.log(`École fictive prête. Comptes et mots de passe : ${accountsPath}`);
}

function schoolDay() { if (weekDay === 'sunday') throw Error('Dimanche : aucune école n\'a cours, l\'essai doit se faire du lundi au samedi.'); }
/** Notifications de l'essai déjà créées aujourd'hui, avec leur trace d'envoi : effacées pour pouvoir recommencer. */
async function forget(m, type) {
  const rows = (await s.db.collection('notifications').where('schoolId', '==', ids(m.tag).school).where('type', '==', type).get()).docs;
  await Promise.all(rows.flatMap((row) => [...dispatchIds(row).map((id) => s.db.doc(`pushDispatches/${id}`).delete()), row.ref.delete()]));
}
function dispatchIds(row) { return [`personal__${row.id}`, `attendance__student_late__${row.id}`, `attendance__student_absent__${row.id}`]; }

async function enseignant() {
  schoolDay();
  const m = manifest(), id = ids(m.tag), scope = { schoolId: id.school, schoolYearId: id.year, fixtureId: m.tag };
  // Cours à une minute finissant en 0 ou 5 : le programme passe aux minutes 4 et 9, donc 31 puis 16 minutes avant.
  const startMs = Math.ceil((now + 34 * 60_000) / 300_000) * 300_000, start = clock(startMs), end = clock(startMs + 45 * 60_000);
  if (schoolToday(startMs + 45 * 60_000, timeZone) !== today) throw Error('Trop tard ce soir : le cours tomberait après minuit.');
  const period = { id: id.teacherPeriod, ...scope, startTime: start, endTime: end, type: 'course', active: true, vacation: 'afternoon', dayScope };
  const entry = { id: id.entry, ...scope, scheduleId: id.timetable, teacherId: `${m.tag}-fiche-enseignant`, classId: id.teacherClass, periodId: id.teacherPeriod, subjectId: id.subject, dayOfWeek: weekDay, active: true };
  const schoolClass = { ...(await s.db.doc(`classes/${id.teacherClass}`).get()).data(), id: id.teacherClass };
  // Même calcul que le serveur : si le cours n'est pas vu ici, il ne le serait pas là-bas non plus.
  assert.equal(firstCourse({ entries: [entry], classes: [schoolClass], periods: [period], settings: { schoolDays: DAYS }, pauses: [], sections: ['Primaire'], date: today })?.start, start);
  await forget(m, 'first_course');
  const donePath = `${TERMINAL_COVERAGE}/first-course__${id.school}`;
  await s.db.doc(donePath).delete();
  await s.db.doc(`schedulePeriods/${id.teacherPeriod}`).set(period); await s.db.doc(`timetableEntries/${id.entry}`).set(entry);
  await s.db.doc(`timetables/${id.timetable}`).set({ status: 'PUBLISHED', activePublished: true }, { merge: true });
  save({ ...m, documents: [...new Set([...m.documents, `schedulePeriods/${id.teacherPeriod}`, `timetableEntries/${id.entry}`, donePath])] });
  console.log(`Premier cours fictif à ${start}. Rappels attendus à ${clock(startMs - 31 * 60_000)} puis à ${clock(startMs - 16 * 60_000)}, dans la minute.`);
}

async function parent() {
  schoolDay();
  const m = manifest(), id = ids(m.tag), scope = { schoolId: id.school, schoolYearId: id.year, fixtureId: m.tag };
  // Élève en retard : il passe maintenant, 20 minutes après le début. Les cours finissent deux heures plus tard : le verdict est loin.
  const startMs = minute(now) - 20 * 60_000, endMs = minute(now) + 120 * 60_000, start = clock(startMs), end = clock(endMs);
  if (schoolToday(startMs - 65 * 60_000, timeZone) !== today || schoolToday(endMs, timeZone) !== today) throw Error('Lancez cet essai entre 2 heures du matin et 21 h 55.');
  const period = { id: id.studentPeriod, ...scope, startTime: start, endTime: end, type: 'course', active: true, vacation: 'morning', dayScope };
  const schoolClass = { ...(await s.db.doc(`classes/${id.studentClass}`).get()).data(), id: id.studentClass };
  assert.deepEqual(classDay({ schoolClass, periods: [period], settings: { schoolDays: DAYS }, pauses: [], date: today }).hours, { start, end });
  // Recommencer : présences, passages et avis du jour de CETTE école fictive seulement.
  await forget(m, 'attendance');
  for (const [collection, field] of [['attendance', 'attendanceDate'], ['biometricPassages', 'localDate']]) {
    await Promise.all((await s.db.collection(collection).where('schoolId', '==', id.school).where(field, '==', today).get()).docs.map((row) => row.ref.delete()));
  }
  const coverage = [`${TERMINAL_COVERAGE}/${id.terminal}`, roundPath(id)];
  await Promise.all(coverage.map((path) => s.db.doc(path).delete()));
  await s.db.doc(`schedulePeriods/${id.studentPeriod}`).set(period);
  await s.db.doc(`attendanceSettings/${attendanceSettingsId(id.school, id.year)}`).set({ defaultLateAfter: start }, { merge: true });
  const { send, serial } = await terminal(m, id, scope);
  save({ ...m, documents: [...new Set([...m.documents, `schedulePeriods/${id.studentPeriod}`, `biometricTerminalKeys/${id.terminal}`, ...coverage])] });
  const passage = (employeeNo, ms) => { const time = `${today}T${clock(ms)}:00+01:00`; return { idempotencyKey: randomUUID(), terminalSerial: serial, employeeNo, terminalTime: time, eventTime: time, eventTimeUtc: new Date(ms).toISOString(), verification: 'card', clockDriftSeconds: 0 }; };
  const received = await send([passage('ACD260003', startMs - 10 * 60_000), passage('ACD260001', minute(now))]);
  assert.deepEqual(received.results.map((item) => item.outcome), ['present', 'late']);
  console.log(`Retard envoyé à ${clock(now)} : l'avis doit arriver dans la minute. Vérifier avec « etat ».`);
}

function roundPath(id) { return `${TERMINAL_COVERAGE}/presence-round__${id.school}`; }
function iso(ms) { return new Date(ms).toISOString(); }
/** Heures de cours des élèves fictifs ; l'état du terminal et le tour des présences de CETTE école repartent de zéro. */
function recessId(id) { return `${id.studentPeriod}-recreation`; }
async function studentHours(id, startMs, endMs) {
  if (schoolToday(startMs - 65 * 60_000, timeZone) !== today || schoolToday(endMs, timeZone) !== today) throw Error('Heure trop proche de minuit pour cet essai.');
  await s.db.doc(`schedulePeriods/${id.studentPeriod}`).set({ startTime: clock(startMs), endTime: clock(endMs), active: true }, { merge: true });
  await s.db.doc(`schedulePeriods/${recessId(id)}`).delete();
  await Promise.all([`${TERMINAL_COVERAGE}/${id.terminal}`, roundPath(id)].map((path) => s.db.doc(path).delete()));
}
async function ready(id) {
  schoolDay();
  if (!(await s.db.doc(`schedulePeriods/${id.studentPeriod}`).get()).exists) throw Error('Lancez d\'abord « parent ».');
}

/** Dans les deux cas, l'alerte devient possible exactement 40 minutes après le début de la panne. */
async function panne(planned = true) {
  const m = manifest(), id = ids(m.tag), scope = { schoolId: id.school, schoolYearId: id.year, fixtureId: m.tag };
  await ready(id);
  await studentHours(id, minute(now) - 60 * 60_000, minute(now) + 120 * 60_000);
  const recessPath = `schedulePeriods/${recessId(id)}`;
  save({ ...m, documents: [...new Set([...m.documents, recessPath])] });
  if (planned) await s.db.doc(recessPath).set({ id: recessId(id), ...scope, startTime: clock(minute(now)), endTime: clock(minute(now) + 10 * 60_000), type: 'recess', active: true, vacation: 'morning', dayScope });
  else {
    const startMs = minute(now) - 200 * 60_000;
    if (schoolToday(startMs, timeZone) !== today) throw Error('Trop tôt : lancez cet essai après 3 h 25.');
    await s.db.doc(`schedulePeriods/${id.studentPeriod}`).set({ active: false }, { merge: true });
    await s.db.doc(`attendanceSettings/${attendanceSettingsId(id.school, id.year)}`).set({ defaultLateAfter: clock(startMs) }, { merge: true });
  }
  const { send } = await terminal(m, id, scope);
  assert.equal((await send([], { 'x-acadea-terminal-state': 'unreachable' })).statusRecorded, true);
  console.log(`Panne commencée à ${clock(now)}, école ${planned ? 'AVEC' : 'SANS'} horaire. Aucune alerte avant ${clock(minute(now) + 40 * 60_000)} ; elle part au passage suivant du programme. Ensuite : « retour ».`);
}

async function retour() {
  const m = manifest(), id = ids(m.tag), scope = { schoolId: id.school, schoolYearId: id.year, fixtureId: m.tag };
  await ready(id);
  const since = (await s.db.doc(`${TERMINAL_COVERAGE}/${id.terminal}`).get()).data()?.downSince;
  if (!since) throw Error('Aucune panne en cours : lancez d\'abord « panne ».');
  if (!(await s.db.doc(roundPath(id)).get()).data()?.outage) throw Error('L\'alerte de panne n\'est pas encore partie : attendez-la.');
  const { send } = await terminal(m, id, scope);
  assert.equal((await send([], { 'x-acadea-terminal-state': 'ok', 'x-acadea-unreachable-periods': `${iso(Date.parse(since) - 5 * 60_000)}/${iso(now)}` })).statusRecorded, true);
  console.log(`Retour envoyé : « Le terminal fonctionne de nouveau depuis ${clock(now).replace(':', ' h ')}. » attendu dans la minute.`);
}

async function verdict() {
  const m = manifest(), id = ids(m.tag), scope = { schoolId: id.school, schoolYearId: id.year, fixtureId: m.tag };
  await ready(id);
  if ((await s.db.collection('attendance').where('schoolId', '==', id.school).where('attendanceDate', '==', today).get()).size !== 2) throw Error('Lancez d\'abord « parent » aujourd\'hui : Jonathan doit être passé.');
  // Verdict dans 2 à 3 minutes, donc fin des cours 40 minutes plus tard ; le terminal dit ensuite qu'il a tout envoyé.
  const verdictMs = minute(now) + 3 * 60_000, startMs = minute(now) - 60 * 60_000;
  await studentHours(id, startMs, verdictMs + 40 * 60_000);
  const { send } = await terminal(m, id, scope);
  console.log(`Verdict à ${clock(verdictMs)} : « Jonathan : présent · Mireille : absente », un seul message. Ne pas arrêter ce programme avant.`);
  await new Promise((done) => setTimeout(done, verdictMs + 5_000 - Date.now()));
  assert.equal((await send([], { 'x-acadea-terminal-state': 'ok', 'x-acadea-complete-from': iso(startMs - 65 * 60_000), 'x-acadea-complete-until': iso(verdictMs) })).statusRecorded, true);
  console.log(`Terminal à jour à ${clock(Date.now())} : le message part tout de suite, ou au passage suivant du programme (10 minutes au plus). Vérifier avec « etat ».`);
}

/** Terminal fictif de CETTE école. Clé neuve à chaque lancement : elle reste en mémoire, jamais écrite ni affichée. */
async function terminal(m, id, scope) {
  const key = generateTerminalKey(), serial = (await s.db.doc(`biometricTerminals/${id.terminal}`).get()).data().serialNumber;
  await s.db.doc(`biometricTerminalKeys/${id.terminal}`).set({ ...scope, terminalId: id.terminal, keyHash: hashTerminalKey(key), status: 'active' });
  const send = async (passages, headers = {}) => {
    const response = await fetch(`${origin}/api/manage-school?route=biometric-sync`, { method: 'POST', signal: AbortSignal.timeout(50_000), headers: { 'Content-Type': 'application/json', 'x-acadea-terminal-key': key, ...headers }, body: JSON.stringify({ terminalSerial: serial, passages }) });
    const body = await response.json().catch(() => ({}));
    if (response.status !== 200) throw Error(`Envoi refusé (${response.status}) : ${body.message ?? body.error ?? ''}`);
    return body;
  };
  return { send, serial };
}

async function etat() {
  const m = manifest(), id = ids(m.tag);
  for (const [label, uid] of [['Enseignant', id.teacherUser], ['Parent', id.parentUser], ['Directeur de discipline', id.directorUser]]) console.log(`${label} : ${(await s.db.collection(`users/${uid}/pushTokens`).where('active', '==', true).get()).size} téléphone(s) inscrit(s)`);
  const rows = (await s.db.collection('notifications').where('schoolId', '==', id.school).get()).docs.sort((left, right) => String(left.data().createdAt).localeCompare(String(right.data().createdAt)));
  for (const row of rows) {
    const sent = (await Promise.all(dispatchIds(row).map((path) => s.db.doc(`pushDispatches/${path}`).get()))).find((item) => item.exists)?.data();
    console.log(`${clock(Date.parse(row.data().createdAt))} — ${row.data().body} — envoi : ${sent ? `${sent.status}, ${sent.successCount ?? 0} accepté(s), ${sent.failureCount ?? 0} refusé(s)` : 'aucun'}`);
  }
  if (!rows.length) console.log('Aucune notification créée pour le moment.');
}

async function effacer() {
  const m = manifest(), id = ids(m.tag);
  if (m.retired) { console.log('Déjà effacé.'); return; }
  for (const type of ['first_course', 'attendance', 'staff_meeting']) await forget(m, type);
  for (const uid of m.users) await Promise.all((await s.db.collection(`users/${uid}/pushTokens`).get()).docs.map((row) => row.ref.delete()));
  await Promise.all(m.documents.map((path) => s.db.doc(path)).filter((ref) => !ref.path.startsWith('schools/') && !ref.path.startsWith('users/')).map((ref) => ref.delete()));
  const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users, knownSchoolIds: [id.school] });
  const left = [...await fixtureLeftovers(s.db, m.tag, [id.school])];
  for (const path of m.documents) if ((await s.db.doc(path).get()).exists) left.push(path);
  if (left.length) throw Error(`Il reste : ${left.join(', ')}`);
  save({ ...m, retired: true });
  writeFileSync(accountsPath, 'Comptes d\'essai effacés.\r\n');
  console.log(`Effacé : ${report.accounts} compte(s), aucun document restant.`);
}
