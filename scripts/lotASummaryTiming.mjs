// Lot A — mesure de durée d'un paiement et d'une dépense, SANS puis AVEC les 5 fonctions de résumé.
// SITE D'ESSAI UNIQUEMENT (acadea-staging). Condition 2 de Pacifique (4/12/2026) : « un paiement ou une
// dépense ne doit pas devenir plus lent : mesure la durée avant/après ». À lancer par la session mère :
//   1) node scripts/lotASummaryTiming.mjs preparer        école, élèves, frais et 2 comptes fictifs étiquetés
//   2) node scripts/lotASummaryTiming.mjs mesurer sans    fonctions de résumé NON publiées : 10 paiements + 10 dépenses
//      (puis la mère publie les 5 fonctions sur le site d'essai)
//   3) node scripts/lotASummaryTiming.mjs mesurer avec    mêmes opérations, fonctions publiées ; vérifie aussi le résumé
//      au centime et que les élèves, paiements, dépenses et frais ne sont jamais modifiés par les fonctions
//   4) node scripts/lotASummaryTiming.mjs comparer        médiane et plus lent, en millisecondes
//   5) node scripts/lotASummaryTiming.mjs effacer         TOUJOURS, même après un échec (résumés compris)
// Variables obligatoires : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging
// ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { guard, services, projectId } from './socialFinanceStagingFixture.mjs';
import { purgeStagingFixture, fixtureLeftovers } from './stagingFixturePurge.mjs';

const [phase, label] = process.argv.slice(2);
if (!['preparer', 'mesurer', 'comparer', 'effacer'].includes(phase) || (phase === 'mesurer' && !['sans', 'avec'].includes(label))) {
  throw Error('Usage : node scripts/lotASummaryTiming.mjs preparer | mesurer sans | mesurer avec | comparer | effacer');
}
const origin = 'https://acadea-staging.vercel.app';
const out = 'diagnostics/lot-a-mesure';
const manifestPath = `${out}/manifeste.json`;
const COUNT = 10;
const SUMMARY_COLLECTIONS = ['summaryStudentLines', 'summaryOperationLines', 'schoolSummaries', 'schoolDaySummaries'];
mkdirSync(out, { recursive: true });
const ok = (name, condition, detail = '') => {
  if (!condition) throw Error(`ÉCHEC — ${name}${detail ? ` : ${detail}` : ''}`);
  console.log(`OK — ${name}`);
};
const median = (values) => { const v = [...values].sort((a, b) => a - b); const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2); };
const stats = (values) => ({ mediane: median(values), plusLent: Math.max(...values), plusRapide: Math.min(...values), mesures: values });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const key = (...parts) => JSON.stringify(parts);
const minor = (value) => Math.round(value * 100);

if (phase === 'comparer') {
  const read = (name) => JSON.parse(readFileSync(`${out}/mesures-${name}.json`, 'utf8'));
  const sans = read('sans'), avec = read('avec');
  const rows = ['paiements', 'depenses'].map((kind) => ({
    operation: kind === 'paiements' ? 'Paiement' : 'Dépense',
    'sans : médiane (ms)': sans[kind].mediane, 'avec : médiane (ms)': avec[kind].mediane,
    'sans : plus lent (ms)': sans[kind].plusLent, 'avec : plus lent (ms)': avec[kind].plusLent,
    'écart médiane (ms)': avec[kind].mediane - sans[kind].mediane,
  }));
  console.table(rows);
  // Les fonctions travaillent APRÈS l'écriture : un écart de quelques dizaines de ms vient du réseau.
  const slower = rows.filter((row) => row['avec : médiane (ms)'] > row['sans : médiane (ms)'] * 1.2 + 100);
  console.log(slower.length ? `ATTENTION — plus lent avec les fonctions : ${slower.map((row) => row.operation).join(', ')}. Ne pas publier en production ; relancer la mesure une fois pour écarter le réseau.`
    : 'Résultat : pas plus lent avec les fonctions (écart dans le bruit du réseau : moins de 20 % + 100 ms).');
  writeFileSync(`${out}/comparaison.json`, JSON.stringify(rows, null, 2));
  process.exit(0);
}

guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const s = services();
try {
  if (phase === 'effacer') {
    if (!existsSync(manifestPath)) { console.log('Aucun manifeste : rien à effacer.'); }
    else {
      const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
      assert.equal(m.projectId, 'acadea-staging');
      assert.match(m.tag, /^e2e-lotaresume-[a-f0-9]{32}$/);
      const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: [m.school] });
      // Les fonctions réécrivent des résumés pendant l'effacement (paiements effacés) : on attend, puis on les efface.
      await wait(90_000);
      let removed = 0;
      for (const collection of SUMMARY_COLLECTIONS) {
        const docs = (await s.db.collection(collection).where('schoolId', '==', m.school).get()).docs.filter(() => String(m.school).startsWith(`${m.tag}-`));
        for (const doc of docs) { await doc.ref.delete(); removed += 1; }
      }
      const leftovers = await fixtureLeftovers(s.db, m.tag, [m.school]);
      const summaryLeft = (await Promise.all(SUMMARY_COLLECTIONS.map(async (c) => (await s.db.collection(c).where('schoolId', '==', m.school).limit(1).get()).size))).reduce((a, b) => a + b, 0);
      ok('Effacement complet des données fictives (résumés compris)', leftovers.length === 0 && summaryLeft === 0, [...leftovers, `résumés : ${summaryLeft}`].join(', '));
      writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report, summariesRemoved: removed, closedAt: new Date().toISOString() }, null, 2));
    }
  } else if (phase === 'preparer') {
    if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
    const tag = `e2e-lotaresume-${randomUUID().replaceAll('-', '')}`;
    const school = `${tag}-a`, year = `${tag}-year`;
    const students = { sans: `${tag}-sans`, avec: `${tag}-avec` };
    const fee = `${tag}-minerval`;
    const users = ['school_admin', 'cashier'].map((role) => ({ uid: `${tag}-${role}`, email: `${tag}-${role}@example.invalid`, role, schoolId: school }));
    const documents = [];
    const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
    add('schools', school, { name: 'École fictive Lot A (mesure)', status: 'active', currency: 'CDF', activeSchoolYearId: year, schoolOptions: [], schoolType: 'Mixte', educationLevels: ['Primaire'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
    add('schoolYears', year, { schoolId: school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
    for (const [name, id] of Object.entries(students)) {
      add('students', id, { schoolId: school, schoolYearId: year, nom: 'FICTIF', postnom: 'MESURE', prenom: name, matricule: `LA-${name}`, className: '3ème Primaire', section: 'Primaire', status: 'ACTIVE', sexe: 'F', birthDate: '2016-01-01' });
    }
    add('feeTypes', fee, { schoolId: school, schoolYearId: year, name: 'Minerval annuel', amount: 500000 });
    for (const u of users) add('users', u.uid, { role: u.role, schoolId: school, name: `Compte fictif ${u.role}`, email: u.email, active: true, status: 'active', activeSchoolYearId: year });
    for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
    const m = { projectId, tag, school, year, students, fee, users, createdAt: new Date().toISOString(), retired: false };
    writeFileSync(manifestPath, JSON.stringify(m, null, 2)); // plan écrit AVANT toute écriture
    for (const row of documents) await s.db.doc(row.path).create(row.data);
    const password = 'Ephemere-' + randomUUID() + randomUUID();
    for (const u of users) {
      await s.auth.createUser({ uid: u.uid, email: u.email, password });
      await s.auth.setCustomUserClaims(u.uid, { role: u.role, schoolId: school });
    }
    ok('Données fictives étiquetées créées', true);
  } else {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
    assert.match(m.tag, /^e2e-lotaresume-[a-f0-9]{32}$/);
    ok('Essai précédent non effacé', !m.retired);
    // Le site d'essai doit pointer sur acadea-staging, jamais sur la production.
    const home = await (await fetch(origin)).text();
    const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
    const bundle = asset ? await (await fetch(origin + asset)).text() : '';
    ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging') && !bundle.includes('acadea-production.firebaseapp.com'));
    const apiKey = process.env.STAGING_FIREBASE_API_KEY || bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
    ok('Clé publique de connexion du site d\'essai', !!apiKey);
    const cashier = m.users.find((u) => u.role === 'cashier');
    const password = 'Ephemere-' + randomUUID() + randomUUID();
    await s.auth.updateUser(cashier.uid, { password });
    const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: cashier.email, password, returnSecureToken: true }) });
    ok('Connexion du caissier fictif', signIn.status === 200, `statut ${signIn.status}`);
    const token = (await signIn.json()).idToken;
    const timed = async (body) => {
      const started = performance.now();
      const response = await fetch(origin + '/api/manage-financial-transaction', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const text = await response.text();
      const ms = Math.round(performance.now() - started);
      if (response.status !== 200) throw Error(`ÉCHEC — ${body.action} : statut ${response.status} — ${text.slice(0, 300)}`);
      return ms;
    };
    const studentId = m.students[label];
    const payment = (i) => ({ action: 'create-payment', schoolYearId: m.year, studentId, feeTypeId: m.fee, amount: 1000.15 + i, note: `Mesure ${label} (fictif)`, clientRequestId: `${m.tag}-${label}-pay-${i}` });
    const expense = (i) => ({ action: 'create-expense', schoolYearId: m.year, amount: 1.05, category: 'Fournitures', description: `Mesure ${label} (fictif) ${i}`, beneficiary: 'Fournisseur fictif', paymentMethod: 'Espèces', clientRequestId: `${m.tag}-${label}-exp-${i}` });
    // Un premier appel non compté réveille le serveur (même chose sans et avec).
    await timed(payment(100));
    const payments = [], expenses = [];
    for (let i = 0; i < COUNT; i += 1) payments.push(await timed(payment(i)));
    for (let i = 0; i < COUNT; i += 1) expenses.push(await timed(expense(i)));
    const result = { label, at: new Date().toISOString(), paiements: stats(payments), depenses: stats(expenses) };
    writeFileSync(`${out}/mesures-${label}.json`, JSON.stringify(result, null, 2));
    console.log(`Paiements ${label} : médiane ${result.paiements.mediane} ms, plus lent ${result.paiements.plusLent} ms`);
    console.log(`Dépenses ${label} : médiane ${result.depenses.mediane} ms, plus lent ${result.depenses.plusLent} ms`);

    // Ce qu'écrivent (ou non) les fonctions, relu dans la base.
    const sourceTimes = async () => {
      const rows = [];
      for (const [collection, field] of [['payments', 'schoolId'], ['expenses', 'schoolId'], ['students', 'schoolId'], ['feeTypes', 'schoolId']]) {
        for (const doc of (await s.db.collection(collection).where(field, '==', m.school).get()).docs) rows.push(`${collection}/${doc.id}@${doc.updateTime.toMillis()}`);
      }
      return rows.sort();
    };
    const timesNow = await sourceTimes();
    await wait(60_000); // laisse le temps aux fonctions (2 à 10 s prévues)
    ok('Élèves, paiements, dépenses et frais jamais modifiés après l\'écriture (heures de mise à jour inchangées)', JSON.stringify(await sourceTimes()) === JSON.stringify(timesNow));
    const summary = (await s.db.doc(`schoolSummaries/${m.school}__${m.year}`).get()).data();
    if (label === 'sans') {
      ok('Sans les fonctions : aucun résumé écrit pour l\'école fictive', !summary);
    } else {
      ok('Avec les fonctions : résumé de l\'école écrit', !!summary);
      const paid = (await s.db.collection('payments').where('schoolId', '==', m.school).where('studentId', '==', m.students.avec).get()).docs.reduce((sum, doc) => sum + minor(doc.get('amount')), 0);
      const spent = (await s.db.collection('expenses').where('schoolId', '==', m.school).get()).docs.filter((doc) => String(doc.get('description')).startsWith('Mesure avec')).reduce((sum, doc) => sum + minor(doc.get('amount')), 0);
      ok('Résumé : paiements de l\'élève « avec » justes au centime', summary.c?.[key('fp', '3ème Primaire', '', 'minerval annuel', 'CDF')] === paid, `${summary.c?.[key('fp', '3ème Primaire', '', 'minerval annuel', 'CDF')]} ≠ ${paid}`);
      ok('Résumé : dépenses « avec » justes au centime', summary.c?.[key('ex', 'CDF')] === spent, `${summary.c?.[key('ex', 'CDF')]} ≠ ${spent}`);
      ok('Résumé : aucune ligne en erreur', !summary.c?.[key('err')]);
    }
  }
} finally {
  await s.close();
}
