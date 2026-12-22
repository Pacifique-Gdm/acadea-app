// Essai « une clé par appareil », SITE D'ESSAI SEULEMENT (acadea-staging). Aucun passage n'est envoyé :
// des envois VIDES suffisent à vérifier chaque clé (le serveur répond 200 ou 401).
//   node scripts/essai-faux-passages/cleParAppareilRecipe.mjs            prépare, essaie, relit, puis efface TOUT (même après un échec)
//   node scripts/essai-faux-passages/cleParAppareilRecipe.mjs effacer    efface les restes d'un essai interrompu
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
// À lancer seulement APRÈS le feu vert de la session mère (elle met la bonne version sur le site d'essai).
// École fictive À PART, étiquetée (fixtureId), effacée ensuite. Les clés restent en MÉMOIRE seulement.
// Déroulé : clé « PC » (comme avant), clé « Téléphone » ; les deux envoient ; la fiche de la clé du PC n'est
// pas réécrite ; annulation du Téléphone : le Téléphone est refusé, le PC continue.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { guard, services, projectId } from '../socialFinanceStagingFixture.mjs';
import { purgeStagingFixture, fixtureLeftovers } from '../stagingFixturePurge.mjs';

const MIN_VERSION = [1, 90, 0];
const phase = process.argv[2] ?? 'essai';
if (!['essai', 'effacer'].includes(phase)) throw Error('Usage : node scripts/essai-faux-passages/cleParAppareilRecipe.mjs [effacer]');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const origin = 'https://acadea-staging.vercel.app';
const syncUrl = `${origin}/api/manage-school?route=biometric-sync`;
const state = 'diagnostics/essai-cle-par-appareil';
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
  assert.match(m.tag, /^e2e-cle-[a-f0-9]{32}$/);
  return m;
}

async function essai() {
  if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
  const version = await (await fetch(origin + '/version.json')).json();
  console.log('Version du site d\'essai :', JSON.stringify(version));
  const v = String((version.appVersion ?? version.version) ?? '0.0.0').split('.').map(Number);
  const recent = v[0] !== MIN_VERSION[0] ? v[0] > MIN_VERSION[0] : v[1] !== MIN_VERSION[1] ? v[1] > MIN_VERSION[1] : v[2] >= MIN_VERSION[2];
  if (!ok(`Site d'essai en ${MIN_VERSION.join('.')} ou plus`, recent, `version ${(version.appVersion ?? version.version)}`)) throw Error('Version du site d\'essai trop ancienne : demander le feu vert à la session mère.');
  const home = await (await fetch(origin)).text();
  const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
  const bundle = asset ? await (await fetch(origin + asset)).text() : '';
  if (!ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging') && !bundle.includes('acadea-production.firebaseapp.com'))) throw Error('Site non vérifié.');
  const apiKey = bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
  if (!apiKey) throw Error('Clé publique de connexion introuvable.');

  // 1. Plan écrit AVANT toute écriture : une école, un terminal, un Super admin temporaire.
  const hex = randomUUID().replaceAll('-', '');
  const tag = `e2e-cle-${hex}`;
  const school = `${tag}-ecole`, year = `${tag}-annee`, terminal = `${tag}-terminal`;
  const serial = `ESSAI-CLE-${hex.slice(0, 10).toUpperCase()}`;
  const superAdmin = { uid: `${tag}-superadmin`, email: `${tag}-superadmin@example.invalid` };
  const documents = [];
  const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  const nowIso = new Date().toISOString();
  add('schools', school, { name: 'École fictive — essai clés', status: 'active', active: true, currency: 'CDF', activeSchoolYearId: year, timeZone: 'Africa/Kinshasa', schoolOptions: [], schoolType: 'Mixte', educationLevels: ['CTEB'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', year, { schoolId: school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  add('users', superAdmin.uid, { role: 'super_admin', name: 'Super admin fictif (essai)', email: superAdmin.email, active: true, status: 'active' });
  add('biometricTerminals', terminal, { schoolId: school, name: 'Terminal fictif essai', brand: 'Essai', model: 'Faux', serialNumber: serial, location: 'Nulle part', status: 'unconfigured', verificationRule: 'card_or_fingerprint', createdAt: nowIso, updatedAt: nowIso, createdBy: superAdmin.uid });
  const serialHash = createHash('sha256').update(serial).digest('hex').slice(0, 32);
  const rateLimitPaths = [
    `_rateLimits/${limiterId(`serial:${serialHash}`, 'biometric-sync', 'biometric.sync.serial')}`,
    `_rateLimits/${limiterId(`terminal:${terminal}`, school, 'biometric.sync')}`,
    `_rateLimits/${limiterId(superAdmin.uid, 'platform', 'platform.terminal-key-issue')}`,
    `_rateLimits/${limiterId(superAdmin.uid, 'platform', 'platform.terminal-key-revoke')}`,
  ];
  for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
  for (const path of rateLimitPaths) if ((await s.db.doc(path).get()).exists) throw Error('Collision de compteur : arrêt.');
  writeFileSync(manifestPath, JSON.stringify({ projectId, tag, school, terminal, serial, users: [superAdmin], documents: documents.map((row) => row.path), rateLimitPaths, createdAt: nowIso, retired: false }, null, 2), { mode: 0o600 });

  // 2. Données fictives et Super admin temporaire.
  for (const row of documents) await s.db.doc(row.path).create(row.data);
  const password = 'Ephemere-' + randomUUID() + randomUUID();
  await s.auth.createUser({ uid: superAdmin.uid, email: superAdmin.email, password });
  await s.auth.setCustomUserClaims(superAdmin.uid, { role: 'super_admin' });
  const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: superAdmin.email, password, returnSecureToken: true }) });
  if (!ok('Connexion du Super admin temporaire', signIn.status === 200, `statut ${signIn.status}`)) throw Error('Connexion impossible.');
  const { idToken } = await signIn.json();
  const action = async (body) => {
    const response = await fetch(`${origin}/api/manage-school`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ terminalId: terminal, ...body }) });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };
  const sync = async (key) => (await fetch(syncUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-acadea-terminal-key': key }, body: JSON.stringify({ terminalSerial: serial, passages: [] }) })).status;

  // 3. Clé « PC » (comme avant, sans nom) puis clé « Téléphone ».
  const pc = await action({ action: 'terminal-key-issue' });
  let pcKey = typeof pc.body.key === 'string' ? pc.body.key : '';
  if (!ok('Clé du PC créée (comme avant)', pc.status === 200 && pcKey.startsWith('acs_') && !pc.body.deviceId, `statut ${pc.status}`)) throw Error('Clé du PC non créée.');
  const pcKeyBefore = (await s.db.doc(`biometricTerminalKeys/${terminal}`).get()).data();
  const phone = await action({ action: 'terminal-key-issue', deviceName: 'Téléphone' });
  let phoneKey = typeof phone.body.key === 'string' ? phone.body.key : '';
  const deviceId = phone.body.deviceId;
  if (!ok('Clé du Téléphone créée, autre que celle du PC', phone.status === 200 && phoneKey.startsWith('acs_') && phoneKey !== pcKey && /^[a-f0-9]{12}$/.test(deviceId ?? '') && phone.body.deviceName === 'Téléphone', `statut ${phone.status}`)) throw Error('Clé du Téléphone non créée.');

  // 4. Les deux clés envoient.
  ok('Envoi avec la clé du PC accepté', (await sync(pcKey)) === 200);
  ok('Envoi avec la clé du Téléphone accepté', (await sync(phoneKey)) === 200);
  const pcKeyAfter = (await s.db.doc(`biometricTerminalKeys/${terminal}`).get()).data();
  ok('Fiche de la clé du PC jamais réécrite', JSON.stringify(pcKeyAfter) === JSON.stringify(pcKeyBefore));
  let terminalDoc = (await s.db.doc(`biometricTerminals/${terminal}`).get()).data();
  ok('Dernier envoi de chaque appareil visible sur la fiche du terminal', Boolean(terminalDoc.keyDevices?.pc?.lastSyncAt && terminalDoc.keyDevices?.[deviceId]?.lastSyncAt), JSON.stringify(Object.keys(terminalDoc.keyDevices ?? {})));
  const plain = JSON.stringify(terminalDoc);
  ok('Aucune clé ni empreinte de clé sur la fiche du terminal', !plain.includes(pcKey) && !plain.includes(phoneKey) && !plain.includes('keyHash'));

  // 5. Annulation du Téléphone seulement.
  const revoke = await action({ action: 'terminal-key-revoke', deviceId });
  ok('Clé du Téléphone annulée', revoke.status === 200 && revoke.body.keyStatus === 'revoked', `statut ${revoke.status}`);
  ok('Téléphone refusé après l\'annulation', (await sync(phoneKey)) === 401);
  ok('PC toujours accepté', (await sync(pcKey)) === 200);
  terminalDoc = (await s.db.doc(`biometricTerminals/${terminal}`).get()).data();
  ok('Fiche du terminal : Téléphone « annulé », PC actif', terminalDoc.keyDevices?.[deviceId]?.status === 'revoked' && terminalDoc.keyStatus === 'active');
  pcKey = ''; phoneKey = '';
  writeFileSync(`${state}/reponses.json`, JSON.stringify({ version, appareils: Object.fromEntries(Object.entries(terminalDoc.keyDevices ?? {}).map(([id, device]) => [id === 'pc' ? 'pc' : 'telephone', device])) }, null, 2));
}

async function effacer() {
  if (!existsSync(manifestPath)) { console.log('Aucun manifeste : rien à effacer.'); return; }
  const m = manifest();
  if (m.retired) { console.log('Déjà effacé.'); return; }
  let removed = 0;
  for (const path of m.rateLimitPaths) if ((await s.db.doc(path).get()).exists) { await s.db.doc(path).delete(); removed += 1; }
  // Clés du terminal fictif (PC et appareils) : elles n'ont pas d'étiquette, on les retrouve par le terminal.
  for (const doc of (await s.db.collection('biometricTerminalKeys').where('terminalId', '==', m.terminal).get()).docs) {
    assert.ok(doc.id === m.terminal || doc.id.startsWith(`${m.terminal}__`));
    await doc.ref.delete(); removed += 1;
  }
  const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: [m.school] });
  const leftovers = await fixtureLeftovers(s.db, m.tag, [m.school]);
  const remaining = [];
  for (const path of [...m.documents, ...m.rateLimitPaths]) if ((await s.db.doc(path).get()).exists) remaining.push(path);
  if ((await s.db.collection('biometricTerminalKeys').where('terminalId', '==', m.terminal).limit(1).get()).size) remaining.push('biometricTerminalKeys (terminal fictif)');
  for (const collection of ['biometricPassages', 'attendance']) {
    if ((await s.db.collection(collection).where('schoolId', '==', m.school).limit(1).get()).size) remaining.push(`${collection} (école fictive)`);
  }
  const accounts = [];
  for (const u of m.users) { try { await s.auth.getUser(u.uid); accounts.push(u.uid); } catch (error) { if (error.code !== 'auth/user-not-found') throw error; } }
  ok('Effacement : aucun document restant', leftovers.length === 0 && remaining.length === 0, [...leftovers, ...remaining].join(', ') || `${report.documents + removed} documents effacés`);
  ok('Effacement : aucun compte restant', accounts.length === 0, `${report.accounts} compte(s) effacé(s)`);
  writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report, closedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
}
