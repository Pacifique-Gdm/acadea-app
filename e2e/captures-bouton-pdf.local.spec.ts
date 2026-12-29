import { mkdir, writeFile } from "node:fs/promises";
import { createCanvas } from "@napi-rs/canvas";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { seed, serveApi } from "./support/ecolesFictives";
import { fixture } from "./support/emulatorRecipe";

// Un seul bouton « PDF » partout (décision de Pacifique, 29/12/2026) : icône et mot « PDF », jamais « Télécharger » ; l'aperçu montre
// le titre, « PDF » et ✕ de même taille. Reçu, bulletin, fiche de présence, rapport et listes, à 320 et 1440. Émulateurs, données fictives.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/bouton-pdf";
const SIZES = [[320, 720], [1440, 900]] as const;
// Le vrai Chromium (pas la version réduite) sait afficher un PDF dans l'aperçu.
test.use({ channel: "chromium" });
const mesures: Record<string, unknown>[] = [];

/** Chaque bouton PDF visible : son texte, son icône, et s'il tient en entier dans l'écran. */
const lire = (page: Page) => page.evaluate(() => [...document.querySelectorAll("button.pdf-export-button, a[data-pdf-download]")].filter((el) => el.getBoundingClientRect().width > 0 && !el.closest(".acadea-pdf")).map((el) => {
  const r = el.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(el); const t = range.getBoundingClientRect();
  return { texte: (el as HTMLElement).innerText.trim(), nom: el.getAttribute("aria-label") ?? "", icone: Boolean(el.querySelector("svg")), largeur: Math.round(r.width), hauteur: Math.round(r.height), entier: t.left >= r.left - 1 && t.right <= r.right + 1 };
}));

async function photo(page: Page, nom: string, cible?: Locator) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(450);
    if (cible) await cible.scrollIntoViewIfNeeded().catch(() => undefined);
    const boutons = await lire(page), debord = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    mesures.push({ nom, width, debord, boutons });
    expect.soft(boutons.length, `${nom} à ${width} : un bouton PDF`).toBeGreaterThan(0);
    for (const bouton of boutons) { expect.soft(bouton.icone && bouton.entier, `${nom} à ${width} : ${JSON.stringify(bouton)}`).toBe(true); expect.soft(bouton.nom).not.toContain("Télécharger"); }
    expect.soft(debord, `${nom} à ${width} : rien ne dépasse`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${OUT}/${nom}-${width}.png` });
  }
}

/** Ouvre le PDF, photographie l'aperçu, vérifie ✕ et « PDF », puis revient. */
async function apercu(page: Page, bouton: Locator, nom: string) {
  await bouton.click();
  const pdf = page.locator("[data-pdf-download]"), croix = page.locator("[data-pdf-close]");
  await expect(pdf).toHaveAttribute("href", /^blob:/, { timeout: 60_000 });
  // Le navigateur d'essai montre parfois une page blanche : le vrai PDF est relu et sa première page dessinée à part.
  const octets = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector<HTMLAnchorElement>("[data-pdf-download]")!.href)).arrayBuffer())));
  const feuille = await (await getDocument({ data: new Uint8Array(octets) }).promise).getPage(1), vue = feuille.getViewport({ scale: 1.2 }), toile = createCanvas(Math.ceil(vue.width), Math.ceil(vue.height));
  expect((await feuille.getTextContent()).items.length, `${nom} : le PDF contient du texte`).toBeGreaterThan(5);
  await feuille.render({ canvasContext: toile.getContext("2d") as never, viewport: vue, canvas: toile as never }).promise;
  await writeFile(`${OUT}/document-${nom}.png`, toile.toBuffer("image/png"));
  await page.waitForTimeout(1500);
  await photo(page, `apercu-${nom}`);
  const [a, b] = [await pdf.boundingBox(), await croix.boundingBox()];
  expect.soft([a?.width, a?.height]).toEqual([b?.width, b?.height]);
  await expect.soft(page.locator(".acadea-pdf-viewer")).not.toContainText(/Télécharger|Fermer/);
  await croix.click();
  await expect(page.locator(".acadea-pdf-viewer")).toHaveCount(0);
}

const onglet = (page: Page, nom: RegExp) => page.locator(".mobile-bottom-navigation__item").filter({ hasText: nom }).first().click();
async function outil(page: Page, nom: RegExp) {
  await onglet(page, /^Menu$/);
  await page.getByPlaceholder("Rechercher un outil…").fill(nom.source.replace(/[^\p{L} /’]/gu, ""));
  await page.getByRole("button", { name: nom }).locator("visible=true").first().click();
}

test("un seul bouton « PDF » : écrans et aperçus", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture(), erreurs: string[] = [];
  const pas = async (nom: string, page: Page, action: () => Promise<void>) => { try { await action(); } catch (error) { erreurs.push(`${nom} : ${String(error).slice(0, 500)}`); await page.screenshot({ path: `${OUT}/echec-${nom}.png` }).catch(() => undefined); await page.goto("/").catch(() => undefined); } };
  try {
    await seed(f);
    const u = (key: string) => `${f.tag}-${key}`;
    await f.put(`personnelPayments/${u("paie")}`, { id: u("paie"), schoolId: f.school, schoolYearId: f.year, beneficiaryId: u("directeur-discipline"), beneficiaryName: "Compte fictif directeur-discipline", beneficiaryJobTitle: "Directeur de discipline", beneficiaryHasAccount: true,
      kind: "salary", periodMonth: 12, periodYear: 2026, paidAt: "2026-12-24", currency: "CDF", reference: "PAIE-001", amount: 500, recoveredAmount: 0, recoveries: [], deduction: 0, deductionReason: "", cnss: 0, tax: 0, netPaid: 500, description: "Salaire fictif", expenseId: u("depense"), createdAt: "2026-12-24T07:00:00.000Z", createdBy: u("administrateur") });
    // PC lent : l'écran de connexion peut dépasser 20 s ; trois essais, sans rien changer aux vérifications.
    const connexion = async (key: string) => { for (let essai = 1; ; essai += 1) try { return await f.session(browser, key, {}, undefined, (target) => serveApi(target)); } catch (error) { if (essai === 3) throw error; } };
    const role = async (key: string, suite: (page: Page) => Promise<void>) => { const s = await connexion(key); try { await s.page.locator(".mobile-bottom-navigation__item").first().waitFor({ timeout: 60_000 }); await suite(s.page); } finally { await s.context.close(); } };
    const pdf = (page: Page) => page.locator("button.pdf-export-button").locator("visible=true");
    await role("administrateur", async (page) => {
      await pas("eleves", page, async () => { await onglet(page, /Élèves/); await pdf(page).first().waitFor(); await photo(page, "eleves"); });
      await pas("controle", page, async () => { await onglet(page, /Contrôle/); await pdf(page).first().waitFor(); await photo(page, "controle"); await page.setViewportSize({ width: 1100, height: 800 }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/controle-1100.png` }); await page.setViewportSize({ width: 1440, height: 900 }); });
      await pas("recu", page, async () => { await page.getByRole("button", { name: "Historique", exact: true }).first().click(); const box = page.getByRole("dialog", { name: "Historique" }); await box.getByTitle("Voir le reçu PDF").first().waitFor(); await photo(page, "historique-recus", box.getByTitle("Voir le reçu PDF").first()); await apercu(page, box.getByTitle("Voir le reçu PDF").first(), "recu"); });
      await page.goto("/");
      for (const [nom, libelle] of [["personnels", /^Personnels/], ["conges", /^Vacances et congés/], ["cas-sociaux", /^Cas sociaux/], ["repartition", /^Répartition des frais/], ["rapport-financier", /^Rapports?/]] as const)
        await pas(nom, page, async () => { await outil(page, libelle); await pdf(page).first().waitFor(); await photo(page, nom, pdf(page).first()); if (nom === "rapport-financier") await apercu(page, pdf(page).first(), "rapport"); await page.goto("/"); });
      await pas("fiche-personnel", page, async () => {
        await outil(page, /^Personnels/); await page.getByRole("button", { name: /Compte fictif enseignant/ }).first().click();
        const fiche = page.getByRole("dialog", { name: /^Personnel — / }), actions = fiche.getByRole("button", { name: "Actions" });
        await expect(actions).toBeEnabled({ timeout: 30_000 }); await photo(page, "fiche-personnel", actions);
        await page.setViewportSize({ width: 320, height: 720 }); await actions.click(); await expect(fiche.getByRole("menuitem", { name: "Archiver" })).toBeInViewport();
        await page.screenshot({ path: `${OUT}/fiche-personnel-menu-320.png` });
      });
    });
    await role("directeur-discipline", async (page) => {
      await pas("presence", page, async () => { await onglet(page, /Présence/); await pdf(page).first().waitFor(); await photo(page, "presence"); await apercu(page, pdf(page).first(), "presence"); });
      await page.goto("/");
      await pas("bulletin", page, async () => { await outil(page, /^Salaire \/ Prime/); await pdf(page).first().waitFor(); await photo(page, "salaire"); await apercu(page, pdf(page).first(), "bulletin"); });
    });
    await role("secretaire", async (page) => {
      await pas("courriers", page, async () => { await onglet(page, /Courrier/); await page.getByTitle("Afficher le PDF").first().waitFor(); await photo(page, "courriers"); });
      await pas("rapports", page, async () => { await onglet(page, /Rapports/); await page.getByTitle("Afficher le PDF").first().waitFor(); await photo(page, "rapports"); await apercu(page, page.getByTitle("Afficher le PDF").first(), "rapport-secretariat"); });
    });
    await role("parent", async (page) => { await pas("parent", page, async () => { await page.getByText(/Eleveh1/).first().click(); await pdf(page).first().waitFor(); await photo(page, "parent-recus", pdf(page).first()); }); });
    await role("enseignant", async (page) => { await pas("visites", page, async () => { await outil(page, /fiches de visite/i); await pdf(page).first().waitFor(); await photo(page, "visites", pdf(page).first()); }); });
  } finally { await writeFile(`${OUT}/mesures.json`, JSON.stringify({ erreurs, mesures }, null, 1)); await f.cleanup().catch(() => undefined); }
  expect(erreurs).toEqual([]);
});
