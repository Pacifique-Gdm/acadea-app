// Essai « PDF en vrai texte » sur le SITE D'ESSAI uniquement (acadea-staging), même méthode que casSociauxStagingRecipe.mjs :
//   node scripts/pdf-vrai-texte/siteEssaiRecipe.mjs preparer   école, élèves, horaire publié, comptes et un paiement FICTIFS, étiquetés
//   node scripts/pdf-vrai-texte/siteEssaiRecipe.mjs pdf        connexion, fabrication des PDF dans l'application, texte et accents vérifiés
//   node scripts/pdf-vrai-texte/siteEssaiRecipe.mjs effacer    (toujours, même après un échec) efface tout et compte les restes
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
// Facultatif : ACADEA_EXPECTED_APP_VERSION, ACADEA_PDF_ESSAI_SORTIE (dossier des captures).
// Le mot de passe des comptes fictifs est tiré au hasard, gardé en mémoire : jamais écrit ni affiché. Aucun jeton n'est affiché.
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
if (!['preparer', 'pdf', 'effacer'].includes(phase)) throw Error('Usage : node scripts/pdf-vrai-texte/siteEssaiRecipe.mjs preparer|pdf|effacer');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const origin = 'https://acadea-staging.vercel.app';
const state = 'diagnostics/pdf-vrai-texte-staging';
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
let lastPage = null;
try {
  if (phase === 'effacer') await effacer();
  else {
    const versionResponse = await fetch(origin + '/version.json');
    ok('version.json joignable', versionResponse.ok, `statut ${versionResponse.status}`);
    const version = await versionResponse.json();
    console.log('Version en ligne sur le site d\'essai :', JSON.stringify(version));
    if (process.env.ACADEA_EXPECTED_APP_VERSION) ok('Version attendue', JSON.stringify(version).includes(process.env.ACADEA_EXPECTED_APP_VERSION), JSON.stringify(version));
    const home = await (await fetch(origin)).text();
    const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
    ok('Programme du site trouvé', !!asset);
    const bundle = await (await fetch(origin + asset)).text();
    ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging')
      && !bundle.includes('acadea-production.firebaseapp.com') && !/projectId\s*:\s*["']acadea-production["']/.test(bundle));
    const apiKey = bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
    ok('Clé publique de connexion du site d\'essai', !!apiKey);
    if (phase === 'preparer') await preparer(apiKey);
    else await fabriquerPdf(version);
  }
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify(results, null, 2));
  console.log(`\n${results.length} vérifications réussies (${phase}).`);
} catch (error) {
  if (lastPage) await lastPage.screenshot({ path: `${out}/${phase}-arret.png`, fullPage: true }).catch(() => {});
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify([...results, { name: 'ARRÊT', result: String(error?.message ?? error) }], null, 2));
  console.error(String(error?.message ?? error).slice(0, 600));
  console.error('Arrêt. Lancez ensuite : node scripts/pdf-vrai-texte/siteEssaiRecipe.mjs effacer');
  process.exitCode = 1;
} finally {
  await s.close();
}

function manifest() {
  const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(m.projectId, 'acadea-staging');
  assert.match(m.tag, /^e2e-pdftexte-[a-f0-9]{32}$/);
  return m;
}

async function preparer(apiKey) {
  if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
  const tag = `e2e-pdftexte-${randomUUID().replaceAll('-', '')}`;
  const school = `${tag}-a`, year = `${tag}-year`, klass = `${tag}-class`, fee = `${tag}-minerval`, tt = `${tag}-tt`, teacher = `${tag}-teacher`;
  const users = [
    { key: 'admin', role: 'school_admin', name: 'Compte fictif Administrateur' },
    { key: 'cashier', role: 'cashier', name: 'Compte fictif Caissier' },
    { key: 'teacher', role: 'teacher', name: 'Kabeya Ilunga Béatrice' },
  ].map((u) => ({ ...u, uid: `${tag}-${u.key}`, email: `${tag}-${u.key}@example.invalid` }));
  const students = [
    { key: 'nkulu', nom: "N'Kulu", postnom: 'Mbaya', prenom: 'Grâce', sexe: 'F' },
    { key: 'mutombo', nom: 'Mutombo', postnom: 'Kasongo', prenom: 'Élie', sexe: 'M' },
    { key: 'dalmeida', nom: "D'Almeida", postnom: 'Lukusa', prenom: 'Zoé', sexe: 'F' },
  ].map((row, index) => ({ ...row, id: `${tag}-${row.key}`, matricule: `PDF-${String(index + 1).padStart(4, '0')}` }));
  const documents = [];
  const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  add('schools', school, { name: 'École fictive « Lumière » — essai PDF', status: 'active', active: true, currency: 'CDF', activeSchoolYearId: year, address: 'Avenue fictive n° 12, Gombe', phone: '', email: '', schoolOptions: [], schoolType: 'Mixte', educationLevels: ['CTEB'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', year, { schoolId: school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  add('classes', klass, { schoolId: school, schoolYearId: year, name: '7ème CTEB', section: 'CTEB', active: true });
  for (const st of students) {
    const row = { schoolId: school, schoolYearId: year, classId: klass, nom: st.nom, postnom: st.postnom, prenom: st.prenom, matricule: st.matricule, className: '7ème CTEB', section: 'CTEB', status: 'ACTIVE', sexe: st.sexe, birthDate: '2014-05-14' };
    add('students', st.id, { ...row, ...studentSearchFields(row) }); // champs de recherche et de tri, comme l'application
  }
  add('feeTypes', fee, { schoolId: school, schoolYearId: year, name: 'Minerval annuel', amount: 150000 });
  for (const u of users) add('users', u.uid, { role: u.role, schoolId: school, name: u.name, email: u.email, active: true, status: 'active', activeSchoolYearId: year, phone: '+243 99 000 00 01' });
  // Horaire publié (lecture seule) : deux périodes, deux matières accentuées, un enseignant.
  add('schedulePeriods', `${tag}-p1`, { schoolId: school, schoolYearId: year, label: 'Première période', startTime: '08:00', endTime: '08:50' });
  add('schedulePeriods', `${tag}-p2`, { schoolId: school, schoolYearId: year, label: 'Deuxième période', startTime: '08:50', endTime: '09:40' });
  add('subjects', `${tag}-math`, { schoolId: school, schoolYearId: year, name: 'Mathématiques' });
  add('subjects', `${tag}-fr`, { schoolId: school, schoolYearId: year, name: 'Français — expression écrite' });
  add('teachers', teacher, { schoolId: school, schoolYearId: year, userId: `${tag}-teacher`, firstName: 'Béatrice', lastName: 'Kabeya Ilunga', status: 'active' });
  add('timetables', tt, { schoolId: school, schoolYearId: year, status: 'PUBLISHED', activePublished: true, version: 1, name: 'Horaire fictif' });
  const slots = [['monday', 'p1', 'math'], ['monday', 'p2', 'fr'], ['tuesday', 'p1', 'fr'], ['wednesday', 'p2', 'math']];
  slots.forEach(([day, period, subject], index) => add('timetableEntries', `${tag}-e${index}`, { schoolId: school, schoolYearId: year, scheduleId: tt, dayOfWeek: day, periodId: `${tag}-${period}`, classId: klass, subjectId: `${tag}-${subject}`, teacherId: teacher }));
  for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
  const m = { projectId, tag, school, year, fee, users: users.map(({ key, role, uid, email }) => ({ key, role, uid, email })), students: students.map(({ id, key }) => ({ id, key })), documents: documents.map((row) => row.path), createdAt: new Date().toISOString(), retired: false };
  writeFileSync(manifestPath, JSON.stringify(m, null, 2), { mode: 0o600 }); // plan écrit AVANT toute écriture
  for (const row of documents) await s.db.doc(row.path).create(row.data);
  const password = 'Ephemere-' + randomUUID() + randomUUID();
  for (const u of users) {
    await s.auth.createUser({ uid: u.uid, email: u.email, password });
    await s.auth.setCustomUserClaims(u.uid, { role: u.role, schoolId: school });
  }
  ok('Données fictives étiquetées créées', true, `${documents.length} documents, ${users.length} comptes`);
  // Un paiement fictif par l'API du site, comme un caissier (pour le reçu).
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: users[1].email, password, returnSecureToken: true }) });
  ok('Connexion du caissier fictif', response.status === 200, `statut ${response.status}`);
  const { idToken } = await response.json();
  const pay = await fetch(origin + '/api/manage-financial-transaction', { method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create-payment', schoolYearId: year, studentId: students[0].id, feeTypeId: fee, amount: 40000.5, note: 'Versement fictif — essai PDF', clientRequestId: `${tag}-pay-1` }) });
  const text = await pay.text();
  ok('Paiement fictif de 40 000,50 FC enregistré', pay.status === 200, pay.status === 200 ? '' : `statut ${pay.status} — ${text.slice(0, 200)}`);
}

async function effacer() {
  if (!existsSync(manifestPath)) { console.log('Aucun manifeste : rien à effacer.'); return; }
  const m = manifest();
  if (m.retired) { console.log('Déjà effacé.'); return; }
  const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: [m.school] });
  const leftovers = await fixtureLeftovers(s.db, m.tag, [m.school]);
  const remainingPaths = [];
  for (const path of [...m.documents, `schools/${m.school}`]) if ((await s.db.doc(path).get()).exists) remainingPaths.push(path);
  const remainingAccounts = [];
  for (const u of m.users) { try { await s.auth.getUser(u.uid); remainingAccounts.push(u.uid); } catch (error) { if (error.code !== 'auth/user-not-found') throw error; } }
  ok('Effacement complet : aucun document restant', leftovers.length === 0 && remainingPaths.length === 0, [...leftovers, ...remainingPaths].join(', ') || `${report.documents} documents effacés`);
  ok('Effacement complet : aucun compte restant', remainingAccounts.length === 0, `${report.accounts} comptes effacés`);
  writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report, closedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  console.log('Bilan :', JSON.stringify({ documentsCrees: m.documents.length, documentsEffaces: report.documents, comptesCrees: m.users.length, comptesEffaces: report.accounts }));
}

async function inspect(bytes, name) {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/' });
  const pdf = await task.promise;
  let text = '', images = 0;
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      text += `\n===== Page ${number} =====\n` + content.items.map((item) => item.str + (item.hasEOL ? '\n' : '')).join('');
      const ops = await page.getOperatorList();
      images += ops.fnArray.filter((fn) => fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject).length;
      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, canvas }).promise;
      writeFileSync(`${out}/${name}-page-${number}.png`, canvas.toBuffer('image/png'));
    }
    writeFileSync(`${out}/${name}.txt`, text);
    return { pages: pdf.numPages, text, letters: text.replace(/\s|=+ Page \d+ =+/g, '').length, images };
  } finally { await task.destroy(); }
}

async function fabriquerPdf(version) {
  const m = manifest();
  ok('Essai préparé et non effacé', !m.retired);
  const password = 'Ephemere-' + randomUUID() + randomUUID();
  for (const u of m.users) await s.auth.updateUser(u.uid, { password });
  const admin = m.users.find((u) => u.role === 'school_admin');
  const browser = await chromium.launch();
  const resume = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    lastPage = page;
    await page.addInitScript(() => {
      window.__pdfBytes = null;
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
    });
    await page.goto(origin + '/login');
    await page.getByPlaceholder('email@ecole.com').fill(admin.email);
    await page.getByPlaceholder('Votre mot de passe').fill(password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.getByRole('button', { name: 'Menu', exact: true }).last().waitFor({ timeout: 120000 });
    ok('Connexion de l\'administrateur fictif', true);

    const capture = async (name, label, open, expected, money = false) => {
      await page.evaluate(() => { window.__pdfBytes = null; });
      await open();
      await page.waitForFunction(() => !!window.__pdfBytes, null, { timeout: 120000 });
      const bytes = Buffer.from(await page.evaluate(() => window.__pdfBytes), 'base64');
      ok(`${label} : vrai fichier PDF`, bytes.subarray(0, 5).toString() === '%PDF-');
      writeFileSync(`${out}/${name}.pdf`, bytes);
      const info = await inspect(bytes, name);
      if (money) ok(`${label} : PDF d'argent resté en image (aucun texte)`, info.letters < 40 && info.images > 0, `${info.letters} lettres, ${info.images} images`);
      else {
        ok(`${label} : texte extractible`, info.letters > 100, `${info.letters} lettres, ${info.pages} page(s)`);
        const flat = info.text.replace(/\s+/g, ' ');
        for (const word of expected) ok(`${label} : « ${word} » écrit correctement`, flat.includes(word));
        ok(`${label} : aucun double échappement (&#039; &amp;)`, !/&#0?39;|&amp;|&quot;/.test(flat));
      }
      resume.push({ pdf: label, pages: info.pages, lettres: info.letters, images: info.images, octets: bytes.length });
      if (await page.locator('[data-pdf-close]').count()) await page.locator('[data-pdf-close]').first().click();
      for (const other of context.pages()) if (other !== page) await other.close();
      await page.waitForTimeout(800);
    };
    const nav = (label) => page.getByRole('button', { name: label, exact: true }).last().click();
    const openMenuTool = async (title) => {
      await nav('Menu');
      const search = page.getByRole('searchbox', { name: 'Rechercher un outil' });
      await search.waitFor({ timeout: 30000 });
      await search.fill(title);
      await page.waitForTimeout(600);
      await page.getByRole('button', { name: new RegExp(title) }).first().click();
    };

    await capture('liste-eleves', 'Liste des élèves', async () => {
      await nav('Élèves');
      await page.getByText("N'Kulu", { exact: false }).first().waitFor({ timeout: 60000 });
      await page.getByRole('button', { name: /^PDF$/ }).first().click();
    }, ["N'Kulu", 'Grâce', 'Élie', "D'Almeida", 'Zoé', '7ème CTEB', 'Généré par Acadéa']);

    await capture('horaire-publie', 'Horaire publié', async () => {
      await openMenuTool('Horaire publié');
      await page.getByText('Mathématiques').first().waitFor({ timeout: 60000 });
      await page.getByRole('button', { name: /PDF/ }).last().click();
    }, ['Mathématiques', 'Français — expression écrite', 'Première période', 'Kabeya Ilunga Béatrice']);

    await capture('fiche-personnel', 'Fiche du personnel', async () => {
      await openMenuTool('Personnels');
      await page.getByRole('button', { name: /Kabeya Ilunga Béatrice/ }).first().click();
      await page.getByRole('button', { name: 'Imprimer', exact: true }).last().click();
    }, ['Kabeya Ilunga Béatrice', 'IDENTIFICATION']);

    await page.goto(origin + '/');
    await page.getByRole('button', { name: 'Menu', exact: true }).last().waitFor({ timeout: 120000 });
    await capture('recu-paiement', 'Reçu de paiement', async () => {
      await nav('Contrôle');
      await page.getByRole('button', { name: 'Historique', exact: true }).first().click();
      const receipt = page.locator('button[title="Voir le reçu PDF"]').first();
      await receipt.waitFor({ timeout: 60000 });
      await receipt.click();
    }, [], true);

    writeFileSync(`${out}/resume.json`, JSON.stringify({ version, pdf: resume }, null, 2));
    console.log(JSON.stringify(resume));
    await context.close();
  } catch (error) {
    if (lastPage) await lastPage.screenshot({ path: `${out}/pdf-arret.png`, fullPage: true }).catch(() => {});
    lastPage = null;
    throw error;
  } finally {
    await browser.close();
  }
}
