import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// 23/12/2026 (Pacifique) : « Sanctions » et « Présence manuelle exceptionnelle » du Directeur de discipline, parfaits sur
// TOUTES les tailles de téléphone (320, 360, 390, 412, 430) et à 1440, en clair et en sombre, avec un texte normal et
// agrandi (125 %, comme la taille de police du navigateur). Page d'essai locale, composants réels, données fictives.
// Vérifié à chaque taille : Sanctions sur une seule ligne sans texte coupé ; tiroir des élèves sans rien qui déborde ;
// cases alignées à droite (au moins 44 px) ; « Annuler » | « Enregistrer » moitié-moitié, fixes en bas, sans trou.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");

const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/presence-manuelle-sanctions";
const LARGEURS = [320, 360, 390, 412, 430, 1440] as const;
const THEMES = ["clair", "sombre"] as const;
const TEXTES = (process.env.ACADEA_TEXTES ? process.env.ACADEA_TEXTES.split(",").map(Number) : [100, 125]) as readonly number[];
// Police d'essai plus large (ex. « Verdana ») : reproduit sur un PC Windows les polices plus larges des machines de GitHub.
const POLICE = process.env.ACADEA_POLICE_ESSAI ?? "";
/** Marge exigée (px) entre un texte et la place dont il dispose : les polices changent d'un ordinateur à l'autre. */
const MARGE = 2;
const mesures: Record<string, unknown> = {};

async function ouvrir(page: Page, ecran: "presence" | "sanctions", theme: string, texte: number, largeur: number) {
  await page.setViewportSize({ width: largeur, height: largeur >= 1024 ? 900 : 780 });
  await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  await page.goto(`/e2e/fixtures/presence-manuelle.html?ecran=${ecran}&theme=${theme}`);
  // Texte agrandi : même effet que la taille de police du navigateur (toutes les tailles en rem suivent).
  if (texte !== 100) await page.addStyleTag({ content: `html { font-size: ${texte}% !important; }` });
  if (POLICE) await page.addStyleTag({ content: `*, *::placeholder { font-family: ${POLICE} !important; }` });
  await page.waitForSelector(ecran === "sanctions" ? "[data-sanctions-barre]" : "[data-presence-manuelle-choix-classe]");
  await page.waitForTimeout(300);
}

/** Largeur du texte affiché dans un champ (valeur choisie ou texte d'aide) comparée à la place disponible. */
function textesCoupes(page: Page, selecteur: string) {
  return page.evaluate(([selector, marge]) => {
    const canvas = document.createElement("canvas").getContext("2d")!;
    return [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(selector)].flatMap((field) => {
      const style = getComputedStyle(field);
      const text = field instanceof HTMLSelectElement ? field.selectedOptions[0]?.textContent ?? "" : field.value || field.placeholder;
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const fleche = field instanceof HTMLSelectElement && style.appearance !== "none" ? 20 : 0;
      const place = field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - fleche;
      const largeur = canvas.measureText(text).width;
      // Dans la barre commune, la largeur suit le texte (field-sizing) : elle ne dépend plus de la police, donc sans marge.
      const exigee = field.closest("[data-button-bar]") && style.getPropertyValue("field-sizing") === "content" ? -0.5 : marge;
      return largeur + exigee > place ? [`${text} (${Math.round(largeur)} > ${Math.round(place)})`] : [];
    });
  }, [selecteur, MARGE] as const);
}

/** Boutons dont le texte passe sur deux lignes ou dépasse (« Tout cocher » coupé en deux, par exemple). */
function boutonsSurDeuxLignes(page: Page, zone: string) {
  return page.evaluate((selector) => [...document.querySelectorAll<HTMLButtonElement>(`${selector} button`)].filter((button) => {
    if (!button.getBoundingClientRect().width) return false;
    // Seul le texte visible compte (le mot caché pour les lecteurs d'écran, comme « PDF » sous l'icône, est ignoré).
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    const lignes = new Set<number>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || getComputedStyle(node.parentElement!).position === "absolute") continue;
      const range = document.createRange(); range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.width > 0.5) lignes.add(Math.round(rect.top + rect.height / 2));
    }
    return lignes.size > 1;
  }).map((button) => button.textContent?.trim() ?? ""), zone);
}

function mesureSanctions(page: Page) {
  return page.evaluate(() => {
    const barre = document.querySelector("[data-sanctions-barre]")!;
    const nouvelle = document.querySelector("[data-sanctions-nouvelle]")!.getBoundingClientRect();
    // Au téléphone (24/12/2026) : la recherche seule sur sa ligne, puis la barre commune (statut, classe, PDF).
    const commune = barre.querySelector("[data-button-bar]");
    const enfants = [...(commune ?? barre).children].map((el) => el.getBoundingClientRect());
    const pdf = barre.querySelector("button")!;
    const pdfTexteVisible = pdf.innerText.includes("PDF");
    return {
      elements: enfants.length,
      uneLigne: enfants.every((rect) => Math.abs(rect.top - enfants[0].top) <= 1),
      nouvelleAuDessus: nouvelle.bottom <= barre.getBoundingClientRect().top,
      nouvellePleineLargeur: Math.abs(nouvelle.width - barre.getBoundingClientRect().width) <= 1,
      pdfTexteVisible,
      boutonsCoupes: [...document.querySelectorAll("[data-discipline-sanctions] button")].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent?.trim()),
      debordePage: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

function mesureTiroir(page: Page) {
  return page.evaluate(() => {
    const panneau = document.querySelector<HTMLElement>("[data-drawer-panel]")!;
    const corps = document.querySelector<HTMLElement>("[data-drawer-body]")!;
    const pied = document.querySelector<HTMLElement>("[data-drawer-foot]")!.getBoundingClientRect();
    const [annuler, enregistrer] = [...document.querySelectorAll("[data-presence-manuelle-pied] button")].map((b) => b.getBoundingClientRect());
    const liste = document.querySelector("[data-presence-manuelle-liste]")?.getBoundingClientRect();
    const cases = [...document.querySelectorAll("[data-presence-manuelle-eleve] > span:last-child")].map((el) => el.getBoundingClientRect());
    const noms = [...document.querySelectorAll<HTMLElement>("[data-presence-manuelle-eleve] > span:first-child > span:first-child")];
    const fond = parseFloat(getComputedStyle(panneau).paddingBottom);
    return {
      debordePanneau: panneau.scrollWidth - panneau.clientWidth,
      debordeCorps: corps.scrollWidth - corps.clientWidth,
      debordePage: document.documentElement.scrollWidth - window.innerWidth,
      casesADroite: liste ? cases.every((rect) => Math.abs(rect.right - liste.right) <= 2) : true,
      casesAlignees: cases.every((rect) => Math.abs(rect.left - (cases[0]?.left ?? rect.left)) <= 1),
      casesAuMoins44: cases.every((rect) => rect.width >= 44 && rect.height >= 44),
      nomsCoupesProprement: noms.every((el) => el.scrollWidth <= el.clientWidth + 1 || getComputedStyle(el).textOverflow === "ellipsis"),
      // Barre de boutons (décision de Pacifique, 24/12/2026) : au téléphone, moitié-moitié dès que le texte le plus long tient
      // dans une moitié ; sinon chaque bouton garde son texte entier. Toujours sur la même ligne.
      boutonsMoitie: Boolean(annuler && enregistrer) && Math.abs(annuler.top - enregistrer.top) <= 1
        && (Math.abs(annuler.width - enregistrer.width) <= 1 || window.innerWidth < 640 && [...panneau.querySelectorAll("[data-presence-manuelle-pied] > button")].some((button) => {
          const range = document.createRange(); range.selectNodeContents(button);
          const style = getComputedStyle(button);
          const besoin = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce((somme, valeur) => somme + parseFloat(valeur), range.getBoundingClientRect().width);
          return besoin > (annuler.width + enregistrer.width) / 2 + 1;
        })),
      piedEnBas: Math.abs(panneau.getBoundingClientRect().bottom - fond - pied.bottom) <= 2,
      corpsJusquAuPied: corps.getBoundingClientRect().bottom <= pied.top + 1,
      boutonsCoupes: [...panneau.querySelectorAll("button")].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent?.trim()),
    };
  });
}

async function ouvrirClasse(page: Page, debut: string) {
  const valeur = await page.evaluate((text) => [...document.querySelectorAll<HTMLOptionElement>("[data-presence-manuelle-choix-classe] option")].find((option) => option.textContent?.startsWith(text))?.value, debut);
  await page.locator("[data-presence-manuelle-choix-classe]").selectOption(valeur!);
  await page.waitForSelector("[data-drawer-panel]");
  await page.waitForTimeout(250);
}

const bouton = (page: Page, texte: string) => page.locator("[data-drawer-panel] button", { hasText: texte }).first();

test("Sanctions et présence manuelle : 5 tailles de téléphone et l'ordinateur, texte normal et agrandi", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  for (const theme of THEMES) for (const texte of TEXTES) for (const largeur of LARGEURS) {
    const nom = `${largeur}-${theme}-texte${texte}`;
    const context = await browser.newContext({ colorScheme: theme === "sombre" ? "dark" : "light" });
    const page = await context.newPage();

    // 1. Sanctions : « Nouvelle sanction » seul au-dessus ; recherche, Tous, Classes et PDF sur UNE ligne, rien de coupé.
    await ouvrir(page, "sanctions", theme, texte, largeur);
    const sanctions = { ...(await mesureSanctions(page)), surDeuxLignes: await boutonsSurDeuxLignes(page, "[data-discipline-sanctions] > div:first-child"), textesCoupes: await textesCoupes(page, "[data-sanctions-barre] input, [data-sanctions-barre] select") };
    await page.screenshot({ path: join(OUT, `sanctions-${nom}.png`) });
    expect(sanctions, `Sanctions ${nom}`).toMatchObject({ elements: largeur < 640 ? 3 : 4, uneLigne: true, nouvelleAuDessus: true, nouvellePleineLargeur: true, pdfTexteVisible: true, boutonsCoupes: [], surDeuxLignes: [], textesCoupes: [] });
    expect(sanctions.debordePage, `Sanctions ${nom}`).toBeLessThanOrEqual(0);

    // 2. Présence : la carte ne garde que « Choisir une classe ».
    await ouvrir(page, "presence", theme, texte, largeur);
    await page.evaluate(() => [...document.querySelectorAll("h2")].find((el) => el.textContent?.includes("Présence manuelle exceptionnelle"))?.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: join(OUT, `presence-carte-${nom}.png`) });
    expect(await textesCoupes(page, "[data-presence-manuelle-choix-classe]"), `Carte ${nom}`).toEqual([]);

    // 3. Tiroir de la classe : Enregistrer grisé sans élève ; Tout cocher ; décocher à la main ; compteur.
    await ouvrirClasse(page, "1ère");
    await expect(page.locator("[data-presence-manuelle-enregistrer]")).toBeDisabled();
    await bouton(page, "Tout cocher").click();
    await expect(page.locator("[data-presence-manuelle-compteur]")).toContainText("11 élèves cochés");
    await page.locator("[data-presence-manuelle-eleve] input").nth(2).uncheck();
    await expect(page.locator("[data-presence-manuelle-compteur]")).toContainText("10 élèves cochés");
    await expect(page.locator("[data-presence-manuelle-enregistrer]")).toBeEnabled();
    const tiroir = { ...(await mesureTiroir(page)), surDeuxLignes: await boutonsSurDeuxLignes(page, "[data-drawer-panel]") };
    await page.screenshot({ path: join(OUT, `tiroir-coches-${nom}.png`) });
    expect(tiroir, `Tiroir ${nom}`).toMatchObject({ casesADroite: true, casesAlignees: true, casesAuMoins44: true, nomsCoupesProprement: true, boutonsMoitie: true, piedEnBas: true, corpsJusquAuPied: true, boutonsCoupes: [], surDeuxLignes: [] });
    expect(Math.max(tiroir.debordePanneau, tiroir.debordeCorps, tiroir.debordePage), `Tiroir ${nom}`).toBeLessThanOrEqual(0);
    // Liste en bas : date, statut et motif sous les élèves, toujours dans la largeur.
    await page.locator("[data-presence-manuelle-champs]").scrollIntoViewIfNeeded();
    expect(await textesCoupes(page, "[data-presence-manuelle-champs] select"), `Champs ${nom}`).toEqual([]);
    await page.screenshot({ path: join(OUT, `tiroir-champs-${nom}.png`) });
    await bouton(page, "Tout décocher").click();
    await expect(page.locator("[data-presence-manuelle-compteur]")).toContainText("0 élève coché");
    await expect(page.locator("[data-presence-manuelle-enregistrer]")).toBeDisabled();

    // 4. Fermeture avec des élèves cochés : question avant d'abandonner.
    await bouton(page, "Tout cocher").click();
    await bouton(page, "Annuler").click();
    await expect(page.getByRole("alertdialog", { name: "Abandonner la saisie ?" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `tiroir-question-fermer-${nom}.png`) });
    // 24/12/2026 : « Continuer » | « Abandonner » sur une ligne, texte entier dans son bouton ; la barre ne sort pas de la question,
    // et si elle défile (texte agrandi), le fondu le montre.
    expect(await boutonsSurDeuxLignes(page, "[data-presence-manuelle-question]"), `Question ${nom}`).toEqual([]);
    expect(await page.locator("[data-presence-manuelle-question] [role=alertdialog]").evaluate((question) => {
      const cadre = question.getBoundingClientRect();
      const boutons = [...question.querySelectorAll("button")].map((button) => {
        const range = document.createRange(); range.selectNodeContents(button);
        const texte = range.getBoundingClientRect(), place = button.getBoundingClientRect();
        return { nom: button.textContent, haut: Math.round(place.top), entier: texte.left >= place.left - 0.5 && texte.right <= place.right + 0.5 };
      });
      const barre = question.querySelector<HTMLElement>("[data-button-bar]")!;
      return { noms: boutons.map((item) => item.nom), uneLigne: new Set(boutons.map((item) => item.haut)).size === 1, entiers: boutons.every((item) => item.entier), dedans: barre.getBoundingClientRect().right <= cadre.right + 0.5, fondu: Boolean(barre.dataset.more) === barre.scrollWidth > barre.clientWidth + 1 };
    }), `Question ${nom}`).toEqual({ noms: ["Continuer", "Abandonner"], uneLigne: true, entiers: true, dedans: true, fondu: true });
    // Retour d'un seul niveau (règle commune 1.96.6) : le Retour du téléphone et Échap (même chemin que la ✕ du tiroir,
    // couverte par le voile de la question) ferment la question seule ; le tiroir reste ouvert, les élèves restent cochés.
    await page.evaluate(() => history.back());
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.locator("[data-presence-manuelle-compteur]")).toContainText("11 élèves cochés");
    await bouton(page, "Annuler").click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.locator("[data-drawer-panel]")).toHaveCount(1);
    await bouton(page, "Annuler").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Abandonner" }).click();
    await expect(page.locator("[data-drawer-panel]")).toHaveCount(0);

    // 5. Classe sans élève : message clair.
    await ouvrirClasse(page, "3ème");
    await expect(page.locator("[data-presence-manuelle-vide]")).toBeVisible();
    expect((await mesureTiroir(page)).piedEnBas, `Classe vide ${nom}`).toBe(true);
    await page.screenshot({ path: join(OUT, `tiroir-classe-vide-${nom}.png`) });
    await bouton(page, "Annuler").click();

    mesures[nom] = { sanctions, tiroir };
    await context.close();
  }
  await writeFile(join(OUT, "mesures.json"), JSON.stringify(mesures, null, 2));
});

test("élève déjà marqué : indiqué, sa présence n'est jamais remplacée, les autres sont enregistrés", async ({ page }) => {
  await ouvrir(page, "presence", "clair", 100, 390);
  await ouvrirClasse(page, "1ère");
  await page.locator("[data-presence-manuelle-champs] input[type=date]").fill("2026-12-22");
  await expect(page.locator("[data-presence-manuelle-deja]").first()).toContainText("Déjà marqué : ");
  await bouton(page, "Tout cocher").click();
  await page.locator("[data-presence-manuelle-champs] select").nth(1).selectOption("panne du terminal");
  await page.locator("[data-presence-manuelle-enregistrer]").click();
  const question = page.getByRole("alertdialog", { name: "Élèves déjà marqués" });
  await expect(question).toContainText("8 élèves déjà marqués ce jour-là");
  await expect(question).toContainText("Leur présence est gardée telle quelle");
  await page.screenshot({ path: join(OUT, "tiroir-deja-marques-390-clair.png") });
  await question.getByRole("button", { name: "Enregistrer" }).click();
  // Seuls les 3 élèves sans présence ce jour-là sont envoyés, avec la source « manuel » ajoutée par le portail.
  const envoyes = await page.evaluate(() => (window as unknown as { __enregistrees: { studentId: string; status: string; manualReason: string }[] }).__enregistrees);
  expect(envoyes.map((item) => item.studentId).sort()).toEqual(["eleve-7", "eleve-8", "eleve-9"]);
  expect(envoyes[0]).toMatchObject({ status: "present", manualReason: "panne du terminal" });
  await expect(page.locator("[data-drawer-panel]")).toHaveCount(0);
  await expect(page.locator("[data-presence-manuelle-message]")).toHaveText("3 présences enregistrées.");
});
