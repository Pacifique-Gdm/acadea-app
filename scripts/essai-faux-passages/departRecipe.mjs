// Essai « départ jamais compté en retard » (1.89.1), SITE D'ESSAI SEULEMENT (acadea-staging), avec de FAUX passages.
//   node scripts/essai-faux-passages/departRecipe.mjs            prépare, envoie, relit, puis efface TOUT (même après un échec)
//   node scripts/essai-faux-passages/departRecipe.mjs effacer    efface les restes d'un essai interrompu
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
// À lancer seulement APRÈS le feu vert de la session mère (elle met la version 1.89.1 sur le site d'essai).
// École fictive À PART, étiquetée (fixtureId), effacée ensuite. Aucun vrai passage n'est lu ni touché.
// Clé du terminal créée par l'action du Super admin (compte temporaire), gardée en MÉMOIRE seulement.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { guard, services, projectId } from '../socialFinanceStagingFixture.mjs';
import { purgeStagingFixture, fixtureLeftovers } from '../stagingFixturePurge.mjs';

const phase = process.argv[2] ?? 'essai';
if (!['essai', 'effacer'].includes(phase)) throw Error('Usage : node scripts/essai-faux-passages/departRecipe.mjs [effacer]');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const origin = 'https://acadea-staging.vercel.app';
const syncUrl = `${origin}/api/manage-school?route=biometric-sync`;
const state = 'diagnostics/essai-depart';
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
  assert.match(m.tag, /^e2e-depart-[a-f0-9]{32}$/);
  return m;
}

function kinshasaWall(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Kinshasa', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

async function essai() {
  if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
  const version = await (await fetch(origin + '/version.json')).json();
  console.log('Version du site d\'essai :', JSON.stringify(version));
  const [major, minor, patch] = String((version.appVersion ?? version.version) ?? '0.0.0').split('.').map(Number);
  if (!ok('Site d\'essai en 1.89.1 ou plus', major > 1 || (major === 1 && (minor > 89 || (minor === 89 && patch >= 1))), `version ${(version.appVersion ?? version.version)}`)) throw Error('Version du site d\'essai trop ancienne : demander le feu vert à la session mère.');
  const home = await (await fetch(origin)).text();
  const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
  const bundle = asset ? await (await fetch(origin + asset)).text() : '';
  if (!ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging') && !bundle.includes('acadea-production.firebaseapp.com'))) throw Error('Site non vérifié.');
  const apiKey = bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
  if (!apiKey) throw Error('Clé publique de connexion introuvable.');

  // 1. Plan écrit AVANT toute écriture. Quatre élèves fictifs (un par cas) et un membre du personnel.
  const hex = randomUUID().replaceAll('-', '');
  const tag = `e2e-depart-${hex}`;
  const school = `${tag}-ecole`, year = `${tag}-annee`, klass = `${tag}-classe`, staff = `${tag}-personnel`, terminal = `${tag}-terminal`;
  const serial = `ESSAI-DEPART-${hex.slice(0, 10).toUpperCase()}`;
  const base = parseInt(hex.slice(0, 6), 16) % 8000 + 1000;
  const cases = ['verifier', 'normal', 'double', 'seul'];
  const students = cases.map((name, index) => ({ name, id: `${tag}-eleve-${name}`, matricule: `ACD-98-${String(base + index).padStart(4, '0')}` }));
  const staffMatricule = `PER-98${base}`;
  const superAdmin = { uid: `${tag}-superadmin`, email: `${tag}-superadmin@example.invalid` };
  const documents = [];
  const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  const nowIso = new Date().toISOString();
  add('schools', school, { name: 'École fictive — essai départ', status: 'active', active: true, currency: 'CDF', activeSchoolYearId: year, timeZone: 'Africa/Kinshasa', schoolOptions: [], schoolType: 'Mixte', educationLevels: ['CTEB'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', year, { schoolId: school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  add('classes', klass, { schoolId: school, schoolYearId: year, name: '7ème CTEB', section: 'CTEB', active: true });
  for (const student of students) add('students', student.id, { schoolId: school, schoolYearId: year, classId: klass, nom: 'Fictif', postnom: student.name, prenom: 'Élève', matricule: student.matricule, className: '7ème CTEB', section: 'CTEB', status: 'ACTIVE', sexe: 'F' });
  add('personnelProfiles', staff, { schoolId: school, personnelId: staff, name: 'Personnel fictif', matricule: staffMatricule, status: 'active', active: true });
  add('users', superAdmin.uid, { role: 'super_admin', name: 'Super admin fictif (essai)', email: superAdmin.email, active: true, status: 'active' });
  add('biometricTerminals', terminal, { schoolId: school, name: 'Terminal fictif essai', brand: 'Essai', model: 'Faux', serialNumber: serial, location: 'Nulle part', status: 'unconfigured', verificationRule: 'card_or_fingerprint', createdAt: nowIso, updatedAt: nowIso, createdBy: superAdmin.uid });
  const settingsId = `attendance-settings__${school}__${year}`;
  // Heure limite 00:01 : toute arrivée de l'essai est « en retard » ; on vérifie que le départ n'écrit aucune présence.
  documents.push({ path: `attendanceSettings/${settingsId}`, data: { id: settingsId, fixtureId: tag, schoolId: school, schoolYearId: year, defaultLateAfter: '00:01', schoolDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] } });
  const serialHash = createHash('sha256').update(serial).digest('hex').slice(0, 32);
  const rateLimitPaths = [
    `_rateLimits/${limiterId(`serial:${serialHash}`, 'biometric-sync', 'biometric.sync.serial')}`,
    `_rateLimits/${limiterId(`terminal:${terminal}`, school, 'biometric.sync')}`,
    `_rateLimits/${limiterId(superAdmin.uid, 'platform', 'platform.terminal-key-issue')}`,
  ];
  for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
  for (const path of rateLimitPaths) if ((await s.db.doc(path).get()).exists) throw Error('Collision de compteur : arrêt.');
  writeFileSync(manifestPath, JSON.stringify({ projectId, tag, school, terminal, serial, users: [superAdmin], documents: documents.map((row) => row.path), rateLimitPaths, createdAt: nowIso, retired: false }, null, 2), { mode: 0o600 });

  // 2. Données fictives, Super admin temporaire, clé par l'action existante.
  for (const row of documents) await s.db.doc(row.path).create(row.data);
  const password = 'Ephemere-' + randomUUID() + randomUUID();
  await s.auth.createUser({ uid: superAdmin.uid, email: superAdmin.email, password });
  await s.auth.setCustomUserClaims(superAdmin.uid, { role: 'super_admin' });
  const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: superAdmin.email, password, returnSecureToken: true }) });
  if (!ok('Connexion du Super admin temporaire', signIn.status === 200, `statut ${signIn.status}`)) throw Error('Connexion impossible.');
  const { idToken } = await signIn.json();
  const issue = await fetch(`${origin}/api/manage-school`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'terminal-key-issue', terminalId: terminal }) });
  const issued = await issue.json().catch(() => ({}));
  let key = typeof issued.key === 'string' ? issued.key : '';
  delete issued.key;
  if (!ok('Clé temporaire créée (gardée en mémoire)', issue.status === 200 && key.startsWith('acs_'), `statut ${issue.status}`)) throw Error('Clé non créée.');

  // 3. Faux passages, dans l'ordre où le terminal les enverrait (heures dans le passé, à Kinshasa).
  const nowMs = Math.floor(Date.now() / 1000) * 1000;
  const passage = (label, number, minutesAgo, drift = 0) => {
    const wall = kinshasaWall(nowMs - minutesAgo * 60_000);
    return { idempotencyKey: `${serial}:${label}`, terminalSerial: serial, employeeNo: number, eventTime: `${wall}+01:00`, eventTimeUtc: new Date(nowMs - minutesAgo * 60_000).toISOString(), terminalTime: `${wall}+01:00`, verification: 'fingerprint', clockDriftSeconds: drift, schoolTimeZone: 'Africa/Kinshasa', terminalOffset: '+01:00', eventNo: minutesAgo, terminalVerifyMode: 'cardOrFp' };
  };
  const no = (name) => students.find((row) => row.name === name).matricule.replaceAll('-', '');
  const staffNo = staffMatricule.replaceAll('-', '');
  const sent = await fetch(syncUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-acadea-terminal-key': key }, body: JSON.stringify({ terminalSerial: serial, passages: [
    passage('verifier-arrivee', no('verifier'), 40, 300), passage('verifier-depart', no('verifier'), 20),
    passage('normal-arrivee', no('normal'), 40), passage('normal-depart', no('normal'), 20),
    passage('double-1', no('double'), 30), passage('double-2', no('double'), 25),
    passage('seul', no('seul'), 30),
    passage('personnel-arrivee', staffNo, 40), passage('personnel-depart', staffNo, 20),
  ] }) });
  const answer = await sent.json().catch(() => ({}));
  key = '';
  ok('Envoi reçu : 9 passages enregistrés', sent.status === 200 && answer.saved === 9, `statut ${sent.status}, saved ${answer.saved}, présences écrites ${answer.attendanceWritten}`);

  // 4. Relecture de la base (école fictive seulement).
  const rows = (await s.db.collection('biometricPassages').where('schoolId', '==', school).get()).docs.map((doc) => doc.data());
  const one = (label) => rows.find((row) => row.idempotencyKey === `${serial}:${label}`);
  const flags = (label) => JSON.stringify(one(label)?.flags ?? null);
  const attendance = (await s.db.collection('attendance').where('schoolId', '==', school).get()).docs.map((doc) => doc.data());
  const presenceOf = (name) => attendance.filter((row) => row.studentId === students.find((item) => item.name === name).id);
  ok('Arrivée « à vérifier » : reste à vérifier', one('verifier-arrivee')?.outcome === 'to_check', one('verifier-arrivee')?.outcome);
  ok('… départ normal marqué « départ », aucune présence « en retard » écrite', one('verifier-depart')?.flags?.includes('departure') && one('verifier-depart')?.attendanceWritten === false && presenceOf('verifier').length === 0, `marques ${flags('verifier-depart')}, présences ${presenceOf('verifier').length}`);
  ok('Arrivée normale + départ : présence de l\'arrivée, départ marqué', one('normal-depart')?.flags?.includes('departure') && presenceOf('normal').length === 1 && presenceOf('normal')[0].biometricPassageId === one('normal-arrivee')?.id, `marques ${flags('normal-depart')}`);
  ok('Deux passages à 5 minutes : le deuxième n\'est pas un départ', !one('double-2')?.flags?.includes('departure') && presenceOf('double').length === 1 && presenceOf('double')[0].biometricPassageId === one('double-1')?.id, `marques ${flags('double-2')}`);
  ok('Un seul passage : arrivée, présence écrite, pas de marque départ', !one('seul')?.flags?.includes('departure') && presenceOf('seul').length === 1, `marques ${flags('seul')}`);
  ok('Personnel : départ marqué aussi', one('personnel-depart')?.flags?.includes('departure'), `marques ${flags('personnel-depart')}`);
  ok('Base : 3 présences en tout (normal, double, seul)', attendance.length === 3, `${attendance.length} présence(s)`);
  writeFileSync(`${state}/reponses.json`, JSON.stringify({ version, passages: rows.map((row) => ({ cle: row.idempotencyKey.split(':').pop(), resultat: row.outcome, heure: row.localTime, marques: row.flags, presenceEcrite: row.attendanceWritten })) }, null, 2));
}

async function effacer() {
  if (!existsSync(manifestPath)) { console.log('Aucun manifeste : rien à effacer.'); return; }
  const m = manifest();
  if (m.retired) { console.log('Déjà effacé.'); return; }
  let rateLimits = 0;
  for (const path of m.rateLimitPaths) if ((await s.db.doc(path).get()).exists) { await s.db.doc(path).delete(); rateLimits += 1; }
  const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: [m.school] });
  const leftovers = await fixtureLeftovers(s.db, m.tag, [m.school]);
  const remaining = [];
  for (const path of [...m.documents, ...m.rateLimitPaths, `biometricTerminalKeys/${m.terminal}`]) if ((await s.db.doc(path).get()).exists) remaining.push(path);
  for (const collection of ['biometricPassages', 'attendance', 'biometricPersonNumbers']) {
    if ((await s.db.collection(collection).where('schoolId', '==', m.school).limit(1).get()).size) remaining.push(`${collection} (école fictive)`);
  }
  const accounts = [];
  for (const u of m.users) { try { await s.auth.getUser(u.uid); accounts.push(u.uid); } catch (error) { if (error.code !== 'auth/user-not-found') throw error; } }
  ok('Effacement : aucun document restant', leftovers.length === 0 && remaining.length === 0, [...leftovers, ...remaining].join(', ') || `${report.documents + rateLimits} documents effacés`);
  ok('Effacement : aucun compte restant', accounts.length === 0, `${report.accounts} compte(s) effacé(s)`);
  writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report, closedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
}
