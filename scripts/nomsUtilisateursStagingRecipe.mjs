// Lot des noms (1.70.0) — essai COURT sur le SITE D'ESSAI UNIQUEMENT (acadea-staging), données fictives.
// Un seul passage : préparer une école fictive + Secrétariat, essayer l'adresse du parent par l'écran, puis TOUJOURS effacer.
//   - création d'un parent : 4 cases, adresse proposée Prénom+Nom@sigle ; même nom = chiffre ajouté ; adresse tapée gardée ;
//   - « Modifier le parent » : adresse jamais changée seule ; changée à la main = compte de connexion changé aussi.
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { guard, services, projectId, prepare, retire } from './socialFinanceStagingFixture.mjs';
import { fixtureLeftovers } from './stagingFixturePurge.mjs';

guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const origin = 'https://acadea-staging.vercel.app';
const out = 'diagnostics/noms-utilisateurs-essai';
mkdirSync(out, { recursive: true });
const ok = (name, condition, detail = '') => {
  if (!condition) throw Error(`ÉCHEC — ${name}${detail ? ` : ${detail}` : ''}`);
  console.log(`OK — ${name}${detail ? ` (${detail})` : ''}`);
};

const s = services();
let createdParentUid = '';
let m;
try {
  const prepared = await prepare(s);
  m = prepared.m;
  const schoolId = m.schools[0];
  await s.db.doc(`schools/${schoolId}`).update({ acronym: 'FICT' });
  const secretary = m.users.find((u) => u.role === 'secretary');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    await page.goto(origin + '/login');
    const version = await (await fetch(origin + '/version.json')).json().catch(() => ({}));
    console.log('Version servie :', JSON.stringify(version));
    await page.getByPlaceholder('email@ecole.com').fill(secretary.email);
    await page.getByPlaceholder('Votre mot de passe').fill(prepared.password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.getByRole('button', { name: 'Menu', exact: true }).last().click({ timeout: 120_000 });
    await page.getByRole('button', { name: 'Parents / Tuteurs' }).click();
    await page.getByRole('dialog', { name: 'Parents / Tuteurs' }).getByRole('button', { name: 'Créer un parent' }).click();
    const drawer = page.getByRole('dialog', { name: 'Créer un parent' });
    const fill = async (scope, last, first) => {
      const fields = scope.locator('[data-person-name-fields]').first();
      await fields.locator("[data-person-name='lastName']").fill(last);
      await fields.locator("[data-person-name='firstName']").fill(first);
      await fields.locator("[data-person-name='gender']").selectOption('F');
    };
    await fill(drawer, 'Bembo', 'Lyly');
    const proposed = await drawer.getByLabel('Adresse e-mail').inputValue();
    ok('adresse proposée Prénom+Nom@sigle', /^lylybembo\d*@fict\.com$/.test(proposed), proposed);
    await drawer.getByLabel('Téléphone').fill('+243000000077');
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 740 : 900 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/parent-creer-${width}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await drawer.getByRole('button', { name: 'Enregistrer' }).click();
    await drawer.getByText(`Adresse de connexion : ${proposed}`, { exact: false }).waitFor({ timeout: 90_000 });
    const account = await s.auth.getUserByEmail(proposed);
    createdParentUid = account.uid;
    const userDoc = (await s.db.doc(`users/${account.uid}`).get()).data();
    ok('compte créé dans l\'école fictive', userDoc?.schoolId === schoolId && userDoc?.role === 'parent', proposed);
    ok('cases et sexe enregistrés', userDoc?.name === 'Bembo Lyly' && userDoc?.lastName === 'Bembo' && userDoc?.firstName === 'Lyly' && userDoc?.gender === 'F');

    await fill(drawer, 'Bembo', 'Lyly');
    const second = await drawer.getByLabel('Adresse e-mail').inputValue();
    ok('même nom : un chiffre est ajouté', second !== proposed && /^lylybembo\d+@fict\.com$/.test(second), second);
    await drawer.getByLabel('Adresse e-mail').fill('maman.lyly.fictive@fict.com');
    await drawer.locator("[data-person-name='firstName']").fill('Lylyane');
    ok('adresse tapée à la main gardée', (await drawer.getByLabel('Adresse e-mail').inputValue()) === 'maman.lyly.fictive@fict.com');
    await page.getByRole('button', { name: 'Fermer le formulaire parent' }).click();
    const confirmClose = page.getByRole('button', { name: /Quitter|Fermer sans enregistrer|Abandonner/ });
    if (await confirmClose.count()) await confirmClose.first().click();

    const directory = page.getByRole('dialog', { name: 'Parents / Tuteurs' });
    await directory.getByText('Bembo Lyly', { exact: false }).first().click();
    await directory.getByRole('button', { name: 'Modifier le parent' }).click();
    const edit = page.getByRole('dialog', { name: 'Modifier le parent' });
    ok('Modifier : adresse inchangée à l\'ouverture', (await edit.getByLabel('Adresse e-mail').inputValue()) === proposed);
    await edit.locator("[data-person-name='middleName']").fill('Wa');
    ok('Modifier : adresse jamais changée seule', (await edit.getByLabel('Adresse e-mail').inputValue()) === proposed);
    const changed = `lyly.bembo.${m.tag.slice(-8)}@fict.com`;
    await edit.getByLabel('Adresse e-mail').fill(changed);
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 740 : 900 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/parent-modifier-${width}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await edit.getByRole('button', { name: 'Enregistrer' }).click();
    await edit.getByText('Fiche parent enregistrée.').waitFor({ timeout: 90_000 });
    ok('compte de connexion changé aussi (défaut corrigé)', (await s.auth.getUser(createdParentUid)).email === changed, changed);
    const after = (await s.db.doc(`users/${createdParentUid}`).get()).data();
    const parents = (await s.db.collection('parents').where('userId', '==', createdParentUid).get()).docs.map((doc) => doc.data());
    ok('compte users et fiche parent changés', after?.email === changed && after?.name === 'Bembo Wa Lyly' && parents.length === 1 && parents[0].email === changed && parents[0].middleName === 'Wa');
    await context.close();
  } finally {
    await browser.close();
  }
} finally {
  // TOUJOURS : tout ce que l'essai a créé est effacé (école fictive, comptes, fiches, traces).
  if (m) {
    await retire(s);
    if (createdParentUid) {
      try { await s.auth.deleteUser(createdParentUid); console.log('Compte parent fictif effacé à part.'); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; }
    }
    const leftovers = await fixtureLeftovers(s.db, m.tag, m.schools);
    console.log(leftovers.length ? `RESTES : ${leftovers.join(', ')}` : 'Effacement complet vérifié : aucun reste.');
  }
  await s.close();
}
