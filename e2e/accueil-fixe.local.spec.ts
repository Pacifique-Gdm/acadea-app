// 25/12/2026 (Pacifique) : 20 fois Accueil → autre onglet → Accueil, données retardées, pour chaque rôle qui a un Accueil.
// À chaque image dessinée par le navigateur, on note toute barre grise dans une carte dont le chiffre a déjà été affiché.
import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { activerRepartition, seed, serveApi } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { retarderDonnees } from "./support/mouvements";

const OUT = "test-results/accueil", ETAPE = process.env.ETAPE ?? "apres", TOURS = 20;
const ROLES = (process.env.ACCUEIL_ROLES ?? "administrateur").split(",");
type Trace = { barres: string[]; argent: number; blocs: string[]; montants: string[]; notes: string[]; valeurs: Record<string, string[]>; images: number; journal: string[] };

function surveiller() {
  const trace: Trace = { barres: [], argent: 0, blocs: [], montants: [], notes: [], valeurs: {}, images: 0, journal: [] };
  (window as unknown as { __accueil: Trace }).__accueil = trace;
  // Chaque changement de chiffre est daté, avec l'onglet choisi et l'année affichée : on sait tout de suite d'où il vient.
  const noter = (quoi: string) => trace.journal.push(`${Math.round(performance.now())} ms · ${quoi} · ${document.querySelector("header")?.textContent?.match(/\d{4}-\d{4}/)?.[0] ?? "?"} · ${location.pathname} · ${document.querySelector('[aria-current="page"]')?.textContent ?? ""}`);
  let grille = false;
  const regarder = () => {
    const presente = Boolean(document.querySelector('[data-testid="sphere-grid"]'));
    if (presente !== grille) { grille = presente; noter(presente ? "Accueil affiché" : "Accueil quitté"); }
    trace.images += 1;
    document.querySelectorAll('[data-testid="sphere-grid"] .sphere-item').forEach((carte) => {
      if (!(carte as HTMLElement).offsetParent) return;
      const nom = carte.querySelector(".sphere-label")?.textContent ?? "";
      const valeur = carte.querySelector(".sphere-value")?.textContent;
      const suite = (trace.valeurs[nom] ??= []);
      if (carte.querySelector(".sphere-wait")) { if (suite.length) trace.barres.push(nom); }
      else if (valeur !== undefined && valeur !== null && suite[suite.length - 1] !== valeur) { suite.push(valeur); noter(`${nom} = ${valeur}`); }
    });
    // Cartes d'argent : une fois les montants affichés, leur bloc gris ne doit plus revenir ; tout autre bloc gris est noté.
    const montants = document.querySelector<HTMLElement>(".relief-montants, .relief-camemberts:not([aria-hidden])")?.textContent?.replace(/\s+/g, " ") ?? "";
    if (document.querySelector('[data-testid="financial-kpi-skeleton"]')) { if (trace.montants.length) trace.argent += 1; }
    else if (montants && trace.montants[trace.montants.length - 1] !== montants) trace.montants.push(montants);
    if (document.querySelector('[data-testid="sphere-grid"]')) document.querySelectorAll('main [data-testid="loading-caption"]').forEach((bloc) => {
      const texte = bloc.textContent ?? ""; if (!trace.blocs.includes(texte)) trace.blocs.push(texte);
    });
    const note = document.querySelector(".sphere-notes")?.textContent ?? "";
    if (/sans élèves|avec un élève actif/.test(note) && !trace.notes.includes(note)) trace.notes.push(note);
    requestAnimationFrame(regarder);
  };
  requestAnimationFrame(regarder);
}
const lire = (page: Page) => page.evaluate(() => (window as unknown as { __accueil: Trace }).__accueil);
const nav = (page: Page) => page.locator(".mobile-bottom-navigation__item, nav button, aside button").filter({ visible: true });

for (const role of ROLES) for (const [w, h] of [[320, 640], [1440, 800]]) test(`${role} ${w}`, async ({ browser }) => {
  test.setTimeout(600_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture(); await seed(f); await activerRepartition(f);
  // Ancienne dépense de paie sans monnaie : l'Accueil doit la faire vérifier avant de montrer les montants.
  const paie = `${f.tag}-paie-ancienne`, commun = { schoolId: f.school, schoolYearId: f.year, createdAt: "2026-12-20T07:00:00.000Z" };
  await f.put(`personnelPayments/${paie}`, { ...commun, id: paie, expenseId: `${paie}-depense`, netPaid: 30, currency: "CDF" });
  await f.put(`expenses/${paie}-depense`, { ...commun, id: `${paie}-depense`, amount: 30, category: "Salaire", description: "Paie fictive", spentAt: "2026-12-20", personnelPaymentId: paie, cashierName: "Compte fictif caissier", createdBy: f.accounts.caissier.uid });
  const { page, context } = await f.session(browser, role, {}, undefined, async (c) => { await serveApi(c); await retarderDonnees(c, 1200); await c.addInitScript(surveiller); });
  await page.setViewportSize({ width: w, height: h });
  const accueil = nav(page).filter({ hasText: "Accueil" }).first();
  for (let i = 0; i < 3; i++) { await page.goto(`${origin}/`); if (await accueil.waitFor({ timeout: 90_000 }).then(() => true, () => false)) break; }
  await page.getByRole("button", { name: "Plus tard", exact: true }).first().click({ timeout: 1500 }).catch(() => {});
  await accueil.click();
  const grille = page.getByTestId("sphere-grid").first();
  await grille.waitFor({ timeout: 90_000 });
  await expect(page.locator(".sphere-wait:visible")).toHaveCount(0, { timeout: 90_000 });
  await page.waitForTimeout(4000);
  const autre = nav(page).filter({ hasText: /^(Élèves|Écoles|Cours|Mes cours|Enseignants|Profs|Contrôle)/ }).first();
  const avant = await grille.innerText();
  const debut = await lire(page);
  const images: string[] = [];
  for (let tour = 1; tour <= TOURS; tour++) {
    await autre.click(); await page.waitForTimeout(500);
    await accueil.click(); await grille.waitFor({ timeout: 10_000 });
    images.push((await page.screenshot({ type: "jpeg", quality: 60 })).toString("base64"));
    await page.waitForTimeout(500);
  }
  const retours = await lire(page);
  // Flèche ronde de l'en-tête : les chiffres connus restent pendant la relecture.
  await page.getByRole("button", { name: /Actualiser|Recharger|Rafraîchir/i }).filter({ visible: true }).first().click({ timeout: 5000 }).then(() => page.waitForTimeout(6000), () => console.log(`${role} ${w} : flèche non trouvée`));
  const fin = await lire(page);
  const bilan = { role, largeur: w, tours: TOURS, images: fin.images, barresAvant: debut.barres.length, barresRetours: retours.barres.length - debut.barres.length, barresFleche: fin.barres.length - retours.barres.length, argentRetours: retours.argent - debut.argent, argentFleche: fin.argent - retours.argent, blocsGris: { ouverture: debut.blocs, retours: retours.blocs.slice(debut.blocs.length), fleche: fin.blocs.slice(retours.blocs.length) }, montants: fin.montants, journal: fin.journal, cartes: [...new Set(fin.barres)], notes: fin.notes, valeurs: fin.valeurs, avant, apres: await grille.innerText() };
  await writeFile(`${OUT}/${role}-${w}-${ETAPE}.json`, JSON.stringify(bilan, null, 1));
  const planche = await context.newPage();
  await planche.setViewportSize({ width: 1600, height: 900 });
  await planche.setContent(`<body style="margin:12px;font:14px sans-serif"><h2>${role} · ${w} px · ${ETAPE} · 20 retours sur l'Accueil, image prise dès le retour</h2><div style="display:grid;grid-template-columns:repeat(${w === 320 ? 10 : 5},1fr);gap:8px">${images.map((image, index) => `<div>Retour ${index + 1}<img style="width:100%;border:1px solid #888" src="data:image/jpeg;base64,${image}"></div>`).join("")}</div>`);
  await planche.waitForTimeout(400);
  await planche.screenshot({ path: `${OUT}/${role}-${w}-${ETAPE}.jpg`, type: "jpeg", quality: 70, fullPage: true });
  console.log(`${ETAPE} ${role} ${w} : ${bilan.barresRetours} barre(s) grise(s) en ${TOURS} retours, ${bilan.barresFleche} après la flèche, cartes : ${bilan.cartes.join(", ") || "aucune"}`);
  await context.close();
  if (ETAPE === "apres") {
    expect(bilan.barresRetours, "barres grises pendant les 20 retours").toBe(0);
    expect(bilan.barresFleche, "barres grises après la flèche").toBe(0);
    expect(bilan.argentRetours + bilan.argentFleche, "cartes d'argent : montants jamais remplacés par un bloc gris").toBe(0);
    expect(bilan.notes, "notes supprimées").toEqual([]);
    // Données qui ne changent pas : chaque carte et chaque montant n'ont eu qu'une seule valeur, donc jamais un faux 0.
    expect(Object.entries(bilan.valeurs).filter(([, suite]) => suite.length !== 1), "une seule valeur par carte").toEqual([]);
    expect(bilan.montants.length, "montants jamais changés").toBeLessThanOrEqual(1);
    expect(bilan.apres, "mêmes chiffres après les 20 retours").toBe(avant);
  }
});
