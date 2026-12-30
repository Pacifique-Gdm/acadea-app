// Essai réel du DÉPART ANTICIPÉ (PR 430), SITE D'ESSAI SEULEMENT (acadea-staging). École fictive à part, étiquetée, terminal fictif.
//   node scripts/essai-depart/essaiDepart.mjs preparer        école, élèves, personnel, comptes ; mots de passe dans le dossier privé
//   … verifier         sans téléphone : gestes 1 à 4 et 6 à 11, droits, renvoi ; une réponse OUI ou NON par geste
//   … parent           téléphone, compte Parent : Mireille et Jonathan partent, un seul message
//   … directeur        téléphone, compte Directeur de discipline : les deux mêmes départs, un seul message
//   … motif            téléphone, compte Parent : départ de Grâce, motif lisible dans l'application seulement
//   … administrateur   téléphone, compte Administrateur : un enseignant et le caissier, un seul message
//   … etat             téléphones inscrits, notifications créées, envois acceptés (lecture seule)
//   … effacer          efface TOUT ce que l'essai a créé, puis vérifie qu'il ne reste rien
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=(jeton gcloud)
//             ACADEA_ESSAI_DOSSIER=(dossier privé, hors du dépôt)   ACADEA_ESSAI_ADRESSE=(facultatif, https://acadea-staging.vercel.app)
// Lancer seulement après le feu vert de la session mère. Les notifications sont créées par le site d'essai, jamais ici.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTerminalKey, hashTerminalKey } from '../../api/_lib/biometricSync.js';
import { guard, projectId, services } from '../socialFinanceStagingFixture.mjs';
import { fixtureLeftovers, purgeStagingFixture } from '../stagingFixturePurge.mjs';
import { ACCOUNTS, TAG, essai, fixture, ids } from './gestes.mjs';

const phase = process.argv[2], PHASES = ['preparer', 'verifier', 'parent', 'directeur', 'motif', 'administrateur', 'etat', 'effacer'];
if (!PHASES.includes(phase)) throw Error(`Usage : essaiDepart.mjs ${PHASES.join(' | ')}`);
guard();
assert.equal(projectId, 'acadea-staging');
const folder = resolve(process.env.ACADEA_ESSAI_DOSSIER || (() => { throw Error('ACADEA_ESSAI_DOSSIER manquant : dossier privé, hors du dépôt.'); })());
const repository = resolve(fileURLToPath(new URL('../..', import.meta.url)));
if ([repository, process.cwd()].some((root) => (folder + sep).toLowerCase().startsWith(resolve(root).toLowerCase() + sep))) throw Error('Refusé : le dossier des mots de passe doit être hors du dépôt.');
mkdirSync(folder, { recursive: true });
const manifestPath = `${folder}/manifeste.json`, accountsPath = `${folder}/comptes-essai.txt`;
const site = new URL(process.env.ACADEA_ESSAI_ADRESSE || 'https://acadea-staging.vercel.app'), origin = site.origin;
if (site.protocol !== 'https:' || !site.hostname.endsWith('.vercel.app')) throw Error('Refusé : l\'adresse doit être celle du site d\'essai (https, vercel.app).');

const save = (value) => writeFileSync(manifestPath, JSON.stringify(value, null, 2), { mode: 0o600 });
function manifest() {
  if (!existsSync(manifestPath)) throw Error('Rien n\'est préparé : lancez d\'abord « preparer ».');
  const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(m.projectId, 'acadea-staging'); assert.match(m.tag, TAG);
  return m;
}
const s = services();

async function preparer() {
  if (existsSync(manifestPath) && !manifest().retired) throw Error('Un essai est déjà préparé : lancez « effacer » avant d\'en créer un autre.');
  const tag = `e2e-depart-${randomUUID().replaceAll('-', '')}`, { users, documents, later } = fixture(tag, randomBytes(2).toString('hex'), Date.now());
  for (const found of await Promise.all([...documents.map((row) => row.path), ...later].map((path) => s.db.doc(path).get()))) if (found.exists) throw Error('Collision de document : arrêt.');
  // Plan écrit AVANT toute écriture : « effacer » marche même après un arrêt au milieu.
  save({ projectId, tag, users: users.map(({ uid }) => uid), documents: [...documents.map((row) => row.path), ...later], createdAt: new Date().toISOString(), retired: false });
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789', password = () => `Essai-${Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('')}`;
  const lines = ['SITE D\'ESSAI SEULEMENT — comptes fictifs, à effacer après la preuve.', `Adresse : ${origin}`, ''];
  for (const user of users) {
    const secret = password();
    await s.auth.createUser({ uid: user.uid, email: user.email, password: secret });
    await s.auth.setCustomUserClaims(user.uid, user.claims);
    lines.push(`${user.label} : ${user.email}`, `Mot de passe : ${secret}`, '');
  }
  await Promise.all(documents.map((row) => s.db.doc(row.path).create(row.data)));
  writeFileSync(accountsPath, lines.join('\r\n'), { mode: 0o600 });
  console.log(`École fictive prête. Comptes et mots de passe : ${accountsPath}. Ensuite : « verifier ».`);
}

/** Lien avec le site d'essai : terminal fictif et actions au nom des comptes fictifs. Rien de secret n'est affiché ni écrit. */
async function lien(m) {
  const id = ids(m.tag), tokens = new Map();
  const text = async (url) => { const answer = await fetch(url, { signal: AbortSignal.timeout(40_000) }); if (!answer.ok) throw Error(`Site d'essai illisible (${answer.status}).`); return answer.text(); };
  let webKey = null;
  for (const [, file] of [...(await text(origin)).matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)]) if ((webKey = (await text(origin + file)).match(/AIza[\w-]{35}/)?.[0] ?? null)) break;
  if (!webKey) throw Error('Réglages du site introuvables à cette adresse : arrêt.');
  const known = new Map([...readFileSync(accountsPath, 'utf8').matchAll(/^(.+) : (\S+@example\.invalid)\r?\nMot de passe : (\S+)/gm)].map(([, label, email, password]) => [label, { email, password }]));
  const token = async (role) => {
    if (!tokens.has(role)) {
      const account = known.get(ACCOUNTS[role][0]); if (!account) throw Error(`Compte absent du fichier privé : ${ACCOUNTS[role][0]}.`);
      const answer = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${webKey}`, { method: 'POST', signal: AbortSignal.timeout(40_000), headers: { 'Content-Type': 'application/json', Referer: `${origin}/`, Origin: origin }, body: JSON.stringify({ ...account, returnSecureToken: true }) });
      const body = await answer.json();
      if (!answer.ok) throw Error(`Connexion refusée (${ACCOUNTS[role][0]}) : ${body.error?.message ?? answer.status}`);
      const claims = JSON.parse(Buffer.from(body.idToken.split('.')[1], 'base64url'));
      if (claims.aud !== 'acadea-staging' || claims.schoolId !== id.school) throw Error('Refusé : ce compte n\'est pas celui de l\'école fictive du site d\'essai.');
      tokens.set(role, body.idToken);
    }
    return tokens.get(role);
  };
  const call = async (role, action, body) => {
    const answer = await fetch(`${origin}/api/provision-school-account`, { method: 'POST', signal: AbortSignal.timeout(50_000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token(role)}` }, body: JSON.stringify({ action, ...body }) });
    return { status: answer.status, body: await answer.json().catch(() => ({})) };
  };
  // Le serveur doit accepter un compte du site d'essai ET connaître le départ anticipé, avant la moindre écriture.
  const first = await call('discipline', 'early-departures', { schoolId: id.school, schoolYearId: id.year, dates: [new Date().toISOString().slice(0, 10)] });
  if (first.status !== 200 || !first.body.departures) throw Error(`Le site à cette adresse ne connaît pas le départ anticipé ou refuse le compte (${first.status}) : la PR 430 y est-elle ? Rien n'a été écrit.`);
  // Clé neuve à chaque lancement : elle reste en mémoire.
  const key = generateTerminalKey(), serial = (await s.db.doc(`biometricTerminals/${id.terminal}`).get()).data().serialNumber;
  await s.db.doc(`biometricTerminalKeys/${id.terminal}`).set({ fixtureId: m.tag, schoolId: id.school, schoolYearId: id.year, terminalId: id.terminal, keyHash: hashTerminalKey(key), status: 'active' });
  const send = async (passages) => {
    const answer = await fetch(`${origin}/api/manage-school?route=biometric-sync`, { method: 'POST', signal: AbortSignal.timeout(50_000), headers: { 'Content-Type': 'application/json', 'x-acadea-terminal-key': key }, body: JSON.stringify({ terminalSerial: serial, passages: passages.map((passage) => ({ ...passage, terminalSerial: serial })) }) });
    const body = await answer.json().catch(() => ({}));
    if (answer.status !== 200) throw Error(`Envoi refusé (${answer.status}) : ${body.message ?? body.error ?? ''}`);
    return body;
  };
  return { send, call };
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const run = async (m, link = {}) => essai({ db: s.db, log: (line) => console.log(line), now: Date.now, pause, ...link }, m.tag);

async function geste() {
  const m = manifest(); if (m.retired) throw Error('Essai déjà effacé : lancez « preparer ».');
  const tool = await run(m, await lien(m)), result = await tool[phase](m.day);
  if (phase === 'parent') save({ ...m, day: result });
  if (phase === 'verifier') { save({ ...m, day: null }); if (result) process.exitCode = 1; }
}
async function etat() { await (await run(manifest())).etat(); }

async function effacer() {
  const m = manifest(), id = ids(m.tag);
  if (m.retired) { console.log('Déjà effacé.'); return; }
  await (await run(m)).forget();
  for (const uid of m.users) await Promise.all((await s.db.collection(`users/${uid}/pushTokens`).get()).docs.map((row) => row.ref.delete()));
  await Promise.all(m.documents.filter((path) => !path.startsWith('schools/') && !path.startsWith('users/')).map((path) => s.db.doc(path).delete()));
  const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users, knownSchoolIds: [id.school] });
  const left = [...await fixtureLeftovers(s.db, m.tag, [id.school])];
  for (const path of m.documents) if ((await s.db.doc(path).get()).exists) left.push(path);
  for (const uid of m.users) if (await s.auth.getUser(uid).then(() => true, (error) => { if (error?.code === 'auth/user-not-found') return false; throw error; })) left.push(`compte ${uid.slice(-12)}`);
  if (left.length) throw Error(`NON — Geste 12 : il reste ${left.join(', ')}. Relancez « effacer ».`);
  save({ ...m, retired: true });
  writeFileSync(accountsPath, 'Comptes d\'essai effacés.\r\n');
  console.log(`OUI — Geste 12 : ${report.accounts} compte(s) effacé(s), aucun document ni compte restant.`);
}

// En dernier : toutes les fonctions et constantes du fichier sont prêtes.
try { await ({ preparer, etat, effacer }[phase] ?? geste)(); } finally { await s.close(); }
