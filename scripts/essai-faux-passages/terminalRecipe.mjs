// Essai de la réception des passages du terminal d'empreintes, SITE D'ESSAI SEULEMENT (acadea-staging), avec de FAUX passages.
//   node scripts/essai-faux-passages/terminalRecipe.mjs            prépare, envoie, relit, puis efface TOUT (même après un échec)
//   node scripts/essai-faux-passages/terminalRecipe.mjs effacer    efface les restes d'un essai interrompu
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
// École fictive À PART, étiquetée (fixtureId). La clé du terminal est créée par l'action du Super admin (compte temporaire)
// et reste en MÉMOIRE : jamais écrite, jamais affichée. Aucun jeton n'est affiché.
// Ne lit ni ne touche « École d'essai Terminal » ni le terminal « Entrée principale » : tout passe par l'étiquette de l'essai.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { guard, services, projectId } from '../socialFinanceStagingFixture.mjs';
import { purgeStagingFixture, fixtureLeftovers } from '../stagingFixturePurge.mjs';
import { readBiometricOverview } from '../../api/_lib/biometricSync.js';

const phase = process.argv[2] ?? 'essai';
if (!['essai', 'deux-appareils', 'effacer'].includes(phase)) throw Error('Usage : node scripts/essai-faux-passages/terminalRecipe.mjs [deux-appareils|effacer]');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const origin = 'https://acadea-staging.vercel.app';
const syncUrl = `${origin}/api/manage-school?route=biometric-sync`;
const state = 'diagnostics/essai-faux-passages';
const manifestPath = `${state}/manifeste.json`;
mkdirSync(state, { recursive: true });

const results = [];
const ok = (name, condition, detail = '') => {
  results.push({ name, result: condition ? 'OK' : 'ÉCHEC', ...(detail ? { detail } : {}) });
  console.log(`${condition ? 'OK' : 'ÉCHEC'} — ${name}${detail ? ` (${detail})` : ''}`);
  return condition;
};
const limiterId = (actorId, schoolId, action) => createHash('sha256').update(`${actorId}\u001f${schoolId}\u001f${action}`).digest('hex');
const s = services();

try {
  if (phase === 'effacer') await effacer();
  else {
    let failure = null;
    try { await essai(); } catch (error) { failure = error; console.error('Arrêt :', String(error?.message ?? error).slice(0, 400)); }
    await effacer();
    if (failure || results.some((r) => r.result !== 'OK')) process.exitCode = 1;
  }
  writeFileSync(`${state}/${phase}-resultats.json`, JSON.stringify(results, null, 2));
  console.log(`\n${results.filter((r) => r.result === 'OK').length} OK, ${results.filter((r) => r.result !== 'OK').length} échec(s).`);
} finally {
  await s.close();
}

function manifest() {
  const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(m.projectId, 'acadea-staging');
  assert.match(m.tag, /^e2e-fauxpassages-[a-f0-9]{32}$/);
  return m;
}

/** Heure murale de Kinshasa d'un instant (« 2026-12-22T07:25:03 »). */
function kinshasaWall(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Kinshasa', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

async function essai() {
  if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
  const version = await (await fetch(origin + '/version.json')).json();
  console.log('Version du site d\'essai :', JSON.stringify(version));
  const home = await (await fetch(origin)).text();
  const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
  const bundle = asset ? await (await fetch(origin + asset)).text() : '';
  if (!ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging') && !bundle.includes('acadea-production.firebaseapp.com') && !/projectId\s*:\s*["']acadea-production["']/.test(bundle))) throw Error('Site non vérifié.');
  const apiKey = bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
  if (!apiKey) throw Error('Clé publique de connexion introuvable.');

  // 1. Plan écrit AVANT toute écriture (sans clé ni mot de passe).
  const hex = randomUUID().replaceAll('-', '');
  const tag = `e2e-fauxpassages-${hex}`;
  const school = `${tag}-ecole`, year = `${tag}-annee`, klass = `${tag}-classe`, student = `${tag}-eleve`, staff = `${tag}-personnel`, terminal = `${tag}-terminal`;
  const serial = `ESSAI-FAUX-${hex.slice(0, 10).toUpperCase()}`;
  const digits = String(parseInt(hex.slice(0, 8), 16) % 9000 + 1000);
  const studentMatricule = `ACD-99-${digits}`;
  const staffMatricule = `PER-99${digits}`;
  const superAdmin = { uid: `${tag}-superadmin`, email: `${tag}-superadmin@example.invalid` };
  const documents = [];
  const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  const nowIso = new Date().toISOString();
  add('schools', school, { name: 'École fictive — essai faux passages', status: 'active', active: true, currency: 'CDF', activeSchoolYearId: year, timeZone: 'Africa/Kinshasa', schoolOptions: [], schoolType: 'Mixte', educationLevels: ['CTEB'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', year, { schoolId: school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  add('classes', klass, { schoolId: school, schoolYearId: year, name: '7ème CTEB', section: 'CTEB', active: true });
  add('students', student, { schoolId: school, schoolYearId: year, classId: klass, nom: 'Fictif', postnom: 'Essai', prenom: 'Élève', matricule: studentMatricule, className: '7ème CTEB', section: 'CTEB', status: 'ACTIVE', sexe: 'F' });
  add('personnelProfiles', staff, { schoolId: school, personnelId: staff, name: 'Personnel fictif', matricule: staffMatricule, status: 'active', active: true });
  add('users', superAdmin.uid, { role: 'super_admin', name: 'Super admin fictif (essai)', email: superAdmin.email, active: true, status: 'active' });
  // Comptes « écran » sans connexion : seulement pour relire ce que verraient l'Administrateur et le Directeur de discipline.
  add('users', `${tag}-admin`, { role: 'school_admin', schoolId: school, name: 'Administrateur fictif', email: `${tag}-admin@example.invalid`, active: true, status: 'active' });
  add('users', `${tag}-discipline`, { role: 'discipline_director', schoolId: school, sectionIds: ['CTEB'], name: 'Directeur de discipline fictif', email: `${tag}-discipline@example.invalid`, active: true, status: 'active' });
  add('biometricTerminals', terminal, { schoolId: school, name: 'Terminal fictif essai', brand: 'Essai', model: 'Faux', serialNumber: serial, location: 'Nulle part', status: 'unconfigured', verificationRule: 'card_or_fingerprint', createdAt: nowIso, updatedAt: nowIso, createdBy: superAdmin.uid });
  const settingsId = `attendance-settings__${school}__${year}`;
  documents.push({ path: `attendanceSettings/${settingsId}`, data: { id: settingsId, fixtureId: tag, schoolId: school, schoolYearId: year, defaultLateAfter: '07:30', schoolDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] } });
  const serialHash = createHash('sha256').update(serial).digest('hex').slice(0, 32);
  const rateLimitPaths = [
    `_rateLimits/${limiterId(`serial:${serialHash}`, 'biometric-sync', 'biometric.sync.serial')}`,
    `_rateLimits/${limiterId(`terminal:${terminal}`, school, 'biometric.sync')}`,
    `_rateLimits/${limiterId(superAdmin.uid, 'platform', 'platform.terminal-key-issue')}`,
  ];
  for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
  for (const path of rateLimitPaths) if ((await s.db.doc(path).get()).exists) throw Error('Collision de compteur : arrêt.');
  const m = { projectId, tag, school, terminal, serial, users: [superAdmin], documents: documents.map((row) => row.path), rateLimitPaths, createdAt: nowIso, retired: false };
  writeFileSync(manifestPath, JSON.stringify(m, null, 2), { mode: 0o600 });

  // 2. Données fictives, compte Super admin temporaire, clé par l'action existante.
  for (const row of documents) await s.db.doc(row.path).create(row.data);
  const password = 'Ephemere-' + randomUUID() + randomUUID();
  await s.auth.createUser({ uid: superAdmin.uid, email: superAdmin.email, password });
  await s.auth.setCustomUserClaims(superAdmin.uid, { role: 'super_admin' });
  ok('École fictive étiquetée créée', true, `${documents.length} documents, 1 compte`);
  const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: superAdmin.email, password, returnSecureToken: true }) });
  if (!ok('Connexion du Super admin temporaire', signIn.status === 200, `statut ${signIn.status}`)) throw Error('Connexion impossible.');
  const { idToken } = await signIn.json();
  const issue = await fetch(`${origin}/api/manage-school`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'terminal-key-issue', terminalId: terminal }) });
  const issued = await issue.json().catch(() => ({}));
  let key = typeof issued.key === 'string' ? issued.key : '';
  delete issued.key;
  if (!ok('Clé temporaire créée par l\'action du Super admin (gardée en mémoire)', issue.status === 200 && key.startsWith('acs_'), `statut ${issue.status}`)) throw Error('Clé non créée.');
  const keyDoc = (await s.db.doc(`biometricTerminalKeys/${terminal}`).get()).data();
  ok('Base : seule l\'empreinte de la clé est gardée', keyDoc?.status === 'active' && /^[a-f0-9]{64}$/.test(keyDoc?.keyHash ?? '') && !JSON.stringify(keyDoc).includes(key));
  if (phase === 'deux-appareils') return deuxAppareils({ key, serial, school, student, staff, studentMatricule, staffMatricule });

  // 3. Envois.
  const send = async (body, useKey = key) => {
    const response = await fetch(syncUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-acadea-terminal-key': useKey }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, json };
  };
  const nowMs = Date.now();
  const passage = (label, number, minutesAgo, drift = 0) => {
    const instant = nowMs - minutesAgo * 60_000;
    const wall = kinshasaWall(instant);
    return { idempotencyKey: `${serial}:${label}`, terminalSerial: serial, employeeNo: number, eventTime: `${wall}+01:00`, eventTimeUtc: new Date(instant).toISOString(), terminalTime: `${wall}+08:00`, verification: 'fingerprint', clockDriftSeconds: drift, schoolTimeZone: 'Africa/Kinshasa', terminalOffset: '+08:00', eventNo: minutesAgo, terminalVerifyMode: 'cardOrFp' };
  };
  const studentNo = studentMatricule.replaceAll('-', '');
  const staffNo = staffMatricule.replaceAll('-', '');
  const pa = passage('a', studentNo, 10);
  const pc = passage('c', staffNo, 9);
  const pd = passage('d', '999999', 8);
  const pe = passage('e', studentNo, 7, 300);
  const pPhoto = { ...passage('photo', staffNo, 6), photo: 'interdit' };
  const resume = (j) => j && typeof j === 'object' ? JSON.stringify({ received: j.received, saved: j.saved, duplicates: j.duplicates, toCheck: j.toCheck, unknownPerson: j.unknownPerson, incomplete: j.incomplete, notSchoolDay: j.notSchoolDay, attendanceWritten: j.attendanceWritten, results: j.results?.map((r) => `${r.idempotencyKey.split(':').pop()}=${r.status}${r.outcome ? '/' + r.outcome : ''}`), error: j.error, code: j.code }) : '';
  const report = {};

  const a = await send({ terminalSerial: serial, passages: [pa] });
  report.a = resume(a.json);
  ok('(a) passage de l\'élève reçu', a.status === 200 && a.json.saved === 1 && ['present', 'late'].includes(a.json.results?.[0]?.outcome) && a.json.attendanceWritten === 1, `heure Kinshasa ${pa.terminalTime.slice(11, 19)}, étiquette +08:00 ; ${report.a}`);
  const b = await send({ terminalSerial: serial, passages: [{ ...pa, idempotencyKey: `${serial}:b` }] });
  report.b = resume(b.json);
  ok('(b) même passage renvoyé = doublon', b.status === 200 && b.json.saved === 0 && b.json.duplicates === 1 && b.json.results?.[0]?.status === 'duplicate', report.b);
  const c = await send({ terminalSerial: serial, passages: [pc] });
  report.c = resume(c.json);
  ok('(c) passage du personnel reçu', c.status === 200 && c.json.saved === 1 && ['present', 'late'].includes(c.json.results?.[0]?.outcome), report.c);
  const d = await send({ terminalSerial: serial, passages: [pd] });
  report.d = resume(d.json);
  ok('(d) numéro inconnu gardé à part, sans erreur', d.status === 200 && d.json.saved === 1 && d.json.unknownPerson === 1 && d.json.results?.[0]?.outcome === 'unknown_person', report.d);
  const e = await send({ terminalSerial: serial, passages: [pe] });
  report.e = resume(e.json);
  ok('(e) écart d\'horloge 300 s = à vérifier, non compté', e.status === 200 && e.json.saved === 1 && e.json.toCheck === 1 && e.json.attendanceWritten === 0 && e.json.results?.[0]?.outcome === 'to_check', report.e);
  const wrong = await send({ terminalSerial: serial, passages: [passage('cle', studentNo, 5)] }, `acs_${randomUUID().replaceAll('-', '')}`);
  report.cleFausse = `statut ${wrong.status} ${resume(wrong.json)}`;
  ok('(f) clé fausse refusée', wrong.status === 401 && wrong.json.code === 'unauthenticated', report.cleFausse);
  const photo = await send({ terminalSerial: serial, passages: [pPhoto] });
  report.photo = `statut ${photo.status} ${resume(photo.json)}`;
  ok('(f) champ « photo » : envoi refusé en entier', photo.status === 400 && photo.json.code === 'forbidden-field', report.photo);
  key = '';

  // 4. Relecture de la base.
  const passages = (await s.db.collection('biometricPassages').where('schoolId', '==', school).get()).docs.map((doc) => doc.data());
  const byKey = (label) => passages.filter((p) => p.idempotencyKey === `${serial}:${label}`);
  ok('Base : 4 passages en tout (a, c, d, e), rien pour b, clé fausse ni photo', passages.length === 4 && byKey('b').length === 0 && byKey('cle').length === 0 && byKey('photo').length === 0, `${passages.length} passages`);
  const [ra] = byKey('a');
  const expectedLocal = pa.terminalTime.slice(11, 16);
  ok('Base (a) : lié au bon élève', ra?.personType === 'student' && ra?.personId === student && ra?.personNumber === studentNo);
  ok('Base (a) : heure lue comme Kinshasa, marque « fuseau différent »', ra?.localTime === expectedLocal && ra?.localDate === pa.terminalTime.slice(0, 10) && ra?.flags?.includes('timezone_mismatch') && ra?.terminalOffsetLabel === '+08:00' && ra?.occurredAt === new Date(Math.floor((nowMs - 600_000) / 1000) * 1000).toISOString(),
    `heure locale ${ra?.localTime}, attendu ${expectedLocal}, instant ${ra?.occurredAt}, marques ${JSON.stringify(ra?.flags)}`);
  const [rc] = byKey('c');
  ok('Base (c) : lié au bon membre du personnel', rc?.personType === 'staff' && rc?.personId === staff && rc?.flags?.includes('timezone_mismatch'), `${rc?.personType} ${rc?.outcome} ${rc?.localTime}`);
  const [rd] = byKey('d');
  ok('Base (d) : « Numéro inconnu », aucune personne', rd?.outcome === 'unknown_person' && rd?.personId === null && rd?.personNumber === '999999');
  const [re] = byKey('e');
  ok('Base (e) : à vérifier, heure corrigée proposée, non comptée', re?.outcome === 'to_check' && re?.flags?.includes('clock_drift') && re?.attendanceWritten === false && typeof re?.correctedLocalTime === 'string', `heure corrigée proposée ${re?.correctedLocalTime}`);
  const attendance = (await s.db.collection('attendance').where('schoolId', '==', school).get()).docs.map((doc) => doc.data());
  ok('Base : une seule présence, celle de l\'élève, venue du passage (a)', attendance.length === 1 && attendance[0].studentId === student && attendance[0].biometricPassageId === ra?.id && attendance[0].source === 'biometric' && attendance[0].attendanceDate === ra?.localDate,
    `${attendance.length} présence(s), statut ${attendance[0]?.status}, heure limite 07:30`);
  const terminalDoc = (await s.db.doc(`biometricTerminals/${terminal}`).get()).data();
  ok('Base : terminal « connecté », marque fuseau, horloge à vérifier (dernier envoi 300 s)', terminalDoc?.status === 'connected' && terminalDoc?.timeZoneMismatch === true && terminalDoc?.clockNeedsCheck === true, `lastClockOffsetSeconds ${terminalDoc?.lastClockOffsetSeconds}`);

  // Ce que verraient les écrans « Empreintes et Cartes » (même lecture que le serveur), pour la date du jour à Kinshasa.
  const date = ra?.localDate ?? pa.terminalTime.slice(0, 10);
  const adminView = await readBiometricOverview({ db: s.db, caller: { uid: `${tag}-admin`, role: 'school_admin', schoolId: school }, body: { schoolId: school, date, withPending: true } });
  const disciplineView = await readBiometricOverview({ db: s.db, caller: { uid: `${tag}-discipline`, role: 'discipline_director', schoolId: school }, body: { schoolId: school, date, withPending: true } });
  const short = (v) => (v.passages ?? []).map((p) => `${p.personType ?? 'inconnu'}:${p.outcome}@${p.localTime}`).join(', ');
  report.ecranAdministrateur = short(adminView);
  report.ecranDiscipline = short(disciplineView);
  ok('Écran Administrateur : personnel + numéro inconnu, pas l\'élève', report.ecranAdministrateur.includes('staff:') && report.ecranAdministrateur.includes('inconnu:unknown_person') && !report.ecranAdministrateur.includes('student:'), report.ecranAdministrateur);
  ok('Écran Directeur de discipline : élève (a) et (e) + numéro inconnu, pas le personnel', disciplineView.passages?.filter((p) => p.personType === 'student').length === 2 && !report.ecranDiscipline.includes('staff:'), report.ecranDiscipline);
  writeFileSync(`${state}/reponses.json`, JSON.stringify({ version, report }, null, 2));
}

/** Heure murale d'un instant dans un fuseau donné, avec son décalage (« 2026-12-22T07:25:03+01:00 »). */
function zoneTime(ms, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'longOffset' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const offset = p.timeZoneName === 'GMT' ? '+00:00' : p.timeZoneName.replace('GMT', '');
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset}`;
}

// Essai « deux appareils » (demande de Pacifique, 22/12/2026) : le même passage envoyé par deux appareils Acadéa Sync
// (PC et téléphone) ne doit compter qu'une fois, même avec d'autres idempotencyKey, un autre eventNo ou un autre fuseau.
async function deuxAppareils({ key, serial, school, student, staff, studentMatricule, staffMatricule }) {
  const send = async (passages) => {
    const response = await fetch(syncUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-acadea-terminal-key': key }, body: JSON.stringify({ terminalSerial: serial, passages }) });
    return { status: response.status, json: await response.json().catch(() => ({})) };
  };
  const nowMs = Math.floor(Date.now() / 1000) * 1000;
  // Ce que fait Acadéa Sync : le terminal garde l'heure affichée (heure de Kinshasa) avec l'étiquette +08:00 ;
  // l'appareil calcule eventTime / eventTimeUtc avec SON réglage de fuseau.
  const passage = (label, number, minutesAgo, { device, eventNo = minutesAgo, timeZone = 'Africa/Kinshasa' } = {}) => {
    const instant = nowMs - minutesAgo * 60_000;
    const wall = kinshasaWall(instant);
    const eventTime = timeZone === 'Africa/Kinshasa' ? `${wall}+01:00` : `${wall}${zoneTime(instant, timeZone).slice(19)}`;
    return { idempotencyKey: `${serial}:${label}-${device}`, terminalSerial: serial, employeeNo: number, eventTime, eventTimeUtc: new Date(Date.parse(eventTime)).toISOString(), terminalTime: `${wall}+08:00`, verification: 'fingerprint', clockDriftSeconds: 0, schoolTimeZone: timeZone, terminalOffset: '+08:00', eventNo, terminalVerifyMode: 'cardOrFp' };
  };
  const studentNo = studentMatricule.replaceAll('-', '');
  const staffNo = staffMatricule.replaceAll('-', '');
  const lot = (device) => [passage('eleve', studentNo, 12, { device }), passage('personnel', staffNo, 11, { device }), passage('inconnu', '999999', 10, { device })];
  const rows = [];
  const countFor = async (labels) => {
    const all = (await s.db.collection('biometricPassages').where('schoolId', '==', school).get()).docs.map((d) => d.data());
    return all.filter((p) => labels.some((l) => p.idempotencyKey.startsWith(`${serial}:${l}-`))).length;
  };
  const statuses = (j) => (j.results ?? []).map((r) => `${r.idempotencyKey.split(':').pop()}=${r.status}`).join(', ');
  const sum = (j) => `saved ${j.saved}, duplicates ${j.duplicates}`;

  // Cas 1 : même lot de 3 passages, PC puis téléphone.
  const c1a = await send(lot('pc'));
  const c1b = await send(lot('tel'));
  ok('Cas 1 envoi 1 (PC) : 3 enregistrés', c1a.status === 200 && c1a.json.saved === 3 && c1a.json.duplicates === 0, `${sum(c1a.json)} ; ${statuses(c1a.json)}`);
  ok('Cas 1 envoi 2 (téléphone) : 3 doublons, 0 enregistré, « duplicate » par passage', c1b.status === 200 && c1b.json.saved === 0 && c1b.json.duplicates === 3
    && c1b.json.results?.length === 3 && c1b.json.results.every((r) => r.status === 'duplicate' && r.idempotencyKey.endsWith('-tel')), `${sum(c1b.json)} ; ${statuses(c1b.json)}`);
  const n1 = await countFor(['eleve', 'personnel', 'inconnu']);
  ok('Cas 1 base : 3 passages, pas 6', n1 === 3, `${n1} passages`);
  rows.push({ cas: '1. Même lot de 3, PC puis téléphone', envoi1: sum(c1a.json), envoi2: `${sum(c1b.json)} (${statuses(c1b.json)})`, passages: n1 });

  // Cas 2 : même passage, eventNo différent (terminal remis à zéro), autre appareil.
  const c2 = await send([passage('eleve', studentNo, 12, { device: 'remise-a-zero', eventNo: 1 })]);
  const n2 = await countFor(['eleve']);
  ok('Cas 2 : même passage avec un autre eventNo = doublon', c2.status === 200 && c2.json.saved === 0 && c2.json.duplicates === 1 && c2.json.results?.[0]?.status === 'duplicate', `${sum(c2.json)} ; ${statuses(c2.json)}`);
  ok('Cas 2 base : toujours 1 passage pour l\'élève', n2 === 1, `${n2} passage(s)`);
  rows.push({ cas: '2. Même passage, eventNo différent (remise à zéro)', envoi1: 'déjà reçu au cas 1', envoi2: `${sum(c2.json)} (${statuses(c2.json)})`, passages: n2 });

  // Cas 4 de Pacifique : deux appareils réglés sur des fuseaux différents, même terminalTime brut.
  const f1 = passage('fuseau', staffNo, 8, { device: 'kinshasa', timeZone: 'Africa/Kinshasa' });
  const f2 = passage('fuseau', staffNo, 8, { device: 'shanghai', timeZone: 'Asia/Shanghai' });
  const c4a = await send([f1]);
  const c4b = await send([f2]);
  const n4 = await countFor(['fuseau']);
  ok('Cas 3 : même terminalTime brut des deux côtés', f1.terminalTime === f2.terminalTime && f1.eventTime !== f2.eventTime, `terminalTime ${f1.terminalTime} ; appareil 1 ${f1.eventTime} / ${f1.eventTimeUtc} ; appareil 2 ${f2.eventTime} / ${f2.eventTimeUtc}`);
  ok('Cas 3 envoi 1 (Kinshasa) : enregistré', c4a.status === 200 && c4a.json.saved === 1, `${sum(c4a.json)} ; ${statuses(c4a.json)}`);
  ok('Cas 3 envoi 2 (Shanghai) : doublon', c4b.status === 200 && c4b.json.saved === 0 && c4b.json.duplicates === 1 && c4b.json.results?.[0]?.status === 'duplicate', `${sum(c4b.json)} ; ${statuses(c4b.json)}`);
  ok('Cas 3 base : 1 seul passage', n4 === 1, `${n4} passage(s)`);
  const [kept] = (await s.db.collection('biometricPassages').where('schoolId', '==', school).get()).docs.map((d) => d.data()).filter((p) => p.idempotencyKey.startsWith(`${serial}:fuseau-`));
  ok('Cas 3 base : heure lue = heure du terminal (Kinshasa), quel que soit l\'appareil', kept?.localTime === f1.terminalTime.slice(11, 16) && kept?.occurredAt === new Date(`${f1.terminalTime.slice(0, 19)}+01:00`).toISOString(), `gardé : ${kept?.idempotencyKey.split(':').pop()}, heure locale ${kept?.localTime}, instant ${kept?.occurredAt}`);
  rows.push({ cas: '3. Fuseaux différents (Kinshasa / Shanghai), même heure brute', envoi1: sum(c4a.json), envoi2: `${sum(c4b.json)} (${statuses(c4b.json)})`, passages: n4 });

  const all = (await s.db.collection('biometricPassages').where('schoolId', '==', school).get()).size;
  const attendance = (await s.db.collection('attendance').where('schoolId', '==', school).get()).docs.map((d) => d.data());
  ok('Base totale : 4 passages, 1 seule présence (l\'élève)', all === 4 && attendance.length === 1 && attendance[0].studentId === student, `${all} passages, ${attendance.length} présence(s)`);
  for (const row of rows) row.presences = row.cas.startsWith('3.') ? '0 (personnel : pas de fiche de présence élève)' : attendance.length;
  console.log('\nTABLEAU');
  console.table(rows);
  writeFileSync(`${state}/deux-appareils.json`, JSON.stringify({ rows, totalPassages: all, presences: attendance.length, staff }, null, 2));
}

async function effacer() {
  if (!existsSync(manifestPath)) { console.log('Aucun manifeste : rien à effacer.'); return; }
  const m = manifest();
  if (m.retired) { console.log('Déjà effacé.'); return; }
  const before = [];
  for (const collection of ['biometricPassages', 'attendance', 'biometricPersonNumbers', 'auditLogs', 'biometricTerminalKeys']) {
    const n = (await s.db.collection(collection).where('schoolId', '==', m.school).select().get()).size;
    if (n) before.push(`${collection} ${n}`);
  }
  let rateLimits = 0;
  for (const path of m.rateLimitPaths) if ((await s.db.doc(path).get()).exists) { await s.db.doc(path).delete(); rateLimits += 1; }
  const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: [m.school] });
  const leftovers = await fixtureLeftovers(s.db, m.tag, [m.school]);
  const remaining = [];
  for (const path of [...m.documents, ...m.rateLimitPaths, `biometricTerminalKeys/${m.terminal}`]) if ((await s.db.doc(path).get()).exists) remaining.push(path);
  const sameSerial = (await s.db.collection('biometricTerminals').where('serialNumber', '==', m.serial).get()).size;
  const accounts = [];
  for (const u of m.users) { try { await s.auth.getUser(u.uid); accounts.push(u.uid); } catch (error) { if (error.code !== 'auth/user-not-found') throw error; } }
  ok('Effacement : aucun document restant', leftovers.length === 0 && remaining.length === 0 && sameSerial === 0, [...leftovers, ...remaining].join(', ') || `${report.documents + rateLimits} documents effacés`);
  ok('Effacement : aucun compte restant', accounts.length === 0, `${report.accounts} compte(s) effacé(s)`);
  writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report, closedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  console.log('Bilan :', JSON.stringify({ documentsPrepares: m.documents.length, ecritsParLeServeur: before.join(', '), compteursEnvoi: rateLimits, documentsEffaces: report.documents + rateLimits, comptesCrees: m.users.length, comptesEffaces: report.accounts }));
}
