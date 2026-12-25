import { mkdir, readFile, writeFile } from "node:fs/promises";
import { expect, test, type Browser } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { outilBarres, type DefautBarre } from "./support/controleBarres";
import { releverMouvements, retarderDonnees, suivreBoutons, type Mouvement } from "./support/mouvements";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// « Les boutons ne doivent plus bouger à l'ouverture d'un écran » (demande de Pacifique, 25/12/2026).
// Les données arrivent en retard ; l'essai ouvre tous les écrans des 15 rôles et compare la place et la largeur de chaque
// bouton avant et après leur arrivée, à 320, 390 et 1440 px. Un écran qui n'a pas fini de charger est une mesure ratée.
// Émulateurs et données fictives uniquement. GitHub coupe le travail en parties (taille et groupe de rôles).
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/boutons-stables";
const TAILLES = (process.env.ACADEA_STABLES_TAILLES || "320,390,1440").split(",").map(Number);
const [PART, PARTS] = (process.env.ACADEA_STABLES_PARTIE || "1/1").split("/").map(Number);
const BUDGET = Number(process.env.ACADEA_STABLES_MS || 420_000);
const DELAI = 900;
// Ordinateur : vraies barres de défilement, elles prennent de la place quand la liste s'allonge. Au téléphone, elles flottent.
test.use({ launchOptions: TAILLES.every((taille) => taille >= 1024) ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {} });

const roles = (process.env.ACADEA_STABLES_ROLES || Object.keys(ROLES).join(",")).split(",").filter((key) => ROLES[key]).filter((_, i) => i % PARTS === PART - 1);
const passages = TAILLES.flatMap((taille) => roles.map((key) => ({ key, taille, nom: `${key}-${taille}` })));
type Trouve = Mouvement & { etape: string };
type Defaut = DefautBarre & { etape: string };
type Bilan = { barres: number; defauts: Defaut[]; vues: number; retards: number; onglets: string[]; rates: string[]; mouvements: Trouve[]; notes: string[]; erreur: string };

async function parcours(browser: Browser, f: Fixture, key: string, taille: number, nom: string): Promise<Bilan> {
  let donnees!: Awaited<ReturnType<typeof retarderDonnees>>;
  const { page, context } = await f.session(browser, key, {}, undefined, async (target) => { await serveApi(target); donnees = await retarderDonnees(target, DELAI); });
  await page.setViewportSize({ width: taille, height: taille < 640 ? 800 : 900 });
  await page.addInitScript(`(${suivreBoutons.toString()})();`);
  await page.addInitScript(`(${outilBarres.toString()})();`);
  let barres = 0; const defauts: Defaut[] = [], vus = new Set<string>();
  const mouvements: Trouve[] = [], rates = new Set<string>(), connus = new Set<string>();
  const noter = (etape: string, list: Mouvement[]) => { for (const item of list) { const cle = [item.sorte, item.fichier, item.avant, item.apres].join("|").replace(/\d+/g, "#"); if (!connus.has(cle)) { connus.add(cle); mouvements.push({ etape, ...item }); } } };
  const stable = {
    controle: async (etape: string) => {
      const vu = await page.evaluate(() => (window as unknown as { __barres: () => { barres: number; defauts: DefautBarre[] } }).__barres());
      barres += vu.barres;
      for (const item of vu.defauts) { const cle = [item.sorte, item.fichier, item.texte].join("|").replace(/\d+/g, "#"); if (!vus.has(cle)) { vus.add(cle); defauts.push({ etape, ...item }); } }
    },
    calme: () => donnees.calme(),
    releve: async (etape: string, charge: boolean) => { noter(etape, await releverMouvements(page).catch(() => [])); if (charge) rates.delete(etape); else rates.add(etape); },
  };
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: `-${taille}`, version: "boutons stables", mesure: "stable", taille, stable, outils: pageTools.toString(), accueil: `${origin}/`,
    onglets: process.env.ACADEA_RECENSEMENT_ONGLETS, noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        const barre = page.locator(".mobile-bottom-navigation__item").first();
        const ouvert = await barre.waitFor({ timeout: 60_000 }).then(() => true, () => false);
        await page.waitForTimeout(2_000);
        if (ouvert && await barre.isVisible()) return;
        console.log(`${nom} : écran non chargé, nouvel essai`);
      }
    } });
  await context.close().catch(() => undefined);
  const { onglets, notes } = JSON.parse(await readFile(`${OUT}/stable-${key}-${taille}.json`, "utf8")) as { onglets: string[]; notes: string[] };
  return { barres, defauts, vues: result.vues, retards: donnees.total, onglets, rates: [...rates], mouvements, notes, erreur: result.erreur };
}

// Largeur, place de côté, défilement et boutons ajoutés : jamais aucun écart permis.
// Hauteur : un bouton placé SOUS une liste ou un message descend quand la liste se remplit. Chaque cas connu est nommé ici.
const SOUS_LES_DONNEES: Array<[RegExp, string]> = [
  [/coordination\/Coordination(Control|Students|Menu)/, "pages « Précédente / Suivante » et lignes sous le tableau"],
  [/menu\/(PersonnelDrawerContent|RubricCatalogPanel|FeeAllocationDrawer|AllocationActionButton)/, "sous la liste du personnel, l'assistant d'activation ou le tableau"],
  [/studies\/(GradePublicationClasses|SchoolCalendarDrawer)|secretary\/SecretaryMedicalTools|parent\/ParentPortal/, "boutons de chaque ligne ou sous le calendrier"],
  [/discipline\/AttendanceSettingsDrawer/, "sous les réglages de chaque classe, remplis une fois les droits connus"],
  [/dashboard\/Dashboard|ui\/SphereGrid/, "Accueil : sous les cartes, les graphiques ou l'alerte « classes sans titulaire »"],
  [/advisors\/(ClassVisitsContent|VisitUi)|platform\/CoordinationAdminActions/, "sous le message affiché après un enregistrement"],
];
const permis = (item: Trouve) => item.sorte === "hauteur" && (Math.abs(item.a - item.de) <= 6 || item.depuis < 100 || SOUS_LES_DONNEES.some(([fichier]) => fichier.test(item.fichier)));

// Deux rangées voisines voulues : des onglets au-dessus du contenu qu'ils changent, ou un champ de formulaire avec son bouton. Aucune autre.
const RANGEES_VOULUES: Array<[RegExp, string]> = [
  [/^Voir la fiche \| Valider \/\/ Tableau de cotes/, "les onglets appartiennent à la fiche ouverte dessous"],
  [/^Lier à un élève \(facultatif\) \/\/ Annuler/, "partie du formulaire à déplier, puis les boutons du formulaire"],
  [/^(Sélectionnez d’abord les classes|Aucune classe titulaire) \/\/ Annuler \| Enregistrer$/, "champ « Titulaire de la classe » du formulaire, puis les boutons du formulaire"],
  [/^Motif \| Ajouter \/\/ Type de sanction \| Ajouter$/, "deux champs différents, chacun avec son bouton"],
  [/\| Ajouter l'option \/\/ Supprimer la catégorie/, "champ à remplir, puis les boutons du bas"],
  [/^Retirer \/\/ .*Ajouter$/, "lien de la ligne, puis un champ à remplir"],
  [/^Annuler \| Enregistrer \/\/ Générer un mot de passe$/, "aide du champ « Mot de passe », dans l'autre partie du tiroir"],
  [/^Campagnes \| (Nouvelle campagne|Modifier) \| Statistiques \/\/ Nouvelle campagne$/, "onglets, puis le bouton à côté du nombre de campagnes"],
];
const voulu = (item: Defaut) => item.sorte === "empilées" && RANGEES_VOULUES.some(([texte]) => texte.test(item.texte));

const results = new Map<string, Promise<Bilan>>();
test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const context = await browser.newContext({ baseURL: origin, serviceWorkers: "block" }), page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await context.close();
  const queue = [...passages], settled = new Map<string, (value: Bilan) => void>();
  for (const { nom } of passages) results.set(nom, new Promise((resolve) => settled.set(nom, resolve)));
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { key, taille, nom } = next;
      const bilan = await (async () => { const f = fixture(); await seed(f); await activerRepartition(f); return parcours(browser, f, key, taille, nom); })()
        .catch((error): Bilan => ({ barres: 0, defauts: [], vues: 0, retards: 0, onglets: [], rates: [], mouvements: [], notes: [], erreur: String(error).slice(0, 900) }));
      await writeFile(`${OUT}/mouvements-${nom}.json`, JSON.stringify(bilan, null, 1));
      console.log(`${nom} : ${bilan.vues} vues, ${bilan.retards} réponses retardées, ${bilan.mouvements.length} mouvements, ${bilan.rates.length} écrans non chargés ${bilan.erreur}`);
      settled.get(nom)!(bilan);
    }
  };
  for (let i = 0; i < 4; i++) void worker();
});

// Un seul test : après un échec, Playwright relance le fichier entier, donc tous les parcours.
test("boutons : une seule ligne, texte entier, icône collée ; même place et même largeur avant et après l'arrivée des données", async () => {
  test.setTimeout(BUDGET + 1_900_000);
  for (const { nom } of passages) {
    const bilan = await results.get(nom)!;
    expect.soft(bilan.erreur, `${nom} : parcours sans arrêt`).toBe("");
    expect.soft(bilan.onglets.length, `${nom} : onglets ouverts`).toBeGreaterThan(0);
    expect.soft(bilan.vues, `${nom} : au moins une vue mesurée par onglet`).toBeGreaterThanOrEqual(bilan.onglets.length);
    // ACADEA_STABLES_ENTIER : mesure longue, chaque écran du rôle doit avoir été atteint avant la fin du temps.
    if (process.env.ACADEA_STABLES_ENTIER) expect.soft(bilan.notes.filter((note) => note.startsWith("Temps fini")), `${nom} : parcours entier`).toEqual([]);
    expect.soft(bilan.retards, `${nom} : données vraiment retardées`).toBeGreaterThan(bilan.onglets.length);
    expect.soft(bilan.rates, `${nom} : mesures ratées (écran non chargé)`).toEqual([]);
    expect.soft(bilan.barres, `${nom} : barres de boutons mesurées`).toBeGreaterThan(0);
    expect.soft(bilan.defauts.filter((item) => !voulu(item)).map((item) => `${item.etape} : ${item.sorte} « ${item.texte} » ${item.detail} ${item.fichier}`), `${nom} : une ligne, texte entier, même police, icône collée`).toEqual([]);
    expect.soft(bilan.mouvements.filter((item) => !permis(item)).map((item) => `${item.etape} : ${item.sorte} « ${item.avant} » → « ${item.apres} » (${item.de} → ${item.a} px) ${item.fichier}`), `${nom} : boutons qui bougent sans geste`).toEqual([]);
  }
});
