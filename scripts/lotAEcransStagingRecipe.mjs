// Lot A (écrans) — essai d'argent sur le SITE D'ESSAI UNIQUEMENT (acadea-staging), avec de vrais appels au serveur.
//   npx tsx scripts/lotAEcransStagingRecipe.mjs preparer   2 écoles fictives ($ et FC), Coordination, Sous-coordination,
//                                                         Super admin fictif ; rien d'autre n'est touché.
//   (puis la session lance : lotASummaryRebuild.ts acadea-staging remplir|basculer --ecole=<id> --confirmer pour chaque école)
//   npx tsx scripts/lotAEcransStagingRecipe.mjs cas        réductions, paiements, dépenses, entrées, remboursement du trop-perçu,
//                                                         suppressions ; après CHAQUE cas : chiffres du résumé = calcul à la main
//                                                         = calcul actuel du Dashboard, au centime.
//   npx tsx scripts/lotAEcransStagingRecipe.mjs ecran      Accueil de la Coordination et de la Sous-coordination (320 et 1440) :
//                                                         montants affichés = calcul à la main, résumés lus ; droits de lecture
//                                                         (Super admin : aucune donnée financière ; école B ne lit pas l'école A).
//   npx tsx scripts/lotAEcransStagingRecipe.mjs effacer    TOUJOURS, même après un échec (résumés compris).
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { guard, services, projectId } from './socialFinanceStagingFixture.mjs';
import { purgeStagingFixture, fixtureLeftovers } from './stagingFixturePurge.mjs';
import { SUMMARY_PATHS, summaryView } from '../functions/src/summaries/summaryMath';
import { summaryCore } from './lotASummaryCore';
import { getClassSection } from '../src/utils/studentClasses';
import { formatCurrencyMoney } from '../src/utils/currency';
import { readCashBalance } from '../api/_lib/cashBalance.js';

const phase = process.argv[2];
if (!['preparer', 'cas', 'cas-suite', 'ecran', 'caisse', 'effacer'].includes(phase)) throw Error('Usage : preparer | cas | cas-suite | ecran | caisse | effacer');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const origin = 'https://acadea-staging.vercel.app';
const out = 'diagnostics/lot-a-ecrans-essai';
const manifestPath = `${out}/manifeste.json`;
mkdirSync(out, { recursive: true });
const results = [];
const ok = (name, condition, detail = '') => {
  if (!condition) throw Error(`ÉCHEC — ${name}${detail ? ` : ${detail}` : ''}`);
  results.push({ name, result: 'OK', detail });
  console.log(`OK — ${name}${detail ? ` (${detail})` : ''}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const s = services();
const core = summaryCore(s.db);
const YEAR_NAME = '2026-2027';

// ---------------------------------------------------------------------------------------------
// Montants attendus, CALCULÉS À LA MAIN (centimes entiers pour éviter toute erreur d'arrondi).
// ---------------------------------------------------------------------------------------------
// École A ($) : Minerval 300,00 $ (tous), Frais d'examen 45,50 $ (tous), Frais de laboratoire 80,00 $ (6ème Primaire seulement).
//   5 élèves : Amani (1ère, F), Bisimwa (1ère, M), Chance (6ème, F), Dorcas (1ère, F), Espoir (3ème, M).
// École B (FC) : Minerval 150 000,00 FC, Frais de fonctionnement 45 000,00 FC (tous).
//   3 élèves : Furaha (5ème Primaire, F), Gloire (7ème CTEB, M), Héritier (Maternelle 2, M).
const EXPECTED = {
  base: {
    A: { official: 180750, reduction: 0, paid: 0, expenses: 0, inflows: 0, overpaid: 0, students: 5, girls: 3, boys: 2, classes: 3 },
    B: { official: 58500000, reduction: 0, paid: 0, expenses: 0, inflows: 0, overpaid: 0, students: 3, girls: 1, boys: 2, classes: 3 },
  },
  // 1. Réductions : Bisimwa 50 % du Minerval = 150,00 $ ; Furaha montant fixe 60 000,55 FC sur le Minerval.
  reductions: {
    A: { official: 180750, reduction: 15000, paid: 0, expenses: 0, inflows: 0, overpaid: 0 },
    B: { official: 58500000, reduction: 6000055, paid: 0, expenses: 0, inflows: 0, overpaid: 0 },
  },
  // 2. Paiements A : 120,25 + 30,10 + 45,50 + 150,00 + 80,00 + 100,00 + 50,00 = 575,85 $.
  //    Paiements B : 30 000,45 + 40 000,50 + 45 000,00 + 10 000,00 = 125 000,95 FC.
  paiements: {
    A: { official: 180750, reduction: 15000, paid: 57585, expenses: 0, inflows: 0, overpaid: 0 },
    B: { official: 58500000, reduction: 6000055, paid: 12500095, expenses: 0, inflows: 0, overpaid: 0 },
  },
  // 3. Dépenses A : 25,75 + 40,00 = 65,75 $ ; entrée 60,00 $. Dépenses B : 12 500,25 + 7 000,00 = 19 500,25 FC ; entrée 20 000,00 FC.
  depenses: {
    A: { official: 180750, reduction: 15000, paid: 57585, expenses: 6575, inflows: 6000, overpaid: 0 },
    B: { official: 58500000, reduction: 6000055, paid: 12500095, expenses: 1950025, inflows: 2000000, overpaid: 0 },
  },
  // 4a. Chance passe de 6ème en 1ère Primaire : le serveur RATTACHE ses 80,00 $ de laboratoire à son Minerval non soldé
  //     (pas de trop-perçu). Officiel 1 807,50 − 80,00 = 1 727,50 ; encaissé inchangé 575,85 ; classes 2.
  changement: {
    A: { official: 172750, reduction: 15000, paid: 57585, expenses: 6575, inflows: 6000, overpaid: 0, classes: 2 },
    B: { official: 58500000, reduction: 6000055, paid: 12500095, expenses: 1950025, inflows: 2000000, overpaid: 0 },
  },
  // 4b. Chance solde : Minerval 120,00 $ (180 + 120 = 300) et Examen 45,50 $ : encaissé 575,85 + 165,50 = 741,35.
  soldeChance: {
    A: { official: 172750, reduction: 15000, paid: 74135, expenses: 6575, inflows: 6000, overpaid: 0, classes: 2 },
    B: { official: 58500000, reduction: 6000055, paid: 12500095, expenses: 1950025, inflows: 2000000, overpaid: 0 },
  },
  // 4c. Chance repasse en 6ème (laboratoire dû : officiel + 80,00 = 1 807,50) puis paie le laboratoire 80,00 $ : encaissé 821,35.
  laboChance: {
    A: { official: 180750, reduction: 15000, paid: 82135, expenses: 6575, inflows: 6000, overpaid: 0, classes: 3 },
    B: { official: 58500000, reduction: 6000055, paid: 12500095, expenses: 1950025, inflows: 2000000, overpaid: 0 },
  },
  // 4d. Chance revient en 1ère : tout est soldé, le laboratoire payé devient un trop-perçu de 80,00 $, REMBOURSÉ en espèces.
  //     Officiel 1 727,50 ; encaissé 821,35 − 80,00 = 741,35 ; dépenses 65,75 + 80,00 = 145,75 ; trop-perçu 0 (remboursé).
  remboursement: {
    A: { official: 172750, reduction: 15000, paid: 74135, expenses: 14575, inflows: 6000, overpaid: 0, classes: 2 },
    B: { official: 58500000, reduction: 6000055, paid: 12500095, expenses: 1950025, inflows: 2000000, overpaid: 0 },
  },
  // 5. Suppressions : paiement Dorcas 50,00 $ et dépense 40,00 $ ; paiement Héritier 10 000,00 FC et dépense 7 000,00 FC.
  suppressions: {
    A: { official: 172750, reduction: 15000, paid: 69135, expenses: 10575, inflows: 6000, overpaid: 0, students: 5, girls: 3, boys: 2, classes: 2 },
    B: { official: 58500000, reduction: 6000055, paid: 11500095, expenses: 1250025, inflows: 2000000, overpaid: 0, students: 3, girls: 1, boys: 2, classes: 3 },
  },
};
/** Chiffres dérivés : prévu = officiel − réduction ; reste = prévu − encaissé ; taux arrondi. */
function derive(e) {
  const expected = e.official - e.reduction;
  return { ...e, expected, remaining: Math.max(0, expected - e.paid), rate: expected > 0 ? Math.round((e.paid / expected) * 100) : 0 };
}
const cents = (value) => Math.round(value * 100);

try {
  if (phase === 'effacer') {
    if (!existsSync(manifestPath)) console.log('Aucun manifeste : rien à effacer.');
    else {
      const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (m.projectId !== 'acadea-staging' || !/^e2e-lotaecrans-[a-f0-9]{32}$/.test(m.tag)) throw Error('Manifeste ambigu : arrêt.');
      const schools = [m.A.school, m.B.school];
      const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: schools });
      await wait(90_000); // les fonctions réécrivent des résumés pendant l'effacement
      let removed = 0;
      for (const collection of Object.values(SUMMARY_PATHS)) for (const school of schools) {
        for (const doc of (await s.db.collection(collection).where('schoolId', '==', school).get()).docs) if (school.startsWith(`${m.tag}-`)) { await doc.ref.delete(); removed += 1; }
      }
      const leftovers = await fixtureLeftovers(s.db, m.tag, schools);
      ok('Effacement complet des données fictives (résumés compris)', leftovers.length === 0, leftovers.join(', '));
      writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report, summariesRemoved: removed, closedAt: new Date().toISOString() }, null, 2));
    }
  } else if (phase === 'preparer') {
    if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
    const m = await prepare();
    await waitFor('base', m);
  } else {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (m.retired) throw Error('Essai déjà effacé.');
    const { apiKey } = await checkSite();
    const password = 'Ephemere-' + randomUUID() + randomUUID();
    for (const u of m.users) await s.auth.updateUser(u.uid, { password });
    const tokens = {};
    for (const u of m.users) {
      const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password, returnSecureToken: true }) });
      ok(`Connexion ${u.key}`, response.status === 200, `statut ${response.status}`);
      tokens[u.key] = (await response.json()).idToken;
    }
    if (phase === 'cas') await runCases(m, tokens);
    else if (phase === 'cas-suite') await runCasesSuite(m, tokens);
    else if (phase === 'caisse') await runCash(m, password);
    else await runScreens(m, tokens, password);
  }
  console.log(`\n${results.length} vérifications réussies. Relevés : ${out}`);
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify(results, null, 2));
} catch (error) {
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify([...results, { name: 'ARRÊT', result: String(error?.message ?? error) }], null, 2));
  console.error(String(error?.message ?? error));
  console.error('Arrêt. Lancez ensuite : npx tsx scripts/lotAEcransStagingRecipe.mjs effacer');
  process.exitCode = 1;
} finally {
  await s.close();
}

async function checkSite() {
  const version = await (await fetch(origin + '/version.json')).json();
  console.log('Version du site d\'essai :', JSON.stringify(version));
  if (process.env.ACADEA_EXPECTED_APP_VERSION) ok('Version attendue sur le site d\'essai', JSON.stringify(version).includes(process.env.ACADEA_EXPECTED_APP_VERSION), JSON.stringify(version));
  const home = await (await fetch(origin)).text();
  const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
  const bundle = await (await fetch(origin + asset)).text();
  ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging') && !bundle.includes('acadea-production.firebaseapp.com') && !/projectId\s*:\s*["']acadea-production["']/.test(bundle));
  const apiKey = bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
  ok('Clé publique de connexion du site d\'essai', !!apiKey);
  return { apiKey };
}

async function prepare() {
  const tag = `e2e-lotaecrans-${randomUUID().replaceAll('-', '')}`;
  const now = new Date().toISOString();
  const A = { school: `${tag}-a`, year: `${tag}-a-year`, currency: 'USD', name: 'École fictive Lot A Dollar' };
  const B = { school: `${tag}-b`, year: `${tag}-b-year`, currency: 'CDF', name: 'École fictive Lot A Franc' };
  const coordinationId = `${tag}-coordination`, subCoordinationId = `${tag}-subcoordination`;
  A.fees = { minerval: `${tag}-a-minerval`, examen: `${tag}-a-examen`, labo: `${tag}-a-labo` };
  B.fees = { minerval: `${tag}-b-minerval`, fonctionnement: `${tag}-b-fonctionnement` };
  A.students = { amani: `${tag}-a-amani`, bisimwa: `${tag}-a-bisimwa`, chance: `${tag}-a-chance`, dorcas: `${tag}-a-dorcas`, espoir: `${tag}-a-espoir` };
  B.students = { furaha: `${tag}-b-furaha`, gloire: `${tag}-b-gloire`, heritier: `${tag}-b-heritier` };
  const users = [
    { key: 'adminA', role: 'school_admin', schoolId: A.school }, { key: 'cashierA', role: 'cashier', schoolId: A.school },
    { key: 'adminB', role: 'school_admin', schoolId: B.school }, { key: 'cashierB', role: 'cashier', schoolId: B.school },
    { key: 'coordination', role: 'coordination_admin', coordinationId },
    { key: 'sub', role: 'sub_coordination_admin', coordinationId, subCoordinationId },
    { key: 'super', role: 'super_admin' },
  ].map((u) => ({ ...u, uid: `${tag}-${u.key.toLowerCase()}`, email: `${tag}-${u.key.toLowerCase()}@example.invalid` }));
  const documents = [];
  const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  for (const x of [A, B]) {
    add('schools', x.school, { name: x.name, status: 'active', currency: x.currency, activeSchoolYearId: x.year, activeCoordinationId: coordinationId, schoolOptions: [], schoolType: 'Mixte', educationLevels: ['Maternelle', 'Primaire', 'CTEB', 'Secondaire'], subscriptionStatus: 'active', subscriptionPlan: 'premium', createdAt: now });
    add('schoolYears', x.year, { schoolId: x.school, name: YEAR_NAME, status: 'active', currency: x.currency, startsAt: '2026-09-01', endsAt: '2027-07-31' });
    add('coordinationSchools', `${coordinationId}__${x.school}`, { coordinationId, schoolId: x.school, active: true, addedAt: now });
  }
  add('subCoordinationSchools', `${subCoordinationId}__${A.school}`, { coordinationId, subCoordinationId, schoolId: A.school, active: true });
  add('coordinations', coordinationId, { name: 'Coordination fictive Lot A', code: 'FICTIF', status: 'active', referenceSchoolYear: YEAR_NAME, principalCoordinatorUserId: users.find((u) => u.key === 'coordination').uid });
  add('subCoordinations', subCoordinationId, { coordinationId, coordinatorUserId: users.find((u) => u.key === 'sub').uid, active: true, status: 'active', circumscription: 'Fictif' });
  add('feeTypes', A.fees.minerval, { schoolId: A.school, schoolYearId: A.year, name: 'Minerval', amount: 300, createdAt: '2026-09-01T08:00:00.000Z' });
  add('feeTypes', A.fees.examen, { schoolId: A.school, schoolYearId: A.year, name: "Frais d'examen", amount: 45.5, createdAt: '2026-09-01T08:01:00.000Z' });
  add('feeTypes', A.fees.labo, { schoolId: A.school, schoolYearId: A.year, name: 'Frais de laboratoire', amount: 80, className: '6ème Primaire', createdAt: '2026-09-01T08:02:00.000Z' });
  add('feeTypes', B.fees.minerval, { schoolId: B.school, schoolYearId: B.year, name: 'Minerval', amount: 150000, createdAt: '2026-09-01T08:00:00.000Z' });
  add('feeTypes', B.fees.fonctionnement, { schoolId: B.school, schoolYearId: B.year, name: 'Frais de fonctionnement', amount: 45000, createdAt: '2026-09-01T08:01:00.000Z' });
  const student = (x, id, nom, prenom, className, section, sexe, i) => add('students', id, { schoolId: x.school, schoolYearId: x.year, nom, postnom: 'FICTIF', prenom, matricule: `LA-${x.currency}-${i}`, className, section, status: 'ACTIVE', sexe, birthDate: '2015-01-01', createdAt: now });
  student(A, A.students.amani, 'AMANI', 'Ruth', '1ère Primaire', 'Primaire', 'F', 1);
  student(A, A.students.bisimwa, 'BISIMWA', 'Paul', '1ère Primaire', 'Primaire', 'M', 2);
  student(A, A.students.chance, 'CHANCE', 'Grâce', '6ème Primaire', 'Primaire', 'F', 3);
  student(A, A.students.dorcas, 'DORCAS', 'Esther', '1ère Primaire', 'Primaire', 'F', 4);
  student(A, A.students.espoir, 'ESPOIR', 'Marc', '3ème Primaire', 'Primaire', 'M', 5);
  student(B, B.students.furaha, 'FURAHA', 'Joie', '5ème Primaire', 'Primaire', 'F', 1);
  student(B, B.students.gloire, 'GLOIRE', 'David', '7ème CTEB', 'CTEB', 'M', 2);
  student(B, B.students.heritier, 'HERITIER', 'Samuel', 'Maternelle 2', 'Maternelle', 'M', 3);
  for (const u of users) add('users', u.uid, { role: u.role, ...(u.schoolId ? { schoolId: u.schoolId, activeSchoolYearId: u.schoolId === A.school ? A.year : B.year } : {}), ...(u.coordinationId ? { coordinationId: u.coordinationId } : {}), ...(u.subCoordinationId ? { subCoordinationId: u.subCoordinationId } : {}), name: `Compte fictif ${u.key}`, email: u.email, active: true, status: 'active' });
  for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
  const m = { projectId, tag, A, B, coordinationId, subCoordinationId, users, createdAt: now, retired: false };
  writeFileSync(manifestPath, JSON.stringify(m, null, 2)); // plan écrit AVANT toute écriture
  for (const row of documents) await s.db.doc(row.path).create(row.data);
  const tmpPassword = 'Ephemere-' + randomUUID() + randomUUID();
  for (const u of users) {
    await s.auth.createUser({ uid: u.uid, email: u.email, password: tmpPassword });
    await s.auth.setCustomUserClaims(u.uid, { role: u.role, ...(u.schoolId ? { schoolId: u.schoolId } : {}), ...(u.coordinationId ? { coordinationId: u.coordinationId } : {}), ...(u.subCoordinationId ? { subCoordinationId: u.subCoordinationId } : {}) });
  }
  ok('Données fictives étiquetées créées (2 écoles, 8 élèves, 7 comptes)', true, tag);
  return m;
}

/** Chiffres du résumé d'une école, tels que l'écran les calcule (summaryView), en centimes. */
async function summaryFigures(x) {
  const doc = (await s.db.doc(`${SUMMARY_PATHS.school}/${x.school}__${x.year}`).get()).data();
  if (!doc) return null;
  const view = summaryView([{ schoolId: x.school, currency: x.currency, year: doc.c ?? {}, names: doc.names }], { sectionOf: (className) => getClassSection(className), section: 'all' });
  const g = view.financialGroups.find((group) => group.currency === x.currency);
  return {
    official: cents(g.official), reduction: cents(g.reduction), expected: cents(g.expected), paid: cents(g.paid), remaining: cents(g.remaining),
    expenses: cents(g.expenses), inflows: cents(g.cashInflows), overpaid: cents(g.overpaid), rate: g.recoveryRate,
    students: view.totalStudents, girls: view.totalGirls, boys: view.totalBoys, classes: view.totalClasses,
    needsFullCalculation: view.needsFullCalculation, complete: doc.complete === true, screens: doc.screens === true,
  };
}

/** Attend que le résumé de chaque école (tenu par les fonctions) donne les montants calculés à la main ; puis compare au calcul actuel. */
async function waitFor(step, m) {
  for (const [label, x] of [['A', m.A], ['B', m.B]]) {
    const want = derive(EXPECTED[step][label]);
    let got = null;
    for (let i = 0; i < 40; i += 1) {
      got = await summaryFigures(x);
      if (got && Object.keys(want).every((k) => got[k] === want[k])) break;
      await wait(6000);
    }
    const fmt = (v) => formatCurrencyMoney(v / 100, x.currency);
    const diff = Object.keys(want).filter((k) => got?.[k] !== want[k]).map((k) => `${k} : attendu ${want[k]}, résumé ${got?.[k]}`);
    ok(`${step} — école ${label} : résumé = calcul à la main au centime`, diff.length === 0,
      diff.length ? diff.join(' ; ') : `officiel ${fmt(want.official)}, réduction ${fmt(want.reduction)}, prévu ${fmt(want.expected)}, encaissé ${fmt(want.paid)}, reste ${fmt(want.remaining)}, dépenses ${fmt(want.expenses)}, entrées ${fmt(want.inflows)}, trop-perçu ${fmt(want.overpaid)}, taux ${want.rate} %`);
    ok(`${step} — école ${label} : aucune ligne illisible dans le résumé`, got.needsFullCalculation === false);
    // Contre-calcul : le calcul actuel du Dashboard sur les vraies fiches (toutes sections et chaque section).
    const school = { ...(await s.db.doc(`schools/${x.school}`).get()).data(), id: x.school };
    const year = { ...(await s.db.doc(`schoolYears/${x.year}`).get()).data(), id: x.year };
    let result = await core.compare(school, year, await core.source(school, year));
    if (result.status !== 'juste') { await wait(20000); result = await core.compare(school, year, await core.source(school, year)); }
    ok(`${step} — école ${label} : résumé = calcul actuel du Dashboard (toutes sections et chaque section)`, result.status === 'juste', JSON.stringify(result.details).slice(0, 600));
    writeFileSync(`${out}/${step}-${label}.json`, JSON.stringify({ attendu: want, resume: got }, null, 2));
  }
}

async function runCases(m, tokens) {
  for (const x of [m.A, m.B]) {
    const f = await summaryFigures(x);
    ok(`Interrupteur posé sur le résumé de ${x.name} (complete + screens)`, f?.complete && f?.screens);
  }
  await waitFor('base', m);
  const api = async (key, body) => {
    const response = await fetch(origin + '/api/manage-financial-transaction', { method: 'POST', headers: { Authorization: `Bearer ${tokens[key]}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { data = { brut: text.slice(0, 300) }; }
    return { status: response.status, data };
  };
  const must = async (name, key, body) => {
    const r = await api(key, { clientRequestId: `${m.tag}-${randomUUID().slice(0, 12)}`, ...body });
    ok(name, r.status === 200, `statut ${r.status} — ${JSON.stringify(r.data).slice(0, 400)}`);
    return r.data;
  };
  const A = m.A, B = m.B;
  // 1. Réductions (cas sociaux, par l'administrateur de l'école).
  const support = (name, key, x, studentId, nature, lines) => must(name, key, { action: 'save-social-support', studentId, schoolYearId: x.year, nature, reason: 'social', personnelId: '', observation: 'Décision fictive Lot A', lines });
  await support('Réduction : Bisimwa, 50 % du Minerval (150,00 $)', 'adminA', A, A.students.bisimwa, 'percent', [{ feeTypeId: A.fees.minerval, value: 50 }]);
  await support('Réduction : Furaha, 60 000,55 FC sur le Minerval', 'adminB', B, B.students.furaha, 'fixed', [{ feeTypeId: B.fees.minerval, value: 60000.55 }]);
  await waitFor('reductions', m);
  // 2. Paiements (par le caissier).
  const pay = (name, key, x, studentId, feeTypeId, amount) => must(name, key, { action: 'create-payment', schoolYearId: x.year, studentId, feeTypeId, amount, note: 'Versement fictif Lot A' });
  await pay('Paiement : Amani, Minerval 120,25 $', 'cashierA', A, A.students.amani, A.fees.minerval, 120.25);
  await pay('Paiement : Amani, Minerval 30,10 $', 'cashierA', A, A.students.amani, A.fees.minerval, 30.1);
  await pay("Paiement : Amani, Frais d'examen 45,50 $", 'cashierA', A, A.students.amani, A.fees.examen, 45.5);
  await pay('Paiement : Bisimwa, Minerval 150,00 $ (solde après réduction)', 'cashierA', A, A.students.bisimwa, A.fees.minerval, 150);
  await pay('Paiement : Chance, Frais de laboratoire 80,00 $', 'cashierA', A, A.students.chance, A.fees.labo, 80);
  await pay('Paiement : Chance, Minerval 100,00 $', 'cashierA', A, A.students.chance, A.fees.minerval, 100);
  const dorcas = await pay('Paiement : Dorcas, Minerval 50,00 $', 'cashierA', A, A.students.dorcas, A.fees.minerval, 50);
  await pay('Paiement : Furaha, Minerval 30 000,45 FC', 'cashierB', B, B.students.furaha, B.fees.minerval, 30000.45);
  await pay('Paiement : Gloire, Minerval 40 000,50 FC', 'cashierB', B, B.students.gloire, B.fees.minerval, 40000.5);
  await pay('Paiement : Gloire, Frais de fonctionnement 45 000,00 FC', 'cashierB', B, B.students.gloire, B.fees.fonctionnement, 45000);
  const heritier = await pay('Paiement : Héritier, Minerval 10 000,00 FC', 'cashierB', B, B.students.heritier, B.fees.minerval, 10000);
  await waitFor('paiements', m);
  // 3. Dépenses et autres entrées (par le caissier).
  const expense = (name, key, x, amount, category) => must(name, key, { action: 'create-expense', schoolYearId: x.year, amount, category, description: 'Dépense fictive Lot A', beneficiary: 'Fournisseur fictif', paymentMethod: 'Espèces' });
  await expense('Dépense : 25,75 $ (fournitures)', 'cashierA', A, 25.75, 'Fournitures');
  const expA = await expense('Dépense : 40,00 $ (à supprimer)', 'cashierA', A, 40, 'Fournitures');
  await expense('Dépense : 12 500,25 FC (fournitures)', 'cashierB', B, 12500.25, 'Fournitures');
  const expB = await expense('Dépense : 7 000,00 FC (à supprimer)', 'cashierB', B, 7000, 'Fournitures');
  const inflow = (name, key, x, amount) => must(name, key, { action: 'create-cash-inflow', schoolYearId: x.year, amount, category: 'Don', description: 'Entrée fictive Lot A', source: 'Donateur fictif', paymentMethod: 'Espèces', entryDate: new Date().toISOString().slice(0, 10) });
  await inflow('Autre entrée : 60,00 $', 'cashierA', A, 60);
  await inflow('Autre entrée : 20 000,00 FC', 'cashierB', B, 20000);
  await waitFor('depenses', m);
  // 4a. Changement de classe de Chance (6ème → 1ère) : ses 80,00 $ de laboratoire sont rattachés au Minerval (pas de trop-perçu).
  const chance = (await s.db.doc(`students/${A.students.chance}`).get()).data();
  await must('Changement de classe de Chance (6ème → 1ère) : laboratoire rattaché au Minerval, sans trop-perçu', 'cashierA', { action: 'change-student-class', schoolYearId: A.year, studentId: A.students.chance, className: '1ère Primaire', section: 'Primaire', expectedUpdatedAt: chance.updatedAt ?? chance.createdAt ?? '' });
  void dorcas; void heritier; void expA; void expB; // retrouvés par la suite (cas-suite)
  await runCasesSuite(m, tokens);
}

async function runScreens(m, tokens, password) {
  // Droits de lecture réels du site d'essai (API REST Firestore avec le jeton de chaque compte).
  const read = async (key, path) => (await fetch(`https://firestore.googleapis.com/v1/projects/acadea-staging/databases/(default)/documents/${path}`, { headers: { Authorization: `Bearer ${tokens[key]}` } })).status;
  const queryStatus = async (key, collection, schoolId) => (await fetch('https://firestore.googleapis.com/v1/projects/acadea-staging/databases/(default)/documents:runQuery', { method: 'POST', headers: { Authorization: `Bearer ${tokens[key]}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], where: { fieldFilter: { field: { fieldPath: 'schoolId' }, op: 'EQUAL', value: { stringValue: schoolId } } }, limit: 1 } }) })).status;
  const sumA = `${SUMMARY_PATHS.school}/${m.A.school}__${m.A.year}`, sumB = `${SUMMARY_PATHS.school}/${m.B.school}__${m.B.year}`;
  ok('Super admin : résumé de l\'école A refusé', (await read('super', sumA)) === 403);
  ok('Super admin : résumé de l\'école B refusé', (await read('super', sumB)) === 403);
  for (const collection of ['payments', 'expenses', 'cashInflows', 'schoolDaySummaries']) ok(`Super admin : ${collection} de l'école A refusés`, (await queryStatus('super', collection, m.A.school)) === 403);
  ok('École B (administrateur) : résumé de l\'école A refusé', (await read('adminB', sumA)) === 403);
  ok('École B (caissier) : résumé de l\'école A refusé', (await read('cashierB', sumA)) === 403);
  ok('École B : paiements de l\'école A refusés', (await queryStatus('adminB', 'payments', m.A.school)) === 403);
  ok('École A (administrateur) : son propre résumé lisible', (await read('adminA', sumA)) === 200);
  ok('Coordination : résumés de ses 2 écoles lisibles', (await read('coordination', sumA)) === 200 && (await read('coordination', sumB)) === 200);
  ok('Sous-coordination : résumé de son école A lisible, école B refusée', (await read('sub', sumA)) === 200 && (await read('sub', sumB)) === 403);

  const flat = (text) => String(text).replace(/[\s  ]+/g, '');
  const money = (x, value) => flat(formatCurrencyMoney(value / 100, x.currency));
  const final = { A: derive(EXPECTED.suppressions.A), B: derive(EXPECTED.suppressions.B) };
  const browser = await chromium.launch();
  try {
    for (const [key, schools] of [['coordination', ['A', 'B']], ['sub', ['A']]]) for (const width of [320, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: width === 320 ? 740 : 900 } });
      const page = await context.newPage();
      const firestoreBodies = [];
      page.on('request', (request) => { if (request.url().includes('firestore.googleapis.com')) firestoreBodies.push(`${request.url()} ${request.postData() ?? ''}`); });
      try {
        await page.goto(origin + '/login');
        await page.getByPlaceholder('email@ecole.com').fill(m.users.find((u) => u.key === key).email);
        await page.getByPlaceholder('Votre mot de passe').fill(password);
        await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
        await page.getByTestId('coordination-dashboard-heading').waitFor({ timeout: 120000 });
        const label = key === 'coordination' ? 'Coordination' : 'Sous-coordination';
        let text = '';
        const wanted = schools.flatMap((s2) => { const x = m[s2], e = final[s2]; return [money(x, e.expected), money(x, e.paid), money(x, e.remaining)]; });
        for (let i = 0; i < 40; i += 1) { text = flat(await page.locator('body').innerText()); if (wanted.every((w) => text.includes(w))) break; await page.waitForTimeout(3000); }
        await page.screenshot({ path: `${out}/accueil-${key}-${width}.png`, fullPage: true });
        for (const s2 of schools) {
          const x = m[s2], e = final[s2];
          for (const [name, value] of [['prévu', e.expected], ['encaissé', e.paid], ['reste', e.remaining], ['dépenses', e.expenses], ['autres entrées', e.inflows]]) {
            ok(`${label} ${width} px — école ${s2} : ${name} ${formatCurrencyMoney(value / 100, x.currency)} affiché`, text.includes(money(x, value)));
          }
        }
        if (key === 'sub') ok(`${label} ${width} px — aucun montant de l'école B`, !text.includes(money(m.B, final.B.paid)) && !text.includes(money(m.B, final.B.expected)));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        ok(`${label} ${width} px — rien ne déborde`, overflow <= 0, `${overflow}px`);
        const all = firestoreBodies.join('\n');
        ok(`${label} ${width} px — l'écran lit les résumés (schoolSummaries)`, all.includes('schoolSummaries'));
        writeFileSync(`${out}/accueil-${key}-${width}-requetes.txt`, all.slice(0, 200000));
      } catch (error) {
        await page.screenshot({ path: `${out}/arret-${key}-${width}.png`, fullPage: true }).catch(() => {});
        throw error;
      } finally { await context.close(); }
    }
    // Écran du Super admin : aucun montant des écoles fictives.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(origin + '/login');
    await page.getByPlaceholder('email@ecole.com').fill(m.users.find((u) => u.key === 'super').email);
    await page.getByPlaceholder('Votre mot de passe').fill(password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.waitForTimeout(15000);
    await page.screenshot({ path: `${out}/super-admin-1440.png`, fullPage: true });
    const text = flat(await page.locator('body').innerText());
    const amounts = ['A', 'B'].flatMap((s2) => [final[s2].paid, final[s2].expected, final[s2].expenses, final[s2].inflows].map((v) => money(m[s2], v)));
    ok('Écran du Super admin : aucun montant des écoles fictives', amounts.every((a) => !text.includes(a)));
    await context.close();
  } finally { await browser.close(); }
}

/** Suite de l'essai après le changement de classe sans trop-perçu (le 1er passage a montré le rattachement). */
async function runCasesSuite(m, tokens) {
  const A = m.A, B = m.B;
  await waitFor('changement', m);
  const api = async (key, body) => {
    const response = await fetch(origin + '/api/manage-financial-transaction', { method: 'POST', headers: { Authorization: `Bearer ${tokens[key]}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ clientRequestId: `${m.tag}-${randomUUID().slice(0, 12)}`, ...body }) });
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { data = { brut: text.slice(0, 300) }; }
    return { status: response.status, data };
  };
  const must = async (name, key, body) => { const r = await api(key, body); ok(name, r.status === 200, `statut ${r.status} — ${JSON.stringify(r.data).slice(0, 400)}`); return r.data; };
  const pay = (name, studentId, feeTypeId, amount) => must(name, 'cashierA', { action: 'create-payment', schoolYearId: A.year, studentId, feeTypeId, amount, note: 'Versement fictif Lot A' });
  const version = async () => { const d = (await s.db.doc(`students/${A.students.chance}`).get()).data(); return d.updatedAt ?? d.createdAt ?? ''; };
  const move = async (name, className, refund) => must(name, 'cashierA', { action: 'change-student-class', schoolYearId: A.year, studentId: A.students.chance, className, section: 'Primaire', expectedUpdatedAt: await version(), ...(refund ? { refund } : {}) });
  await pay('Paiement : Chance, Minerval 120,00 $ (soldé à 300,00 $)', A.students.chance, A.fees.minerval, 120);
  await pay("Paiement : Chance, Frais d'examen 45,50 $ (soldé)", A.students.chance, A.fees.examen, 45.5);
  await waitFor('soldeChance', m);
  await move('Changement de classe : Chance repasse en 6ème Primaire (laboratoire dû)', '6ème Primaire');
  await pay('Paiement : Chance, Frais de laboratoire 80,00 $', A.students.chance, A.fees.labo, 80);
  await waitFor('laboChance', m);
  const refused = await api('cashierA', { action: 'change-student-class', schoolYearId: A.year, studentId: A.students.chance, className: '1ère Primaire', section: 'Primaire', expectedUpdatedAt: await version() });
  ok('Retour en 1ère sans confirmation : refusé, trop-perçu de 80,00 $ annoncé, rien modifié', refused.status === 409 && /80,00/.test(JSON.stringify(refused.data)), JSON.stringify(refused.data).slice(0, 300));
  await move('Retour en 1ère avec remboursement du trop-perçu 80,00 $ en espèces (REMBOURSER)', '1ère Primaire', { amount: 80, method: 'cash', confirmation: 'REMBOURSER' });
  const refundExpense = (await s.db.collection('expenses').where('schoolId', '==', A.school).get()).docs.map((d) => d.data()).find((e) => e.category === 'Remboursement élève');
  ok('Sortie de caisse « Remboursement élève » de 80,00 $ créée par le serveur', refundExpense?.amount === 80 && refundExpense?.currency === 'USD', JSON.stringify({ montant: refundExpense?.amount, recu: refundExpense?.receiptNumber }));
  await waitFor('remboursement', m);
  // 5. Suppressions (par l'administrateur de l'école).
  const payments = async (x, studentId) => (await s.db.collection('payments').where('schoolId', '==', x.school).get()).docs.map((d) => ({ ...d.data(), id: d.id })).filter((p) => p.studentId === studentId);
  const expenses = async (x, amount) => (await s.db.collection('expenses').where('schoolId', '==', x.school).get()).docs.map((d) => ({ ...d.data(), id: d.id })).filter((e) => e.amount === amount);
  const [dorcas] = await payments(A, A.students.dorcas), [heritier] = await payments(B, B.students.heritier);
  const [expA] = await expenses(A, 40), [expB] = await expenses(B, 7000);
  ok('Fiches à supprimer retrouvées (2 paiements, 2 dépenses)', dorcas?.amount === 50 && heritier?.amount === 10000 && !!expA && !!expB);
  const del = (name, key, action, transactionId) => must(name, key, { action, transactionId, reason: 'Erreur de saisie (essai fictif)' });
  await del('Suppression : paiement Dorcas 50,00 $', 'adminA', 'delete-payment', dorcas.id);
  await del('Suppression : dépense 40,00 $', 'adminA', 'delete-expense', expA.id);
  await del('Suppression : paiement Héritier 10 000,00 FC', 'adminB', 'delete-payment', heritier.id);
  await del('Suppression : dépense 7 000,00 FC', 'adminB', 'delete-expense', expB.id);
  await waitFor('suppressions', m);
}

/**
 * « Reste en caisse » (demande de Pacifique du 10/12) : argent réellement en caisse = tout l'argent entré − tout l'argent sorti.
 * École A ($), à la main : paiements reçus 120,25 + 30,10 + 45,50 + 150,00 + 80,00 + 100,00 + 120,00 + 45,50 + 80,00 = 771,35
 * (le paiement de 50,00 $ supprimé pour erreur de saisie ne compte pas) + autre entrée 60,00 = 831,35 entrés ;
 * sorties 25,75 + 80,00 (remboursement du trop-perçu) = 105,75 (la dépense de 40,00 $ supprimée ne compte pas) ; en caisse 725,60 $.
 * École B (FC) : 30 000,45 + 40 000,50 + 45 000,00 + 20 000,00 = 135 000,95 entrés ; 12 500,25 sortis ; en caisse 122 500,70 FC.
 * Lu à l'écran avec l'interrupteur du Lot A ALLUMÉ puis ÉTEINT (calcul actuel), comparé au solde de caisse du serveur.
 */
async function runCash(m, password) {
  const CASH = { A: 72560, B: 12250070 };
  const shots = process.env.ACADEA_CAPTURES_DIR || out;
  mkdirSync(shots, { recursive: true });
  for (const [label, x] of [['A', m.A], ['B', m.B]]) {
    const balance = await readCashBalance({ db: s.db, schoolId: x.school, schoolYearId: x.year, currency: x.currency, yearCurrency: x.currency });
    ok(`Solde de caisse du serveur, école ${label} = calcul à la main`, balance.availableCents === CASH[label],
      `entré ${formatCurrencyMoney(balance.receivedCents / 100, x.currency)}, sorti ${formatCurrencyMoney(balance.spentCents / 100, x.currency)}, en caisse ${formatCurrencyMoney(balance.availableCents / 100, x.currency)}`);
  }
  const flat = (text) => String(text).replace(/[\s  ]+/g, ' ').trim();
  const want = flat(formatCurrencyMoney(CASH.A / 100, 'USD'));
  const browser = await chromium.launch();
  const seen = [];
  try {
    for (const mode of ['allume', 'eteint']) {
      for (const x of [m.A, m.B]) await s.db.doc(`${SUMMARY_PATHS.school}/${x.school}__${x.year}`).update(mode === 'allume' ? { screens: true } : { screens: false });
      for (const [key, who] of [['adminA', 'ecole'], ['coordination', 'coordination']]) for (const width of [1440, 320]) {
        const context = await browser.newContext({ viewport: { width, height: width === 320 ? 740 : 900 } });
        const page = await context.newPage();
        const bodies = [];
        page.on('request', (request) => { if (request.url().includes('firestore.googleapis.com')) bodies.push(`${request.url()} ${request.postData() ?? ''}`); });
        try {
          // Réseau du PC instable : jusqu'à 3 tentatives de connexion (aucun montant n'est lu avant).
          for (let attempt = 1; ; attempt += 1) {
            try {
              await page.goto(origin + '/login', { timeout: 120000, waitUntil: 'domcontentloaded' });
              await page.getByPlaceholder('email@ecole.com').fill(m.users.find((u) => u.key === key).email);
              await page.getByPlaceholder('Votre mot de passe').fill(password);
              await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
              await page.getByRole('button', { name: 'Menu', exact: true }).last().waitFor({ timeout: 90000 });
              break;
            } catch (error) { if (attempt >= 3) throw error; console.log(`Connexion ${who} : nouvelle tentative (${attempt})`); }
          }
          if (who === 'coordination') {
            await page.getByTestId('coordination-dashboard-heading').waitFor({ timeout: 120000 });
            await page.getByTestId('coordination-dashboard-actions').locator('select').first().selectOption({ label: m.A.name });
          }
          const row = page.locator('dl > div').filter({ has: page.locator('dt', { hasText: /^Reste en caisse$/ }) }).first();
          let shown = '';
          for (let i = 0; i < 40; i += 1) {
            if (await row.count()) { shown = flat(await row.locator('dd').innerText()); if (shown === want) break; }
            await page.waitForTimeout(3000);
          }
          await row.scrollIntoViewIfNeeded().catch(() => {});
          const file = `${shots}/reste-en-caisse-${who}-interrupteur-${mode}-${width}.png`;
          await page.screenshot({ path: file, fullPage: false });
          await page.screenshot({ path: file.replace('.png', '-page.png'), fullPage: true });
          const name = `${who === 'ecole' ? "Accueil de l'école A" : 'Accueil Coordination (école A)'}, interrupteur ${mode === 'allume' ? 'ALLUMÉ' : 'ÉTEINT'}, ${width} px`;
          ok(`${name} : « Reste en caisse » = ${want}`, shown === want, `affiché « ${shown || 'introuvable'} »`);
          if (who === 'coordination') ok(`${name} : ${mode === 'allume' ? 'résumés lus' : 'calcul actuel (paiements relus)'}`, mode === 'allume' ? bodies.join(' ').includes('schoolSummaries') : bodies.join(' ').includes('payments'));
          seen.push({ ecran: who, interrupteur: mode, largeur: width, affiche: shown, capture: file });
        } catch (error) {
          await page.screenshot({ path: `${shots}/arret-${who}-${mode}-${width}.png`, fullPage: true }).catch(() => {});
          throw error;
        } finally { await context.close(); }
      }
    }
  } finally {
    await browser.close();
    writeFileSync(`${out}/caisse-releve.json`, JSON.stringify(seen, null, 2));
  }
  const values = new Set(seen.map((row) => row.affiche));
  ok('Même chiffre partout (école, Coordination, interrupteur allumé et éteint, 1440 et 320)', values.size === 1 && values.has(want), [...values].join(' | '));
}
