// Essai « Cas sociaux » sur le SITE D'ESSAI uniquement (acadea-staging), en trois temps :
//   1) node scripts/casSociauxStagingRecipe.mjs avant   (alias staging sur la 1.46.4)
//      crée des données fictives étiquetées et d'anciennes prises en charge par l'API 1.46.4,
//      relève les montants (base, écran, PDF) et prend les captures « avant ».
//   2) node scripts/casSociauxStagingRecipe.mjs apres   (alias staging sur la nouvelle version)
//      vérifie au centime que rien n'a bougé (base, écran, PDF), essaie « Indiquer le responsable »,
//      la coupure réseau, et prend les captures téléphone 320 et ordinateur 1440.
//   3) node scripts/casSociauxStagingRecipe.mjs effacer  (toujours, même après un échec)
// Variables obligatoires : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging
// ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token). Facultatif : ACADEA_EXPECTED_APP_VERSION.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { guard, services, projectId } from './socialFinanceStagingFixture.mjs';
import { purgeStagingFixture, fixtureLeftovers } from './stagingFixturePurge.mjs';
import { supportBalance } from '../api/_lib/socialSupportMath.js';

const phase = process.argv[2];
if (!['avant', 'apres', 'effacer'].includes(phase)) throw Error('Usage : node scripts/casSociauxStagingRecipe.mjs avant|apres|effacer');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const origin = 'https://acadea-staging.vercel.app';
const out = 'diagnostics/cas-sociaux-staging';
const manifestPath = `${out}/manifeste.json`;
const beforePath = `${out}/avant.json`;
mkdirSync(out, { recursive: true });
const results = [];
const ok = (name, condition, detail = '') => {
  if (!condition) throw Error(`ÉCHEC — ${name}${detail ? ` : ${detail}` : ''}`);
  results.push({ name, result: 'OK' });
  console.log(`OK — ${name}`);
};
const space = (text) => String(text).replace(/[  \s]+/g, ' ').trim();
const fc = (value) => space(`${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} FC`);

const s = services();
let lastPage = null;
try {
  if (phase === 'effacer') {
    if (!existsSync(manifestPath)) { console.log('Aucun manifeste : rien à effacer.'); }
    else {
      const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
      assert.equal(m.projectId, 'acadea-staging');
      assert.match(m.tag, /^e2e-cassociaux-[a-f0-9]{32}$/);
      const report = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: [m.school] });
      const leftovers = await fixtureLeftovers(s.db, m.tag, [m.school]);
      ok('Effacement complet des données fictives', leftovers.length === 0, leftovers.join(', '));
      writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, report, closedAt: new Date().toISOString() }, null, 2));
    }
  } else {
    // Le site d'essai doit pointer sur acadea-staging, jamais sur la production.
    const versionResponse = await fetch(origin + '/version.json');
    ok('version.json joignable', versionResponse.ok, `statut ${versionResponse.status}`);
    const version = await versionResponse.json();
    console.log('Version en ligne sur le site d\'essai :', JSON.stringify(version));
    if (process.env.ACADEA_EXPECTED_APP_VERSION) ok('Version attendue', JSON.stringify(version).includes(process.env.ACADEA_EXPECTED_APP_VERSION), JSON.stringify(version));
    const home = await (await fetch(origin)).text();
    const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
    ok('Programme du site trouvé', !!asset);
    const bundle = await (await fetch(origin + asset)).text();
    // Le mot « acadea-production » est toujours présent (liste des projets connus, src/config/environment.ts) :
    // on refuse donc l'adresse et l'identifiant du projet de production, comme les autres recettes.
    ok('Site relié à acadea-staging (pas à la production)', bundle.includes('acadea-staging')
      && !bundle.includes('acadea-production.firebaseapp.com') && !/projectId\s*:\s*["']acadea-production["']/.test(bundle));
    const apiKey = process.env.STAGING_FIREBASE_API_KEY || bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
    ok('Clé publique de connexion du site d\'essai', !!apiKey);

    let m;
    if (phase === 'avant') {
      if (existsSync(manifestPath) && !JSON.parse(readFileSync(manifestPath, 'utf8')).retired) throw Error('Un essai précédent n\'est pas effacé : lancez d\'abord « effacer ».');
      m = await prepare();
    } else {
      ok('Manifeste et relevé « avant » présents', existsSync(manifestPath) && existsSync(beforePath));
      m = JSON.parse(readFileSync(manifestPath, 'utf8'));
      assert.match(m.tag, /^e2e-cassociaux-[a-f0-9]{32}$/);
      ok('Essai précédent non effacé', !m.retired);
    }
    const password = 'Ephemere-' + randomUUID() + randomUUID();
    for (const u of m.users) await s.auth.updateUser(u.uid, { password });
    const tokens = {};
    for (const u of m.users) {
      const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password, returnSecureToken: true }) });
      ok(`Connexion ${u.role}`, response.status === 200, `statut ${response.status}`);
      tokens[u.role] = (await response.json()).idToken;
    }
    // Réponse lue UNE fois ; le texte n'est montré qu'en cas d'échec.
    const api = async (role, body) => {
      const response = await fetch(origin + '/api/manage-financial-transaction', { method: 'POST', headers: { Authorization: `Bearer ${tokens[role]}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const text = await response.text();
      let data; try { data = JSON.parse(text); } catch { data = { brut: text.slice(0, 300) }; }
      return { status: response.status, data };
    };
    const mustApi = async (name, role, body) => {
      const r = await api(role, body);
      ok(name, r.status === 200, `statut ${r.status} — ${JSON.stringify(r.data).slice(0, 300)}`);
      return r.data;
    };

    if (phase === 'avant') {
      const save = (name, student, nature, reason, lines) => mustApi(name, 'school_admin', { action: 'save-social-support', studentId: student, schoolYearId: m.year, nature, reason, personnelId: '', observation: 'Décision fictive', lines, clientRequestId: `${m.tag}-${randomUUID().slice(0, 8)}` });
      await save('1.46.4 : Matata, exonération partielle 50 %', m.students.matata, 'percent', 'social', [{ feeTypeId: m.fees.minerval, value: 50 }]);
      await mustApi('1.46.4 : paiement Matata 40 000 FC', 'cashier', { action: 'create-payment', schoolYearId: m.year, studentId: m.students.matata, feeTypeId: m.fees.minerval, amount: 40000, note: 'Versement fictif', clientRequestId: `${m.tag}-pay-matata` });
      await save('1.46.4 : Kabongo, exonération totale', m.students.kabongo, 'full', 'direction', [{ feeTypeId: m.fees.minerval, value: 0 }, { feeTypeId: m.fees.fonctionnement, value: 0 }]);
      await save('1.46.4 : Ilunga, montant 60 000,55 FC (centimes)', m.students.ilunga, 'fixed', 'other', [{ feeTypeId: m.fees.minerval, value: 60000.55 }]);
      await mustApi('1.46.4 : paiement Ilunga 30 000,45 FC', 'cashier', { action: 'create-payment', schoolYearId: m.year, studentId: m.students.ilunga, feeTypeId: m.fees.minerval, amount: 30000.45, note: 'Versement fictif', clientRequestId: `${m.tag}-pay-ilunga` });
      const nsimba = await save('1.46.4 : Nsimba, 33 % (arrondi)', m.students.nsimba, 'percent', 'scholarship', [{ feeTypeId: m.fees.minerval, value: 33 }, { feeTypeId: m.fees.fonctionnement, value: 33 }]);
      await mustApi('1.46.4 : annulation Nsimba', 'school_admin', { action: 'cancel-social-support', decisionId: nsimba.decision.id, expectedVersion: nsimba.decision.version, clientRequestId: `${m.tag}-cancel-nsimba` });
    }

    const snapshot = await readMoney(m);
    let before;
    if (phase === 'avant') {
      before = snapshot;
    } else {
      before = JSON.parse(readFileSync(beforePath, 'utf8'));
      for (const [id, decision] of Object.entries(before.decisions)) {
        const now = snapshot.decisions[id];
        ok(`Base : ${decision.studentName} — décision intacte (montants, version, date)`, now && JSON.stringify(now.lines) === JSON.stringify(decision.lines) && now.version === decision.version && now.updatedAt === decision.updatedAt && now.status === decision.status);
      }
      ok('Base : projections des élèves identiques', JSON.stringify(snapshot.projections) === JSON.stringify(before.projections));
      ok('Base : soldes identiques au centime', JSON.stringify(snapshot.balances) === JSON.stringify(before.balances));
      ok('Base : paiements identiques', JSON.stringify(snapshot.payments) === JSON.stringify(before.payments));
    }

    const browser = await chromium.launch();
    try {
      const screens = {};
      for (const width of [320, 1440]) {
        const context = await browser.newContext({ viewport: { width, height: width === 320 ? 740 : 900 } });
        const page = await context.newPage();
        lastPage = page; // capture d'écran en cas d'arrêt
        await page.addInitScript(() => {
          window.__pdf = [];
          new MutationObserver((records) => {
            for (const record of records) for (const node of record.addedNodes) {
              if (node instanceof HTMLElement && node.classList.contains('acadea-pdf')) {
                setTimeout(() => {
                  const broken = [...node.querySelectorAll('.support-amount')].filter((span) => span.getClientRects().length > 1).map((span) => span.textContent);
                  window.__pdf.push({ text: node.innerText, amounts: node.querySelectorAll('.support-amount').length, broken });
                }, 300);
              }
            }
          }).observe(document, { childList: true, subtree: true }); // « document » existe dès le début (documentElement pas encore)
        });
        await page.goto(origin + '/login');
        await page.getByPlaceholder('email@ecole.com').fill(m.users.find((u) => u.role === 'school_admin').email);
        await page.getByPlaceholder('Votre mot de passe').fill(password);
        await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
        await page.getByRole('button', { name: 'Menu', exact: true }).last().waitFor({ timeout: 120000 }); // réseau lent : 2 min
        await page.getByRole('button', { name: 'Menu', exact: true }).last().click();
        await page.getByRole('button', { name: /Cas sociaux et prises en charge/ }).click();
        await page.getByText('MATATA LUMUMU Daddy').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(1500);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        ok(`Écran ${width} : rien ne déborde (Bénéficiaires)`, overflow <= 0, `${overflow}px`);
        await page.screenshot({ path: `${out}/${phase}-beneficiaires-${width}.png`, fullPage: true });
        const cards = {};
        for (const [key, name] of Object.entries(m.names)) {
          const card = page.locator('article').filter({ hasText: name }).first();
          cards[key] = (await card.count()) ? space(await card.innerText()) : '';
        }
        screens[width] = cards;
        // Chaque montant attendu (calculé en base) doit apparaître sur la fiche, avant ET après.
        for (const [key, rows] of Object.entries(snapshot.balances)) {
          if (!snapshot.visible[key]) continue;
          for (const row of rows) for (const value of [row.official, row.reduction, row.paid, row.remaining]) {
            ok(`Écran ${width} : ${m.names[key]} — ${row.fee} ${fc(value)}`, cards[key].includes(fc(value)), cards[key].slice(0, 300));
          }
        }
        if (phase === 'apres') {
          for (const [key, text] of Object.entries(cards)) {
            if (!snapshot.visible[key]) continue;
            for (const row of snapshot.balances[key]) {
              const count = text.split(fc(row.official)).length - 1;
              ok(`Écran ${width} : ${m.names[key]} — officiel ${row.fee} écrit une seule fois`, count === 1 || (row.official === row.remaining && count === 2) || (row.official === row.reduction && count === 2), `${count} fois`);
            }
          }
          ok(`Écran ${width} : Matata « Responsable : Non renseigné »`, cards.matata.includes('Responsable : Non renseigné'));
          ok(`Écran ${width} : année passée absente de Bénéficiaires`, !cards.lukusa);
          ok(`Écran ${width} : plus de choix d'année dans Bénéficiaires`, (await page.getByLabel('Année scolaire', { exact: true }).count()) === 0);
        }
        // PDF « Liste des bénéficiaires »
        await page.getByRole('button', { name: 'PDF', exact: true }).click();
        await page.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 60000 });
        const pdf = (await page.evaluate(() => window.__pdf.at(-1)));
        writeFileSync(`${out}/${phase}-pdf-texte-${width}.txt`, pdf.text);
        for (const [key, rows] of Object.entries(snapshot.balances)) {
          if (!snapshot.visible[key]) continue;
          for (const row of rows) ok(`PDF ${width} : ${m.names[key]} — solde ${row.fee} ${fc(row.remaining)}`, space(pdf.text).includes(fc(row.remaining)));
        }
        if (phase === 'apres') {
          ok(`PDF ${width} : aucun montant coupé sur deux lignes`, pdf.amounts > 0 && pdf.broken.length === 0, pdf.broken.join(' | '));
          ok(`PDF ${width} : colonnes revues`, /NATURE DE L.AVANTAGE|Nature de l.avantage/.test(pdf.text) && /Responsable/i.test(pdf.text) && !/\bDevise\b|\bDEVISE\b|Frais \/ officiel/i.test(pdf.text));
          ok(`PDF ${width} : Ilunga montre Minerval ET Fonctionnement`, space(pdf.text).includes('Frais de fonctionnement : officiel 45 000,00 FC · réduction 0,00 FC'));
        }
        if (await page.locator('[data-pdf-close]').count()) await page.locator('[data-pdf-close]').first().click();
        for (const other of context.pages()) if (other !== page) await other.close();
        if (phase === 'apres') {
          // Historique : toutes les années
          await page.getByRole('tab', { name: 'Historique', exact: true }).click();
          await page.getByText(/LUKUSA MBUYI Ruth/).first().waitFor({ timeout: 30000 });
          ok(`Historique ${width} : 2025-2026 visible`, (await page.getByText(/LUKUSA MBUYI Ruth — .* · 2025-2026/).count()) > 0);
          const overflowH = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          ok(`Historique ${width} : rien ne déborde`, overflowH <= 0, `${overflowH}px`);
          await page.screenshot({ path: `${out}/apres-historique-${width}.png`, fullPage: true });
          // Nouveau : deux élèves, natures différentes, Autre motif, responsable par élève ; bouton grisé + ligne rouge
          await page.getByRole('tab', { name: 'Nouveau', exact: true }).click();
          for (const key of ['mbuyi', 'kabongo']) {
            await page.getByRole('combobox', { name: 'Rechercher un élève' }).fill(m.names[key].split(' ')[0]);
            await page.getByRole('option', { name: new RegExp(m.matricules[key]) }).click();
          }
          await page.getByRole('checkbox', { name: /Minerval annuel/ }).check();
          await page.getByRole('checkbox', { name: /Frais de fonctionnement/ }).check();
          // Nature : liste déroulante de la 1.46.4 (« Réduction en montant fixe » par défaut).
          ok(`Nouveau ${width} : nature par défaut « Réduction en montant fixe »`, (await page.getByLabel(`Nature de l’avantage — ${m.names.mbuyi}`).inputValue()) === 'fixed');
          await page.getByLabel(`Nature de l’avantage — ${m.names.kabongo}`).selectOption({ label: 'Réduction en pourcentage' });
          await page.getByLabel('Motif de l’avantage *').selectOption('other');
          await page.getByRole('checkbox', { name: /Le même responsable/ }).uncheck();
          ok(`Nouveau ${width} : bouton grisé et ligne « quoi compléter » visible`, (await page.getByRole('button', { name: 'Confirmer la prise en charge' }).isDisabled()) && await page.getByTestId('support-missing').isVisible());
          const overflowN = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          ok(`Nouveau ${width} : rien ne déborde`, overflowN <= 0, `${overflowN}px`);
          await page.screenshot({ path: `${out}/apres-nouveau-${width}.png`, fullPage: true });
          await page.getByRole('button', { name: 'Réinitialiser le formulaire' }).click();
          await page.getByRole('tab', { name: 'Bénéficiaires', exact: true }).click();
        }
        if (phase === 'apres' && width === 1440) {
          // « Indiquer le responsable » sur l'ancienne décision de Matata : seul le nom change.
          const id = snapshot.ids.matata;
          const card = page.locator('article').filter({ hasText: m.names.matata }).first();
          await card.getByRole('button', { name: 'Indiquer le responsable' }).click();
          await card.getByLabel('Responsable (personne ou organisme qui prend l’enfant en charge) *').fill('Paroisse fictive Saint-Joseph');
          await card.getByRole('button', { name: 'Enregistrer' }).click();
          await card.getByText('Responsable : Paroisse fictive Saint-Joseph').waitFor({ timeout: 30000 });
          const afterResp = await readMoney(m);
          const d0 = before.decisions[id], d1 = afterResp.decisions[id];
          ok('Indiquer le responsable : montants de la décision identiques au centime', JSON.stringify(d1.lines) === JSON.stringify(d0.lines) && d1.nature === d0.nature && d1.reason === d0.reason && d1.status === d0.status);
          ok('Indiquer le responsable : nom enregistré, version +1, trace dans l\'historique', d1.responsibleName === 'Paroisse fictive Saint-Joseph' && d1.version === d0.version + 1 && d1.lastAction === 'responsible');
          ok('Indiquer le responsable : projection et soldes identiques', JSON.stringify(afterResp.projections) === JSON.stringify(before.projections) && JSON.stringify(afterResp.balances) === JSON.stringify(before.balances));
          // Coupure réseau : rien n'est enregistré, puis un seul enregistrement au retour du réseau.
          await page.getByRole('tab', { name: 'Nouveau', exact: true }).click();
          await page.getByRole('combobox', { name: 'Rechercher un élève' }).fill('MBUYI');
          await page.getByRole('option', { name: new RegExp(m.matricules.mbuyi) }).click();
          await page.getByRole('checkbox', { name: /Frais de fonctionnement/ }).check();
          await page.getByLabel(`Nature de l’avantage — ${m.names.mbuyi}`).selectOption({ label: 'Exonération totale' });
          await page.getByLabel('Motif de l’avantage *').selectOption('other');
          await page.getByLabel('Précisez le motif *').fill('Enfant orphelin (fictif)');
          await page.getByLabel('Responsable (personne ou organisme qui prend l’enfant en charge) *').fill('ONG fictive Espoir');
          await context.setOffline(true);
          await page.getByRole('button', { name: 'Confirmer la prise en charge' }).click();
          await page.getByRole('alert').first().waitFor({ timeout: 30000 });
          await page.waitForTimeout(3000);
          const offlineCount = (await s.db.collection('socialSupportDecisions').where('schoolId', '==', m.school).where('studentId', '==', m.students.mbuyi).get()).size;
          ok('Coupure réseau : rien d\'enregistré', offlineCount === 0, `${offlineCount}`);
          await context.setOffline(false);
          await page.getByRole('button', { name: 'Confirmer la prise en charge' }).click();
          await page.getByText('Prise en charge confirmée par le serveur.').waitFor({ timeout: 60000 });
          const rows = (await s.db.collection('socialSupportDecisions').where('schoolId', '==', m.school).where('studentId', '==', m.students.mbuyi).get()).docs.map((d) => d.data());
          ok('Retour du réseau : une seule décision, avec responsable et motif écrit', rows.length === 1 && rows[0].responsibleName === 'ONG fictive Espoir' && rows[0].otherReasonText === 'Enfant orphelin (fictif)' && rows[0].nature === 'full' && rows[0].lines[m.fees.fonctionnement].reductionMinor === 4500000);
        }
        await context.close();
      }
      if (phase === 'avant') writeFileSync(beforePath, JSON.stringify({ ...before, screens }, null, 2));
      else writeFileSync(`${out}/apres.json`, JSON.stringify({ ...snapshot, screens }, null, 2));
    } catch (error) {
      // Capture de l'écran au moment de l'arrêt (avant de fermer le navigateur).
      if (lastPage) await lastPage.screenshot({ path: `${out}/${phase}-arret.png`, fullPage: true }).catch(() => {});
      throw error;
    } finally {
      await browser.close();
    }
  }
  console.log(`\n${results.length} vérifications réussies. Captures et relevés : ${out}`);
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify(results, null, 2));
} catch (error) {
  writeFileSync(`${out}/${phase}-resultats.json`, JSON.stringify([...results, { name: 'ARRÊT', result: String(error?.message ?? error) }], null, 2));
  console.error(String(error?.message ?? error));
  console.error(`Arrêt. Lancez ensuite : node scripts/casSociauxStagingRecipe.mjs effacer`);
  process.exitCode = 1;
} finally {
  await s.close();
}

async function prepare() {
  const tag = `e2e-cassociaux-${randomUUID().replaceAll('-', '')}`;
  const school = `${tag}-a`, year = `${tag}-year`, year0 = `${tag}-year0`;
  const students = { matata: `${tag}-matata`, kabongo: `${tag}-kabongo`, ilunga: `${tag}-ilunga`, nsimba: `${tag}-nsimba`, lukusa: `${tag}-lukusa`, mbuyi: `${tag}-mbuyi` };
  const names = { matata: 'MATATA LUMUMU Daddy', kabongo: 'KABONGO MUTOMBO Grâce', ilunga: 'ILUNGA TSHIBANGU Josué', nsimba: 'NSIMBA KIALA Merveille', lukusa: 'LUKUSA MBUYI Ruth', mbuyi: 'MBUYI KALALA Sarah' };
  const matricules = Object.fromEntries(Object.keys(students).map((key, i) => [key, `CS-${String(i + 1).padStart(4, '0')}`]));
  const fees = { minerval: `${tag}-minerval`, fonctionnement: `${tag}-fonctionnement` };
  const users = ['school_admin', 'cashier'].map((role) => ({ uid: `${tag}-${role}`, email: `${tag}-${role}@example.invalid`, role, schoolId: school }));
  const documents = [];
  const add = (collection, id, data) => documents.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  add('schools', school, { name: 'École fictive Cas sociaux', status: 'active', currency: 'CDF', activeSchoolYearId: year, schoolOptions: [], schoolType: 'Primaire uniquement', educationLevels: ['Primaire'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', year, { schoolId: school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  add('schoolYears', year0, { schoolId: school, name: '2025-2026', status: 'archived', currency: 'CDF', startsAt: '2025-09-01', endsAt: '2026-07-01' });
  for (const [key, id] of Object.entries(students)) {
    const [nom, postnom, ...prenom] = names[key].split(' ');
    add('students', id, { schoolId: school, schoolYearId: key === 'lukusa' ? year0 : year, nom, postnom, prenom: prenom.join(' '), matricule: matricules[key], className: '5ème Primaire', section: 'Primaire', status: 'ACTIVE', sexe: 'F', birthDate: '2015-01-01' });
  }
  add('feeTypes', fees.minerval, { schoolId: school, schoolYearId: year, name: 'Minerval annuel', amount: 150000, className: '5ème Primaire' });
  add('feeTypes', fees.fonctionnement, { schoolId: school, schoolYearId: year, name: 'Frais de fonctionnement', amount: 45000, className: '5ème Primaire' });
  // Ancienne décision d'une année passée (comme en production : expirée, gardée dans l'historique).
  const pastLines = { [`${tag}-old-minerval`]: { feeName: 'Minerval annuel', officialMinor: 12000000, value: 100, reductionMinor: 12000000, commitmentMinor: 0 } };
  add('socialSupportDecisions', `${tag}-past`, { schoolId: school, schoolYearId: year0, studentId: students.lukusa, studentName: names.lukusa, matricule: matricules.lukusa, className: '5ème Primaire', currency: 'CDF', reason: 'social', nature: 'full', personnelId: null, thirdPartyName: '', observation: '', lines: pastLines, status: 'expired', version: 2, validUntil: '2026-07-01', createdAt: '2025-10-14T10:22:00.000Z', updatedAt: '2026-07-02T08:00:00.000Z', history: [{ id: `${tag}-past-ev`, action: 'create', at: '2025-10-14T10:22:00.000Z', actorName: 'Compte fictif', before: null, after: {} }] });
  for (const u of users) add('users', u.uid, { role: u.role, schoolId: school, name: `Compte fictif ${u.role}`, email: u.email, active: true, status: 'active', activeSchoolYearId: year });
  for (const row of documents) if ((await s.db.doc(row.path).get()).exists) throw Error('Collision de document : arrêt.');
  const m = { projectId, tag, school, year, year0, students, names, matricules, fees, users, createdAt: new Date().toISOString(), retired: false };
  writeFileSync(manifestPath, JSON.stringify(m, null, 2)); // plan écrit AVANT toute écriture
  for (const row of documents) await s.db.doc(row.path).create(row.data);
  const tmpPassword = 'Ephemere-' + randomUUID() + randomUUID();
  for (const u of users) {
    await s.auth.createUser({ uid: u.uid, email: u.email, password: tmpPassword });
    await s.auth.setCustomUserClaims(u.uid, { role: u.role, schoolId: school });
  }
  ok('Données fictives étiquetées créées', true);
  return m;
}

/** Relevé en base : décisions, projections des élèves, paiements, soldes par frais (même calcul que l'écran). */
async function readMoney(m) {
  const decisionsSnap = await s.db.collection('socialSupportDecisions').where('schoolId', '==', m.school).get();
  const decisions = {}, ids = {};
  for (const doc of decisionsSnap.docs) {
    const d = doc.data();
    if (d.studentId === m.students.mbuyi) continue; // créée pendant l'essai de coupure réseau
    const key = Object.entries(m.students).find(([, id]) => id === d.studentId)?.[0];
    ids[key] = doc.id;
    decisions[doc.id] = { studentName: d.studentName, lines: d.lines, version: d.version, updatedAt: d.updatedAt, status: d.status, nature: d.nature, reason: d.reason, responsibleName: d.responsibleName, lastAction: d.history?.at(-1)?.action };
  }
  const payments = (await s.db.collection('payments').where('schoolId', '==', m.school).get()).docs.map((d) => d.data()).sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));
  const fees = await Promise.all([m.fees.minerval, m.fees.fonctionnement].map((id) => ({ id })).map(async (f) => ({ ...(await s.db.doc(`feeTypes/${f.id}`).get()).data(), id: f.id })));
  const projections = {}, balances = {}, visible = {};
  for (const [key, id] of Object.entries(m.students)) {
    if (key === 'mbuyi') continue;
    const student = { ...(await s.db.doc(`students/${id}`).get()).data(), id };
    projections[key] = student.financialSupport ?? null;
    const decision = Object.values(decisions).find((d) => d.studentName === m.names[key]);
    // Affichés dans « Bénéficiaires » : décisions de l'année active (active ou annulée).
    visible[key] = !!decision && key !== 'lukusa';
    if (!decision || key === 'lukusa') continue;
    balances[key] = fees.filter((fee) => decision.lines[fee.id]).map((fee) => ({ fee: fee.name, ...pick(supportBalance(student, fee, payments)) }));
  }
  return { decisions, ids, projections, payments, balances, visible };
}
function pick(b) { return { official: b.official, reduction: b.reduction, paid: b.paid, remaining: b.remaining }; }
