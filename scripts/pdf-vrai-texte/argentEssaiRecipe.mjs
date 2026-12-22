// Essai au centime des PDF d'ARGENT, depuis les VRAIS écrans de l'application, sur le SITE D'ESSAI uniquement.
//   node scripts/pdf-vrai-texte/argentEssaiRecipe.mjs preparer   coordination, 2 écoles (USD et CDF), élèves, frais, année passée (arriérés),
//                                                               paiements, dépenses, paie, prise en charge, répartition — tout FICTIF et étiqueté
//   node scripts/pdf-vrai-texte/argentEssaiRecipe.mjs pdf [noms] chaque PDF fabriqué depuis son écran ; montants de la page (= l'image)
//                                                               comparés au centime avec le texte du PDF
//   node scripts/pdf-vrai-texte/argentEssaiRecipe.mjs effacer    (toujours, même après un échec) efface tout et compte les restes
// Les comptes fictifs portent la marque d'essai « acadeaPdfVraiTexteEssai » (src/utils/pdfVectorTrial.ts) : sur la construction
// du site d'essai SEULEMENT, leurs PDF d'argent sortent en vrai texte. Mot de passe tiré au hasard, jamais écrit ni affiché.
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
// Facultatif : ACADEA_EXPECTED_APP_VERSION, ACADEA_PDF_ESSAI_SORTIE.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { guard, services, projectId } from '../socialFinanceStagingFixture.mjs';
import { purgeStagingFixture, fixtureLeftovers } from '../stagingFixturePurge.mjs';
import { studentSearchFields } from '../../src/utils/studentSearch.js';

const phase = process.argv[2];
const only = process.argv[3] ? new Set(process.argv[3].split(',')) : null;
if (!['preparer', 'pdf', 'effacer'].includes(phase)) throw Error('Usage : node scripts/pdf-vrai-texte/argentEssaiRecipe.mjs preparer|pdf|effacer [noms]');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const TRIAL_CLAIM = 'acadeaPdfVraiTexteEssai';
// Aperçu séparé possible (22/12/2026) : adresse d'un aperçu du projet acadea-staging ou localhost, jamais autre chose.
const origin = (process.env.ACADEA_PDF_ESSAI_ORIGINE || 'https://acadea-staging.vercel.app').replace(/\/$/, '');
if (!/^https:\/\/acadea-staging(-[a-z0-9]+-pacifique-gdms-projects)?\.vercel\.app$|^http:\/\/localhost:\d+$/.test(origin)) throw Error('Refusé : adresse autre que le site d\'essai, un aperçu acadea-staging ou localhost.');
const state = 'diagnostics/pdf-argent-staging';
const manifestPath = `${state}/manifeste.json`;
const out = process.env.ACADEA_PDF_ESSAI_SORTIE || state;
mkdirSync(state, { recursive: true });
mkdirSync(out, { recursive: true });
const results = [];
const ok = (name, condition, detail = '') => {
  if (!condition) throw Error(`ÉCHEC — ${name}${detail ? ` : ${detail}` : ''}`);
  results.push({ name, result: 'OK', ...(detail ? { detail } : {}) });
  console.log(`OK — ${name}${detail ? ` (${detail})` : ''}`);
};
const s = services();
try {
  if (phase === 'effacer') await effacer();
  else {
    const version = await (await fetch(origin + '/version.json')).json();
    console.log('Version en ligne sur le site d\'essai :', JSON.stringify(version));
    if (process.env.ACADEA_EXPECTED_APP_VERSION) ok('Version attendue', JSON.stringify(version).includes(process.env.ACADEA_EXPECTED_APP_VERSION), JSON.stringify(version));
    const home = await (await fetch(origin)).text();
    const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
    const bundle = await (await fetch(origin + asset)).text();
    ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging')
      && !bundle.includes('acadea-production.firebaseapp.com') && !/projectId\s*:\s*["']acadea-production["']/.test(bundle));
    ok('Réglage d\'essai présent dans cette construction du site d\'essai', bundle.includes(TRIAL_CLAIM));
    const apiKey = bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
    ok('Clé publique de connexion du site d\'essai', !!apiKey);
    if (phase === 'preparer') await preparer(apiKey);
    else await fabriquer(version);
  }
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify(results, null, 2));
} catch (error) {
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify([...results, { name: 'ARRÊT', result: String(error?.message ?? error) }], null, 2));
  console.error(String(error?.message ?? error).slice(0, 600));
  console.error('Arrêt. Lancez ensuite : node scripts/pdf-vrai-texte/argentEssaiRecipe.mjs effacer');
  process.exitCode = 1;
} finally {
  await s.close();
}

function manifest() {
  const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(m.projectId, 'acadea-staging');
  assert.match(m.tag, /^e2e-pdfargent-[a-f0-9]{32}$/);
  return m;
}

async function preparer(apiKey) {
  if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
  const tag = `e2e-pdfargent-${randomUUID().replaceAll('-', '')}`;
  const coordinationId = `${tag}-coordination`;
  const documents = [];
  const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  const schools = [
    { key: 'a', currency: 'USD', name: 'École fictive « Lumière » (USD)', fee1: 250.75, fee2: 80.5 },
    { key: 'b', currency: 'CDF', name: 'Complexe scolaire fictif N\'Djili (CDF)', fee1: 450000.5, fee2: 125000.25 },
  ].map((school) => ({ ...school, id: `${tag}-${school.key}`, year: `${tag}-${school.key}-year`, year0: `${tag}-${school.key}-year0`, klass: `${tag}-${school.key}-class`,
    fees: [`${tag}-${school.key}-minerval`, `${tag}-${school.key}-fonctionnement`], fee0: `${tag}-${school.key}-minerval0` }));
  const users = [];
  add('coordinations', coordinationId, { name: 'Coordination fictive « Lumière »', code: 'FICTIF', status: 'active', referenceSchoolYear: '2026-2027', principalCoordinatorUserId: `${tag}-coordination_admin` });
  users.push({ key: 'coordination_admin', role: 'coordination_admin', uid: `${tag}-coordination_admin`, email: `${tag}-coordination_admin@example.invalid`, schoolId: schools[0].id, coordinationId, name: 'Compte fictif Coordination' });
  const pupils = [];
  for (const school of schools) {
    add('schools', school.id, { name: school.name, status: 'active', active: true, currency: school.currency, activeSchoolYearId: school.year, activeCoordinationId: coordinationId, address: 'Avenue fictive n° 12, Gombe', phone: '', email: '', schoolOptions: [], schoolType: 'Mixte', educationLevels: ['CTEB'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
    add('coordinationSchools', `${coordinationId}__${school.id}`, { coordinationId, schoolId: school.id, active: true, addedAt: new Date().toISOString() });
    add('schoolYears', school.year, { schoolId: school.id, name: '2026-2027', status: 'active', currency: school.currency, startsAt: '2026-09-01', endsAt: '2099-07-31' });
    add('schoolYears', school.year0, { schoolId: school.id, name: '2025-2026', status: 'archived', currency: school.currency, startsAt: '2025-09-01', endsAt: '2026-07-01' });
    add('classes', school.klass, { schoolId: school.id, schoolYearId: school.year, name: '7ème CTEB', section: 'CTEB', active: true });
    add('feeTypes', school.fees[0], { schoolId: school.id, schoolYearId: school.year, name: 'Minerval annuel', amount: school.fee1 });
    add('feeTypes', school.fees[1], { schoolId: school.id, schoolYearId: school.year, name: 'Frais de fonctionnement', amount: school.fee2 });
    add('feeTypes', school.fee0, { schoolId: school.id, schoolYearId: school.year0, name: 'Minerval 2025-2026', amount: school.fee1 });
    [["N'Kulu", 'Mbaya', 'Grâce', 'F'], ['Mutombo', 'Kasongo', 'Élie', 'M'], ["D'Almeida", 'Lukusa', 'Zoé', 'F']].forEach(([nom, postnom, prenom, sexe], index) => {
      const matricule = `ARG-${school.key.toUpperCase()}-${index + 1}`;
      const base = { schoolId: school.id, nom, postnom, prenom, sexe, matricule, className: '7ème CTEB', section: 'CTEB', status: 'ACTIVE', birthDate: '2014-05-14' };
      const old = { ...base, schoolYearId: school.year0 };
      add('students', `${tag}-${school.key}-old${index}`, { ...old, ...studentSearchFields(old), status: 'ARCHIVED' });
      const current = { ...base, schoolYearId: school.year, classId: school.klass, importedFromStudentId: `${tag}-${school.key}-old${index}` };
      add('students', `${tag}-${school.key}-s${index}`, { ...current, ...studentSearchFields(current) });
      pupils.push({ school: school.key, id: `${tag}-${school.key}-s${index}`, old: `${tag}-${school.key}-old${index}` });
    });
    // Année passée : un versement partiel (arriérés = reste du minerval 2025-2026).
    add('payments', `${tag}-${school.key}-pay0`, { schoolId: school.id, schoolYearId: school.year0, studentId: `${tag}-${school.key}-old0`, feeTypeId: school.fee0, amount: school.currency === 'USD' ? 100.25 : 150000.75, currency: school.currency, paidAt: '2026-03-10', createdAt: '2026-03-10T08:00:00.000Z', note: 'Versement fictif 2025-2026' });
    for (const role of ['school_admin', 'cashier']) users.push({ key: `${school.key}-${role}`, role, uid: `${tag}-${school.key}-${role}`, email: `${tag}-${school.key}-${role}@example.invalid`, schoolId: school.id, name: `Compte fictif ${role === 'cashier' ? 'Caissier' : 'Administrateur'} ${school.currency}` });
    users.push({ key: `${school.key}-teacher`, role: 'teacher', uid: `${tag}-${school.key}-teacher`, email: `${tag}-${school.key}-teacher@example.invalid`, schoolId: school.id, name: school.key === 'a' ? 'Kabeya Ilunga Béatrice' : 'Tshibangu Mwamba Josué' });
  }
  for (const u of users) add('users', u.uid, { role: u.role, schoolId: u.schoolId, name: u.name, email: u.email, active: true, status: 'active', activeSchoolYearId: schools.find((school) => school.id === u.schoolId)?.year ?? '', phone: '+243 99 000 00 01', ...(u.coordinationId ? { coordinationId: u.coordinationId } : {}) });
  for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
  const m = { projectId, tag, coordinationId, schools, users: users.map(({ key, role, uid, email, schoolId }) => ({ key, role, uid, email, schoolId })), pupils, documents: documents.map((row) => row.path), createdAt: new Date().toISOString(), retired: false };
  writeFileSync(manifestPath, JSON.stringify(m, null, 2), { mode: 0o600 }); // plan écrit AVANT toute écriture
  for (const row of documents) await s.db.doc(row.path).create(row.data);
  const password = 'Ephemere-' + randomUUID() + randomUUID();
  for (const u of users) {
    await s.auth.createUser({ uid: u.uid, email: u.email, password });
    // Marque d'essai : posée ici, par l'outil d'administration, sur les comptes fictifs seulement.
    await s.auth.setCustomUserClaims(u.uid, { role: u.role, schoolId: u.schoolId, ...(u.coordinationId ? { coordinationId: u.coordinationId } : {}), [TRIAL_CLAIM]: true });
  }
  ok('Données fictives étiquetées créées', true, `${documents.length} documents, ${users.length} comptes`);

  const tokens = {};
  for (const u of users) {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password, returnSecureToken: true }) });
    assert.equal(response.status, 200, `Connexion ${u.key}`);
    tokens[u.key] = (await response.json()).idToken;
  }
  const api = async (key, body, path = '/api/manage-financial-transaction') => {
    const response = await fetch(origin + path, { method: 'POST', headers: { Authorization: `Bearer ${tokens[key]}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body.requestId ? body : { clientRequestId: `${tag}-${randomUUID().slice(0, 12)}`, ...body }) });
    const text = await response.text();
    if (response.status !== 200) throw Error(`${body.action} (${key}) : statut ${response.status} — ${text.slice(0, 240)}`);
    return JSON.parse(text);
  };
  for (const school of schools) {
    const k = school.key, usd = school.currency === 'USD';
    const pay = [[0, 0, usd ? 120.35 : 200000.45], [0, 1, usd ? 40.5 : 60000.5], [1, 0, usd ? 250.75 : 450000.5], [2, 0, usd ? 10.01 : 15000.01]];
    for (const [pupil, fee, amount] of pay) await api(`${k}-cashier`, { action: 'create-payment', schoolYearId: school.year, studentId: `${tag}-${k}-s${pupil}`, feeTypeId: school.fees[fee], amount, note: 'Versement fictif — essai PDF' });
    await api(`${k}-cashier`, { action: 'create-expense', schoolYearId: school.year, amount: usd ? 35.6 : 48500.75, category: 'Fournitures', description: 'Craie et cahiers — achat fictif', beneficiary: 'Fournisseur fictif', paymentMethod: 'Espèces' });
    for (const kind of ['salary', 'bonus', 'advance']) {
      await api(`${k}-cashier`, { action: 'create-personnel-payment', schoolYearId: school.year, beneficiaryId: `${tag}-${k}-teacher`, kind, periodMonth: 11, periodYear: 2026,
        paidAt: new Date().toISOString().slice(0, 10), amount: kind === 'salary' ? (usd ? 310.45 : 520000.5) : kind === 'bonus' ? (usd ? 25.5 : 40000.25) : (usd ? 50 : 80000),
        recoveries: [], deduction: kind === 'salary' ? (usd ? 12.3 : 15000.3) : 0, ...(kind === 'salary' ? { deductionReason: 'Retenue fictive' } : {}),
        cnss: kind === 'salary' ? (usd ? 5.05 : 7000.05) : 0, tax: kind === 'salary' ? (usd ? 3.1 : 4000.1) : 0, description: 'Paie fictive — essai PDF' });
    }
    await api(`${k}-school_admin`, { action: 'save-social-support', schoolYearId: school.year, studentId: `${tag}-${k}-s1`, reason: 'social', nature: 'percent', personnelId: '', observation: 'Décision fictive', lines: [{ feeTypeId: school.fees[1], value: 50 }] /* frais de fonctionnement : Mutombo a déjà tout payé le minerval */ });
  }
  ok('Paiements, dépenses, paie (salaire, prime, avance) et prise en charge enregistrés par l\'API du site', true);
  // Répartition des frais (école USD) : configuration publiée, comme un administrateur.
  const rubrics = Array.from({ length: 4 }, (_, i) => ({ id: (i + 1).toString(16).padStart(32, '0'), name: ['Salaires', 'Fonctionnement', 'Bâtiment', 'Épargne'][i], mode: 'percent', basisPoints: 2500 }));
  const allocation = (action, body) => api('a-school_admin', { action: `fee-allocation.${action}`, requestId: `${tag}-${randomUUID().slice(0, 12)}`, ...body }, '/api/manage-financial-transaction');
  try {
    await allocation('save-draft', { feeTypeId: schools[0].fees[0], expectedRevision: 0, rubrics });
    const prepared = await allocation('prepare-version', { feeTypeId: schools[0].fees[0], expectedRevision: 1 });
    await allocation('publish-configuration', { versionId: prepared.version.id });
    ok('Répartition des frais publiée (école USD)', true);
  } catch (error) {
    results.push({ name: 'Répartition des frais', result: 'NON PRÉPARÉE', detail: String(error.message).slice(0, 240) });
    console.log(`À VOIR — Répartition des frais non préparée : ${String(error.message).slice(0, 240)}`);
  }
}

async function effacer() {
  if (!existsSync(manifestPath)) { console.log('Aucun manifeste : rien à effacer.'); return; }
  const m = manifest();
  if (m.retired) { console.log('Déjà effacé.'); return; }
  const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: m.schools.map((school) => school.id) });
  // Documents hors école (coordination, liens) : effacés seulement s'ils portent la marque exacte.
  let extra = 0;
  for (const path of m.documents) {
    const snapshot = await s.db.doc(path).get();
    if (!snapshot.exists) continue;
    if (snapshot.data().fixtureId !== m.tag) throw Error(`Document étranger : nettoyage refusé (${path}).`);
    await snapshot.ref.delete();
    extra += 1;
  }
  const leftovers = await fixtureLeftovers(s.db, m.tag, m.schools.map((school) => school.id));
  const remaining = [];
  for (const path of m.documents) if ((await s.db.doc(path).get()).exists) remaining.push(path);
  const accounts = [];
  for (const u of m.users) { try { await s.auth.getUser(u.uid); accounts.push(u.uid); } catch (error) { if (error.code !== 'auth/user-not-found') throw error; } }
  ok('Effacement complet : aucun document restant', leftovers.length === 0 && remaining.length === 0, [...leftovers, ...remaining].join(', ') || `${report.documents + extra} documents effacés`);
  ok('Effacement complet : aucun compte restant', accounts.length === 0, `${report.accounts} comptes effacés`);
  writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report: { ...report, extra }, closedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  console.log('Bilan :', JSON.stringify({ documentsCrees: m.documents.length, documentsEffaces: report.documents + extra, comptesCrees: m.users.length, comptesEffaces: report.accounts }));
}

function space(text) { return String(text).replace(/[\u00a0\u202f\u2007\u2009\s]+/g, ' ').trim(); }
/** Montants écrits (« 1 250,50 $ », « 82 500,00 FC », « USD 12,00 », négatifs compris), dans l'ordre. */
function amounts(text) {
  return [...space(text).matchAll(/-?\d{1,3}(?: \d{3})*,\d{2} ?(?:\$|FC|USD|CDF)/g)].map((match) => match[0].replace(/ (\$|FC|USD|CDF)$/, ' $1'));
}

async function inspect(bytes, name) {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/' });
  const pdf = await task.promise;
  let text = '', images = 0;
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      text += content.items.map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join('') + '\n';
      const ops = await page.getOperatorList();
      images += ops.fnArray.filter((fn) => fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject).length;
      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, canvas }).promise;
      writeFileSync(`${out}/${name}-page-${number}.png`, canvas.toBuffer('image/png'));
    }
    writeFileSync(`${out}/${name}.txt`, text);
    return { pages: pdf.numPages, text, images };
  } finally { await task.destroy(); }
}

async function fabriquer(version) {
  const m = manifest();
  ok('Essai préparé et non effacé', !m.retired);
  const password = 'Ephemere-' + randomUUID() + randomUUID();
  for (const u of m.users) await s.auth.updateUser(u.uid, { password });
  const browser = await chromium.launch();
  const table = [];
  const sessions = {};
  const session = async (key) => {
    if (sessions[key]) return sessions[key];
    const account = m.users.find((u) => u.key === key);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__pdfBytes = null; window.__pdfPage = null;
      const original = URL.createObjectURL;
      URL.createObjectURL = function (blob) {
        if (blob instanceof Blob && blob.type === 'application/pdf') void blob.arrayBuffer().then((buffer) => {
          let binary = '';
          const bytes = new Uint8Array(buffer);
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          window.__pdfBytes = btoa(binary);
        });
        return original(blob);
      };
      // Texte de la page envoyée au moteur PDF : c'est elle que l'ancien moteur photographie.
      new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && node.classList.contains('acadea-pdf')) setTimeout(() => { window.__pdfPage = node.innerText; }, 0);
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(origin + '/login');
    await page.getByPlaceholder('email@ecole.com').fill(account.email);
    await page.getByPlaceholder('Votre mot de passe').fill(password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.getByRole('button', { name: 'Menu', exact: true }).last().waitFor({ timeout: 120000 });
    sessions[key] = { context, page };
    return sessions[key];
  };
  const home = async (page) => { await page.goto(origin + '/'); await page.getByRole('button', { name: 'Menu', exact: true }).last().waitFor({ timeout: 120000 }); };
  const nav = (page, label) => page.getByRole('button', { name: label, exact: true }).last().click();
  const menuTool = async (page, title) => {
    await nav(page, 'Menu');
    const search = page.getByRole('searchbox', { name: 'Rechercher un outil' });
    await search.waitFor({ timeout: 30000 });
    await search.fill(title);
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: new RegExp(title) }).first().click();
  };
  // Filtre « Montant payé » : liste déroulante (bouton), puis « Arriérés ≥ » sans seuil = tous les arriérés.
  const chooseArrears = async (page, label = /^Arriérés ≥$/) => {
    await page.getByRole('button', { name: 'Montant payé', exact: true }).first().click();
    await page.getByRole('group', { name: 'Critères de montant payé' }).getByRole('button', { name: label }).first().click();
    await page.waitForTimeout(3000);
  };
  const pdfButton = (page) => page.locator('.pdf-export-button:visible, button:visible:has-text("PDF")').last();

  const run = async (name, label, key, open, { switched = false } = {}) => {
    if (only && !only.has(name)) return;
    const { page, context } = await session(key);
    try {
      await home(page);
      await page.evaluate(() => { window.__pdfBytes = null; window.__pdfPage = null; });
      await open(page);
      await page.waitForFunction(() => !!window.__pdfBytes && window.__pdfPage !== null, null, { timeout: 120000 });
      const bytes = Buffer.from(await page.evaluate(() => window.__pdfBytes), 'base64');
      const pageText = await page.evaluate(() => window.__pdfPage);
      writeFileSync(`${out}/${name}.pdf`, bytes);
      writeFileSync(`${out}/${name}-page-html.txt`, pageText);
      const info = await inspect(bytes, name);
      const before = amounts(pageText), after = amounts(info.text);
      const identical = before.length > 0 && JSON.stringify(before) === JSON.stringify(after);
      const currencies = [...new Set(before.map((value) => (/\$|USD/.test(value) ? 'USD' : 'CDF')))].join(' + ');
      table.push({ name, label, switched, currencies, before, after, identical, pages: info.pages, images: info.images, letters: info.text.replace(/\s/g, '').length });
      console.log(`${identical ? 'OK ' : 'ÉCHEC'} — ${label} : ${before.length} montants page, ${after.length} montants PDF (${currencies || 'aucune devise'})`);
    } catch (error) {
      await page.screenshot({ path: `${out}/${name}-arret.png`, fullPage: true }).catch(() => {});
      table.push({ name, label, switched, error: String(error.message).split('\n')[0].slice(0, 300) });
      console.log(`À VOIR — ${label} : ${String(error.message).split('\n')[0].slice(0, 200)}`);
    } finally {
      if (await page.locator('[data-pdf-close]').count()) await page.locator('[data-pdf-close]').first().click().catch(() => {});
      for (const other of context.pages()) if (other !== page) await other.close();
    }
  };

  try {
    for (const k of ['a', 'b']) {
      const admin = `${k}-school_admin`;
      await run(`${k}-tableau-de-bord-ecole`, 'Tableau de bord de l\'école', admin, async (page) => { await nav(page, 'Accueil'); await pdfButton(page).click(); }, { switched: true });
      await run(`${k}-controle-paiements`, 'Contrôle des paiements', admin, async (page) => { await nav(page, 'Contrôle'); await page.getByText("N'Kulu", { exact: false }).first().waitFor({ timeout: 60000 }); await pdfButton(page).click(); });
      await run(`${k}-rapport-arrieres`, 'Rapport d\'arriérés (école)', admin, async (page) => {
        await nav(page, 'Contrôle');
        await chooseArrears(page);
        await pdfButton(page).click();
      });
      await run(`${k}-historique-individuel`, 'Historique individuel des paiements', admin, async (page) => {
        await nav(page, 'Contrôle');
        await page.getByRole('button', { name: /N'Kulu/ }).first().click();
        await page.getByRole('button', { name: 'PDF', exact: true }).last().click();
      });
      await run(`${k}-recu-paiement`, 'Reçu de paiement', admin, async (page) => {
        await nav(page, 'Contrôle');
        await page.getByRole('button', { name: 'Historique', exact: true }).first().click();
        await page.locator('button[title="Voir le reçu PDF"]').first().click();
      }, { switched: true });
      await run(`${k}-justificatif-depense`, 'Justificatif de dépense', admin, async (page) => {
        await nav(page, 'Contrôle');
        await page.getByRole('button', { name: 'Historique', exact: true }).first().click();
        const select = page.getByLabel("Type d'historique");
        await select.selectOption({ label: (await select.locator('option', { hasText: /dépenses/i }).first().innerText()).trim() });
        await page.waitForTimeout(2000);
        await page.locator('button[title="Télécharger le justificatif PDF"]').first().click();
      }, { switched: true });
      await run(`${k}-bulletin-paie`, 'Bulletin de paie', admin, async (page) => {
        await menuTool(page, 'Personnels');
        await page.getByRole('button', { name: k === 'a' ? /Kabeya Ilunga Béatrice/ : /Tshibangu Mwamba Josué/ }).first().click();
        await page.getByRole('button', { name: /Paiements du personnel — justificatifs/ }).click();
        await page.getByRole('button', { name: 'Télécharger le bulletin' }).first().click();
      }, { switched: true });
      await run(`${k}-justificatif-avance`, 'Justificatif d\'avance', admin, async (page) => {
        await menuTool(page, 'Personnels');
        await page.getByRole('button', { name: k === 'a' ? /Kabeya Ilunga Béatrice/ : /Tshibangu Mwamba Josué/ }).first().click();
        await page.getByRole('button', { name: /Paiements du personnel — justificatifs/ }).click();
        await page.getByRole('button', { name: 'Télécharger le justificatif' }).first().click();
      }, { switched: true });
      await run(`${k}-rapport-financier`, 'Rapport financier', admin, async (page) => { await menuTool(page, 'Rapport'); await page.waitForTimeout(1500); await pdfButton(page).click(); }, { switched: true });
      await run(`${k}-prises-en-charge`, 'Prises en charge (paysage)', admin, async (page) => { await menuTool(page, 'Cas sociaux'); await page.getByText("Mutombo", { exact: false }).first().waitFor({ timeout: 60000 }); await page.getByRole('button', { name: 'PDF', exact: true }).click(); });
      await run(`${k}-prises-en-charge-historique`, 'Prises en charge — historique', admin, async (page) => {
        await menuTool(page, 'Cas sociaux');
        await page.getByRole('button', { name: 'Bénéficiaires', exact: true }).waitFor({ timeout: 60000 });
        await page.getByRole('button', { name: 'Nouveau', exact: true }).locator('xpath=following-sibling::button[1]').click();
        await page.getByText("Mutombo", { exact: false }).first().waitFor({ timeout: 60000 });
        await page.getByRole('button', { name: 'PDF', exact: true }).click();
      });
      if (k === 'a' && process.env.ACADEA_PDF_ESSAI_REPARTITION === '1') await run('a-repartition-frais', 'Répartition des frais', admin, async (page) => { await menuTool(page, 'Répartition des frais'); await page.waitForTimeout(2000); await page.getByRole('button', { name: /PDF/ }).first().click(); });
    }
    const coord = 'coordination_admin';
    await run('coord-tableau-de-bord', 'Tableau de bord de la coordination', coord, async (page) => { await nav(page, 'Accueil'); await pdfButton(page).click(); }, { switched: true });
    await run('coord-controle', 'Contrôle (coordination)', coord, async (page) => { await nav(page, 'Contrôle'); await page.waitForTimeout(3000); await pdfButton(page).click(); });
    for (const [value, label] of [['payments', 'paiements'], ['expenses', 'dépenses'], ['payroll', 'salaire / prime']]) {
      await run(`coord-historique-${value}`, `Historique du contrôle (coordination) — ${label}`, coord, async (page) => {
        await nav(page, 'Contrôle');
        await page.getByRole('button', { name: 'Historique', exact: true }).first().click();
        await page.getByLabel("Type d'historique").selectOption(value);
        await page.waitForTimeout(3000);
        await pdfButton(page).click();
      });
    }
    // Coordination : un rapport d'arriérés par école (USD puis CDF), comme le propose l'écran.
    for (const [suffix, school] of [['usd', /^Arriérés — École fictive .* ≥$/], ['cdf', /^Arriérés — Complexe scolaire fictif .* ≥$/]]) {
      await run(`coord-arrieres-${suffix}`, `Rapport d'arriérés (coordination, ${suffix.toUpperCase()})`, coord, async (page) => {
        await nav(page, 'Contrôle');
        await page.waitForTimeout(3000);
        await chooseArrears(page, school);
        await pdfButton(page).click();
      });
    }
    await run('coord-fiche-financiere', 'Fiche financière individuelle (coordination)', coord, async (page) => {
      await nav(page, 'Contrôle');
      await page.getByRole('button', { name: /N'Kulu/ }).first().click();
      await pdfButton(page).click();
    });
    for (const [kind, title] of [['fees', 'Types de frais'], ['finance', 'Rapport financier']]) {
      await run(`coord-menu-${kind}`, `Menu Coordination — ${title}`, coord, async (page) => { await menuTool(page, title); await page.waitForTimeout(2000); await pdfButton(page).click(); });
    }
  } finally {
    await browser.close();
  }
  writeFileSync(`${out}/argent-resultats.json`, JSON.stringify({ version, table }, null, 2));
  const lines = ['# PDF d\'argent — montants avant / après (vrai écran de l\'application, site d\'essai)', '',
    `Version : ${version.appVersion} (${version.version}). « Avant » = montants de la page envoyée au moteur (ce que montre l'image). « Après » = montants lus dans le texte du PDF.`, '',
    '| PDF | Vrai écran | Devises | Montants avant | Montants après | Identiques au centime |', '|---|---|---|---|---|---|',
    ...table.map((row) => row.error ? `| ${row.label} (${row.name}) | — | — | — | — | À VOIR : ${row.error.replace(/\|/g, '/')} |`
      : `| ${row.label} (${row.name}) | vrai écran de l'application, site d'essai | ${row.currencies} | ${row.before.length} | ${row.after.length} | ${row.identical ? 'OUI' : 'NON'} |`),
    '| Répartition des frais (FeeAllocationDrawer) | PAS ESSAYÉ : le site d\'essai refuse la répartition pour une école fictive (« Fixture hors environnement de recette ») et la publication est encore bloquée pour tous | — | — | — | — |',
    '| Paiements / Dépenses — Coordination (coordinationFinancialExports) | EXCLU : aucun écran n\'ouvre ce PDF ; déjà essayé avec son vrai code en local (10/10 et 6/6 identiques), accord de la session mère | USD + CDF | — | — | — |',
    '', '## Détail', ...table.filter((row) => !row.error).flatMap((row) => ['', `### ${row.label} (${row.name})`, '', '| Avant (page) | Après (texte du PDF) | Même valeur |', '|---|---|---|',
      ...Array.from({ length: Math.max(row.before.length, row.after.length) }, (_, i) => `| ${row.before[i] ?? '—'} | ${row.after[i] ?? '—'} | ${row.before[i] === row.after[i] ? 'oui' : 'NON'} |`)])];
  writeFileSync(`${out}/montants-avant-apres-site-essai.md`, lines.join('\n'));
  const failures = table.filter((row) => row.error || !row.identical);
  console.log(`\n${table.length - failures.length} PDF identiques au centime sur ${table.length}.`);
  if (failures.length) process.exitCode = 1;
}
