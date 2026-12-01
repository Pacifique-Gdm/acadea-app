// Essai « Cas sociaux » sur le SITE D'ESSAI uniquement (acadea-staging), en trois temps :
//   1) node scripts/casSociauxStagingRecipe.mjs avant   (alias staging sur la version en production)
//      crée des données fictives étiquetées (élèves de 4 sections) et d'anciennes prises en charge par l'API
//      actuelle (dont un responsable écrit à la main), relève les montants (base, écran, PDF) et prend les captures « avant ».
//   2) node scripts/casSociauxStagingRecipe.mjs apres   (alias staging sur la nouvelle version)
//      vérifie au centime que rien n'a bougé (base, écran, PDF), le responsable calculé (section ou personnel,
//      jamais écrit), le motif par élève, la coupure réseau, et prend les captures téléphone 320 et ordinateur 1440
//      (Nouveau, Bénéficiaires, Historique, et le vrai PDF transformé en image).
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
import { renderPdfPages } from './pdfPagesToPng.mjs';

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
      const save = (name, student, nature, reason, lines, extra = {}) => mustApi(name, 'school_admin', { action: 'save-social-support', studentId: student, schoolYearId: m.year, nature, reason, personnelId: '', observation: 'Décision fictive', lines, clientRequestId: `${m.tag}-${randomUUID().slice(0, 8)}`, ...extra });
      const cashierUid = m.users.find((u) => u.role === 'cashier').uid;
      await save('Ancienne version : Matata, exonération partielle 50 %', m.students.matata, 'percent', 'social', [{ feeTypeId: m.fees.minerval, value: 50 }]);
      await mustApi('Ancienne version : paiement Matata 40 000 FC', 'cashier', { action: 'create-payment', schoolYearId: m.year, studentId: m.students.matata, feeTypeId: m.fees.minerval, amount: 40000, note: 'Versement fictif', clientRequestId: `${m.tag}-pay-matata` });
      await save('Ancienne version : Kabongo, exonération totale, Personnel de l\'école (caissier fictif)', m.students.kabongo, 'full', 'personnel', [{ feeTypeId: m.fees.minerval, value: 0 }, { feeTypeId: m.fees.fonctionnement, value: 0 }], { personnelId: cashierUid });
      await save('Ancienne version : Ilunga, montant 60 000,55 FC (centimes), Autre motif + responsable écrit', m.students.ilunga, 'fixed', 'other', [{ feeTypeId: m.fees.minerval, value: 60000.55 }], { otherReasonText: 'Enfant orphelin (fictif)', responsibleName: 'Paroisse fictive Saint-Joseph' });
      await mustApi('Ancienne version : paiement Ilunga 30 000,45 FC', 'cashier', { action: 'create-payment', schoolYearId: m.year, studentId: m.students.ilunga, feeTypeId: m.fees.minerval, amount: 30000.45, note: 'Versement fictif', clientRequestId: `${m.tag}-pay-ilunga` });
      const nsimba = await save('Ancienne version : Nsimba, 33 % (arrondi)', m.students.nsimba, 'percent', 'scholarship', [{ feeTypeId: m.fees.minerval, value: 33 }, { feeTypeId: m.fees.fonctionnement, value: 33 }]);
      await mustApi('Ancienne version : annulation Nsimba', 'school_admin', { action: 'cancel-social-support', decisionId: nsimba.decision.id, expectedVersion: nsimba.decision.version, clientRequestId: `${m.tag}-cancel-nsimba` });
    }

    // 01/12/2026 (décision de Pacifique) : responsable attendu, calculé selon la classe ou le personnel choisi.
    const expectedResponsible = {
      matata: 'Section primaire',
      kabongo: 'Personnel de l’école : enfant de Compte fictif cashier, Caissier',
      ilunga: 'Section secondaire - CTEB',
      nsimba: 'Section maternelle',
    };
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
          // Le vrai fichier PDF, gardé pour en faire une image (le PDF d'Acadéa est une image de la page).
          const original = URL.createObjectURL;
          URL.createObjectURL = function (blob) {
            if (blob instanceof Blob && blob.type === 'application/pdf') void blob.arrayBuffer().then((buffer) => {
              let binary = '';
              for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
              window.__pdfBytes = btoa(binary);
            });
            return original(blob);
          };
          new MutationObserver((records) => {
            for (const record of records) for (const node of record.addedNodes) {
              if (node instanceof HTMLElement && node.classList.contains('acadea-pdf')) {
                setTimeout(() => {
                  const spans = [...node.querySelectorAll('.support-amount')];
                  const broken = spans.filter((span) => span.getClientRects().length > 1).map((span) => span.textContent);
                  const gaps = [];
                  for (const cell of node.querySelectorAll('td')) {
                    const inCell = [...cell.querySelectorAll('.support-amount')];
                    inCell.forEach((span, index) => {
                      const next = inCell[index + 1];
                      if (!next) return;
                      const a = span.getBoundingClientRect(), b = next.getBoundingClientRect();
                      if (Math.abs(a.top - b.top) < 2) gaps.push(b.left - a.right);
                    });
                  }
                  const glued = spans.map((span) => span.textContent ?? '').filter((text) => !/^(Officiel|Réduction|Encaissé|Solde) \S/.test(text));
                  const headers = [...(node.querySelector('thead')?.querySelectorAll('th') ?? [])].map((th) => (th.textContent ?? '').trim());
                  window.__pdf.push({ text: node.innerText, amounts: spans.length, broken, gaps, glued, headers });
                }, 0);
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
          // 01/12/2026 (décision de Pacifique) : responsable calculé, jamais écrit ; un responsable écrit à la main n'est plus affiché.
          for (const [key, label] of Object.entries(expectedResponsible)) {
            ok(`Écran ${width} : ${m.names[key]} — « Responsable : ${label} »`, cards[key].includes(`Responsable : ${label}`), cards[key].slice(0, 400));
          }
          ok(`Écran ${width} : responsable écrit à la main non affiché`, !Object.values(cards).some((text) => text.includes('Paroisse fictive')));
          ok(`Écran ${width} : plus de « Non renseigné »`, !Object.values(cards).some((text) => text.includes('Non renseigné')));
          ok(`Écran ${width} : plus de bouton « Indiquer le responsable »`, (await page.getByRole('button', { name: 'Indiquer le responsable' }).count()) === 0);
          ok(`Écran ${width} : année passée absente de Bénéficiaires`, !cards.lukusa);
          ok(`Écran ${width} : plus de choix d'année dans Bénéficiaires`, (await page.getByLabel('Année scolaire', { exact: true }).count()) === 0);
        }
        // PDF « Liste des bénéficiaires »
        await page.getByRole('button', { name: 'PDF', exact: true }).click();
        await page.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 60000 });
        const pdf = (await page.evaluate(() => window.__pdf.at(-1)));
        writeFileSync(`${out}/${phase}-pdf-texte-${width}.txt`, pdf.text);
        await page.waitForFunction(() => !!window.__pdfBytes, null, { timeout: 120000 });
        const pdfBytes = Buffer.from(await page.evaluate(() => window.__pdfBytes), 'base64');
        ok(`PDF ${width} : vrai fichier PDF produit`, pdfBytes.subarray(0, 5).toString() === '%PDF-');
        writeFileSync(`${out}/${phase}-liste-beneficiaires-${width}.pdf`, pdfBytes);
        ok(`PDF ${width} : transformé en image`, (await renderPdfPages(browser, pdfBytes, `${out}/${phase}-pdf-${width}.png`)) > 0);
        for (const [key, rows] of Object.entries(snapshot.balances)) {
          if (!snapshot.visible[key]) continue;
          for (const row of rows) ok(`PDF ${width} : ${m.names[key]} — solde ${row.fee} ${fc(row.remaining)}`, space(pdf.text).includes(fc(row.remaining)));
        }
        if (phase === 'apres') {
          ok(`PDF ${width} : aucun montant coupé sur deux lignes`, pdf.amounts > 0 && pdf.broken.length === 0, pdf.broken.join(' | '));
          ok(`PDF ${width} : colonnes Élève / classe, Motif, Nature, Responsable, Encaissé et soldes`, JSON.stringify(pdf.headers) === JSON.stringify(['Élève / classe', 'Motif', 'Nature de l’avantage', 'Responsable', 'Encaissé et soldes']), JSON.stringify(pdf.headers));
          ok(`PDF ${width} : Ilunga montre Minerval ET Fonctionnement`, space(pdf.text).includes('Frais de fonctionnement Officiel 45 000,00 FC Réduction 0,00 FC'), space(pdf.text).slice(0, 600));
          ok(`PDF ${width} : chaque mot collé à son montant`, pdf.glued.length === 0, pdf.glued.join(' | '));
          ok(`PDF ${width} : montants séparés les uns des autres (8 px au moins)`, pdf.gaps.length > 0 && Math.min(...pdf.gaps) >= 8, JSON.stringify(pdf.gaps.slice(0, 10)));
          ok(`PDF ${width} : motif « Autre motif : Enfant orphelin (fictif) »`, space(pdf.text).includes('Autre motif : Enfant orphelin (fictif)'));
          // 01/12/2026 (accord de Pacifique, 1.52.2) : dans le PDF, le responsable du personnel est « NOM, Fonction ».
          for (const label of Object.values({ ...expectedResponsible, kabongo: 'Compte fictif cashier, Caissier' })) ok(`PDF ${width} : responsable « ${label} »`, space(pdf.text).includes(label));
          ok(`PDF ${width} : responsable écrit à la main absent, plus de « Non renseigné »`, !pdf.text.includes('Paroisse fictive') && !pdf.text.includes('Non renseigné'));
        }
        if (await page.locator('[data-pdf-close]').count()) await page.locator('[data-pdf-close]').first().click();
        for (const other of context.pages()) if (other !== page) await other.close();
        if (phase === 'apres') {
          // Historique : toutes les années
          await page.getByRole('tab', { name: 'Historique', exact: true }).click();
          await page.getByText(/LUKUSA MBUYI Ruth/).first().waitFor({ timeout: 30000 });
          await page.waitForTimeout(1000);
          ok(`Historique ${width} : 2025-2026 visible`, (await page.getByText(/LUKUSA MBUYI Ruth — .* · 2025-2026/).count()) > 0);
          const overflowH = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          ok(`Historique ${width} : rien ne déborde`, overflowH <= 0, `${overflowH}px`);
          await page.screenshot({ path: `${out}/apres-historique-${width}.png`, fullPage: true });
          // Nouveau : deux élèves, natures différentes, Autre motif, responsable par élève ; bouton grisé + ligne rouge
          await page.getByRole('tab', { name: 'Nouveau', exact: true }).click();
          await page.waitForTimeout(1000);
          for (const key of ['mbuyi', 'kabongo']) {
            await page.getByRole('combobox', { name: 'Rechercher un élève' }).fill(m.names[key].split(' ')[0]);
            await page.getByRole('option', { name: new RegExp(m.matricules[key]) }).click();
          }
          await page.getByRole('checkbox', { name: /Minerval annuel/ }).check();
          await page.getByRole('checkbox', { name: /Frais de fonctionnement/ }).check();
          // Nature : liste déroulante de la 1.46.4 (« Réduction en montant fixe » par défaut).
          ok(`Nouveau ${width} : nature par défaut « Réduction en montant fixe »`, (await page.getByLabel(`Nature de l’avantage — ${m.names.mbuyi}`).inputValue()) === 'fixed');
          await page.getByLabel(`Nature de l’avantage — ${m.names.kabongo}`).selectOption({ label: 'Réduction en pourcentage' });
          // 01/12/2026 : plus de case Responsable ; motif choisi pour chaque élève, responsable affiché tout seul.
          ok(`Nouveau ${width} : aucune case « Responsable » à remplir`, (await page.getByLabel(/Responsable \(personne ou organisme/).count()) === 0);
          const sameMotif = page.getByRole('checkbox', { name: 'Le même motif pour les 2 élèves' });
          ok(`Nouveau ${width} : « Le même motif pour les 2 élèves » coché par défaut`, await sameMotif.isChecked());
          await sameMotif.uncheck();
          await page.getByLabel(`Motif de l’avantage — ${m.names.mbuyi}`).selectOption('personnel');
          await page.getByLabel(`Personnel concerné — ${m.names.mbuyi}`).selectOption(m.users.find((u) => u.role === 'cashier').uid);
          await page.getByLabel(`Motif de l’avantage — ${m.names.kabongo}`).selectOption('other');
          // Le responsable s'affiche dans la carte de chaque élève (le nom est en tête de la carte).
          const autoResponsibleOf = async (key) => space(await page.getByTestId('support-pupil-motif').filter({ hasText: m.names[key] }).getByTestId('support-auto-responsible').innerText());
          const mbuyiResponsible = await autoResponsibleOf('mbuyi');
          const kabongoResponsible = await autoResponsibleOf('kabongo');
          ok(`Nouveau ${width} : responsable de ${m.names.mbuyi} = le caissier fictif`, mbuyiResponsible === 'Responsable : Personnel de l’école : enfant de Compte fictif cashier, Caissier', mbuyiResponsible);
          ok(`Nouveau ${width} : responsable de ${m.names.kabongo} = sa section`, kabongoResponsible === 'Responsable : Section secondaire - Humanité (automatique, selon la classe)', kabongoResponsible);
          ok(`Nouveau ${width} : bouton grisé et ligne « quoi compléter » visible`, (await page.getByRole('button', { name: 'Confirmer la prise en charge' }).isDisabled()) && await page.getByTestId('support-missing').isVisible());
          // La ligne rouge montre le PREMIER manque : ici les montants (non saisis exprès), avant le motif.
          // On vérifie donc que la case « Précisez le motif » de Kabongo est demandée dans sa carte.
          ok(`Nouveau ${width} : la case « Précisez le motif » de ${m.names.kabongo} est demandée`, await page.getByLabel(`Précisez le motif — ${m.names.kabongo}`).isVisible(), space(await page.getByTestId('support-missing').innerText()));
          await page.waitForTimeout(1000);
          const overflowN = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          ok(`Nouveau ${width} : rien ne déborde`, overflowN <= 0, `${overflowN}px`);
          await page.screenshot({ path: `${out}/apres-nouveau-${width}.png`, fullPage: true });
          await page.getByRole('button', { name: 'Réinitialiser le formulaire' }).click();
          await page.getByRole('tab', { name: 'Bénéficiaires', exact: true }).click();
        }
        if (phase === 'apres' && width === 1440) {
          // Le responsable écrit à la main avant reste enregistré, sans aucune écriture (rien n'est effacé).
          const ilungaNow = (await readMoney(m)).decisions[snapshot.ids.ilunga];
          ok('Base : responsable écrit d\'Ilunga toujours enregistré, décision non réécrite', ilungaNow.responsibleName === 'Paroisse fictive Saint-Joseph' && ilungaNow.version === before.decisions[snapshot.ids.ilunga].version && ilungaNow.updatedAt === before.decisions[snapshot.ids.ilunga].updatedAt);
          // Coupure réseau : rien n'est enregistré, puis un seul enregistrement au retour du réseau.
          await page.getByRole('tab', { name: 'Nouveau', exact: true }).click();
          await page.getByRole('combobox', { name: 'Rechercher un élève' }).fill('MBUYI');
          await page.getByRole('option', { name: new RegExp(m.matricules.mbuyi) }).click();
          await page.getByRole('checkbox', { name: /Frais de fonctionnement/ }).check();
          await page.getByLabel(`Nature de l’avantage — ${m.names.mbuyi}`).selectOption({ label: 'Exonération totale' });
          await page.getByLabel('Motif de l’avantage *').selectOption('other');
          await page.getByLabel('Précisez le motif *').fill('Enfant orphelin (fictif)');
          ok('Coupure réseau : responsable affiché tout seul (section maternelle)', space(await page.getByTestId('support-auto-responsible').innerText()).includes('Responsable : Section maternelle (automatique, selon la classe)'));
          await context.setOffline(true);
          await page.getByRole('button', { name: 'Confirmer la prise en charge' }).click();
          // Comme e2e/social-support-responsible-local.spec.ts : on attend le bilan de l'envoi (pas « une alerte quelconque »).
          await page.getByText('0 décision(s) confirmée(s) par le serveur.').waitFor({ timeout: 60000 });
          await page.waitForTimeout(3000);
          const offlineCount = (await s.db.collection('socialSupportDecisions').where('schoolId', '==', m.school).where('studentId', '==', m.students.mbuyi).get()).size;
          ok('Coupure réseau : rien d\'enregistré', offlineCount === 0, `${offlineCount}`);
          await context.setOffline(false);
          await page.getByRole('button', { name: 'Confirmer la prise en charge' }).click();
          await page.getByText('Prise en charge confirmée par le serveur.').waitFor({ timeout: 60000 });
          const rows = (await s.db.collection('socialSupportDecisions').where('schoolId', '==', m.school).where('studentId', '==', m.students.mbuyi).get()).docs.map((d) => d.data());
          ok('Retour du réseau : une seule décision, motif écrit, aucun responsable enregistré', rows.length === 1 && rows[0].responsibleName === undefined && rows[0].otherReasonText === 'Enfant orphelin (fictif)' && rows[0].reason === 'other' && rows[0].nature === 'full' && rows[0].lines[m.fees.fonctionnement].reductionMinor === 4500000);
          // Relevé final : les anciennes décisions, soldes et paiements sont identiques au centime à la fin de l'essai.
          const end = await readMoney(m);
          for (const [id, decision] of Object.entries(before.decisions)) {
            const now = end.decisions[id];
            ok(`Fin : ${decision.studentName} — décision intacte`, now && JSON.stringify(now.lines) === JSON.stringify(decision.lines) && now.version === decision.version && now.updatedAt === decision.updatedAt && now.responsibleName === decision.responsibleName);
          }
          ok('Fin : soldes identiques au centime', JSON.stringify(end.balances) === JSON.stringify(before.balances));
          ok('Fin : paiements identiques', JSON.stringify(end.payments) === JSON.stringify(before.payments));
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
  add('schools', school, { name: 'École fictive Cas sociaux', status: 'active', currency: 'CDF', activeSchoolYearId: year, schoolOptions: [], schoolType: 'Mixte', educationLevels: ['Maternelle', 'Primaire', 'CTEB', 'Secondaire'], subscriptionStatus: 'active', subscriptionPlan: 'premium' });
  add('schoolYears', year, { schoolId: school, name: '2026-2027', status: 'active', currency: 'CDF', startsAt: '2026-09-01', endsAt: '2099-07-31' });
  add('schoolYears', year0, { schoolId: school, name: '2025-2026', status: 'archived', currency: 'CDF', startsAt: '2025-09-01', endsAt: '2026-07-01' });
  // Une classe par section, pour vérifier le responsable calculé (01/12/2026).
  const classes = { matata: ['5ème Primaire', 'Primaire'], kabongo: ['2ème Humanité', 'Secondaire'], ilunga: ['7ème CTEB', 'CTEB'], nsimba: ['Maternelle 2', 'Maternelle'], lukusa: ['6ème Primaire', 'Primaire'], mbuyi: ['Maternelle 3', 'Maternelle'] };
  for (const [key, id] of Object.entries(students)) {
    const [nom, postnom, ...prenom] = names[key].split(' ');
    add('students', id, { schoolId: school, schoolYearId: key === 'lukusa' ? year0 : year, nom, postnom, prenom: prenom.join(' '), matricule: matricules[key], className: classes[key][0], section: classes[key][1], status: 'ACTIVE', sexe: 'F', birthDate: '2015-01-01' });
  }
  // Frais sans classe : ils s'appliquent à tous les élèves de l'école fictive.
  add('feeTypes', fees.minerval, { schoolId: school, schoolYearId: year, name: 'Minerval annuel', amount: 150000 });
  add('feeTypes', fees.fonctionnement, { schoolId: school, schoolYearId: year, name: 'Frais de fonctionnement', amount: 45000 });
  // Ancienne décision d'une année passée (comme en production : expirée, gardée dans l'historique).
  const pastLines = { [`${tag}-old-minerval`]: { feeName: 'Minerval annuel', officialMinor: 12000000, value: 100, reductionMinor: 12000000, commitmentMinor: 0 } };
  add('socialSupportDecisions', `${tag}-past`, { schoolId: school, schoolYearId: year0, studentId: students.lukusa, studentName: names.lukusa, matricule: matricules.lukusa, className: '6ème Primaire', currency: 'CDF', reason: 'social', nature: 'full', personnelId: null, thirdPartyName: '', observation: '', lines: pastLines, status: 'expired', version: 2, validUntil: '2026-07-01', createdAt: '2025-10-14T10:22:00.000Z', updatedAt: '2026-07-02T08:00:00.000Z', history: [{ id: `${tag}-past-ev`, action: 'create', at: '2025-10-14T10:22:00.000Z', actorName: 'Compte fictif', before: null, after: {} }] });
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
