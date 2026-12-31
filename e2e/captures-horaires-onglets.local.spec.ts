import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { parcourirRangee } from "./support/rangeeBoutons";

// Nouvel écran Horaires (maquette acceptée par Pacifique, 31/12/2026) : « En cours », « En préparation », « Historique »,
// et « Publier » à une date. Écran réel, données fictives, sans émulateur. « Non » n'envoie rien ; « Oui » envoie une seule demande.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
test.use({ actionTimeout: 15_000 });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/horaires-onglets";
const TAILLES = [[320, 720], [360, 780], [768, 1024], [1024, 768], [1440, 900]] as const;

async function connecter(page: Page) {
  const envois: Record<string, unknown>[] = [];
  const patch = (file: string, change: (body: string) => string) => page.route((url) => url.pathname.endsWith(file), async (route) => { const response = await route.fetch({ timeout: 90_000 }); await route.fulfill({ response, body: change(await response.text()) }); });
  for (const file of ["/src/modules/studies/hourBlocksClient.ts", "/src/services/provisioning.ts", "/src/services/staffLabels.ts", "/src/modules/studies/timetableWorkflowClient.ts", "/src/modules/studies/timetableChangeClient.ts"])
    await patch(file, (body) => body.replace(/await getCurrentFirebaseIdToken\(\)/g, '"essai"'));
  await patch("/src/modules/leave/useSchoolLeave.ts", (body) => body.replace(/!canUseFirestoreData\(\)/g, "false"));
  await page.route(/\/api\/[a-z-]+(\?.*)?$/, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>, action = String(body.action ?? "");
    if (action === "school-leave") return route.fulfill({ json: { today: "2027-01-06", canEdit: false, pauses: [], leaves: [] } });
    if (action === "hour-blocks-list") return route.fulfill({ json: { blocks: [] } });
    if (action === "staff-labels") return route.fulfill({ json: { labels: { d: { name: "Marie Kasongo", functionLabel: "Directrice des études" } } } });
    if (action.startsWith("timetable")) { envois.push(body); return route.fulfill({ json: { ok: true, changeId: "ch", version: 8, notices: { teachers: 1, parents: 23 } } }); }
    return route.fulfill({ json: {} });
  });
  return envois;
}
const ouvrir = (page: Page, query: string) => page.goto(`/e2e/fixtures/horaire-publie-changement.html?ecran=horaire&${query}`);
const onglet = (page: Page, nom: string) => page.getByRole("tab", { name: nom, exact: true }).click();
const bouton = (page: Page, nom: string | RegExp) => page.getByRole("button", { name: nom, exact: typeof nom === "string" }).filter({ visible: true });
/** Rien ne déborde, aucun texte de bouton coupé, aucun code technique. */
async function photo(page: Page, nom: string, width: number) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${nom}-${width}.png`, fullPage: !await page.getByRole("dialog").count() });
  const vu = await page.evaluate(() => {
    const haut = [...document.querySelectorAll<HTMLElement>("[role=dialog]")].at(-1) ?? document.body;
    const coupes = [...haut.querySelectorAll<HTMLElement>("button, h1, h2, h3, h4, p")].filter((el) => el.offsetParent && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline").map((el) => el.textContent?.trim());
    const dehors = [...haut.querySelectorAll<HTMLElement>("*")].filter((el) => el.offsetParent && !el.closest("[data-button-bar], table") && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.outerHTML.slice(0, 120));
    return { page: document.documentElement.scrollWidth - innerWidth, coupes, dehors, texte: document.body.innerText };
  });
  expect.soft(vu.page, `${nom} à ${width} : la page ne déborde pas`).toBeLessThanOrEqual(0);
  expect.soft(vu.coupes, `${nom} à ${width} : texte coupé`).toEqual([]);
  expect.soft(vu.dehors, `${nom} à ${width} : hors de l'écran`).toEqual([]);
  expect.soft(vu.texte, `${nom} : aucun code technique`).not.toMatch(/undefined|\bnull\b|NaN|PUBLISHED|\bVALID\b|DRAFT|scheduled|study_director|\d{4}-\d{2}-\d{2}|monday/);
}
/** La rangée « Voir l'horaire | Classe | PDF » : une ligne, tout visible en défilant, et pas de vide à droite. */
async function rangee(page: Page, nom: string, width: number) {
  const bar = page.locator("[data-button-bar]").filter({ has: page.locator(".pdf-export-button") });
  // La mesure regarde ce qui est sous le doigt : la rangée doit être à l'écran (elle est plus bas avec les polices de GitHub).
  await bar.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const vu = await parcourirRangee(bar);
  expect.soft(vu, `${nom} à ${width}`).toMatchObject({ jamaisEntiers: [], defauts: [], signe: true, boutons: ["Mode d’affichage", "Filtrer l’horaire", "PDF"] });
  // Ordinateur : « PDF » garde la largeur de son texte, les filtres remplissent le reste.
  if (width >= 640) expect.soft((await bar.locator(".pdf-export-button").boundingBox())!.width, `${nom} à ${width} : largeur de « PDF »`).toBeLessThan(120);
  const place = await bar.evaluate((node) => { const cadre = node.getBoundingClientRect(), boites = [...node.querySelectorAll("select, button")].map((el) => el.getBoundingClientRect()); return { vide: node.scrollWidth > node.clientWidth + 1 ? 0 : cadre.right - Math.max(...boites.map((box) => box.right)), hauteurs: Math.max(...boites.map((box) => box.height)) - Math.min(...boites.map((box) => box.height)), bas: Math.max(...boites.map((box) => box.bottom)) - Math.min(...boites.map((box) => box.bottom)) }; });
  expect.soft(Math.max(place.vide, place.hauteurs, place.bas), `${nom} à ${width} : largeur et hauteurs ${JSON.stringify(place)}`).toBeLessThanOrEqual(1);
}

for (const [width, height] of TAILLES) {
  test(`horaires, les trois onglets et publier à une date, ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
    const envois = await connecter(page);
    await ouvrir(page, "publie=groupe");
    // L'écran s'ouvre sur l'horaire que l'école suit, jamais sur le brouillon.
    await expect(page.getByRole("heading", { name: "Horaire en cours, depuis le lundi 07/09/2026" })).toBeVisible({ timeout: 45_000 });
    await expect(bouton(page, "Publier")).toHaveCount(0);
    await expect(bouton(page, "Revenir à l’ancien horaire")).toBeEnabled();
    await photo(page, "1-en-cours", width); await rangee(page, "en cours", width);
    await onglet(page, "En préparation");
    await expect(page.getByRole("heading", { name: "Pas encore utilisé par l’école" })).toBeVisible();
    await expect(page.getByText(/L’école suit toujours l’horaire du lundi 07\/09\/2026/)).toBeVisible();
    await photo(page, "2-en-preparation", width); await rangee(page, "en préparation", width);
    await bouton(page, "Publier").click();
    const fenetre = page.getByRole("dialog", { name: /Publier cet horaire/ });
    await expect(fenetre.getByText(/Le nouvel horaire commence le lundi 11\/01\/2027/)).toBeVisible();
    await expect(fenetre.getByText("Il reste valable jusqu’au dimanche 10/01/2027. Vous pourrez y revenir.")).toBeVisible();
    await expect(fenetre.locator("[data-what-changes]")).toContainText("Jean KABEYA");
    await photo(page, "3-publier", width);
    const boites = await Promise.all(["Non", "Oui, publier"].map((nom) => fenetre.getByRole("button", { name: nom, exact: true }).boundingBox()));
    expect(Math.abs(boites[0]!.width - boites[1]!.width), "boutons de largeur égale").toBeLessThanOrEqual(1);
    await fenetre.locator("[data-drawer-body]").evaluate((node) => node.scrollTo(0, node.scrollHeight));
    await photo(page, "3-publier-bas", width);
    // Deux phrases à comparer par Pacifique : la sienne (celle de l'écran), puis une plus courte, posée seulement pour l'image.
    const cadre = fenetre.getByText("Il reste valable jusqu’au dimanche 10/01/2027. Vous pourrez y revenir."), phrase = await cadre.innerText();
    await cadre.evaluate((node) => { node.textContent = "Il sert jusqu’au 10/01/2027. Vous pourrez y revenir."; });
    await photo(page, "3-publier-bas-phrase-courte", width);
    await page.getByRole("dialog").locator("p").filter({ hasText: "Il sert jusqu’au" }).evaluate((node, text) => { node.textContent = text; }, phrase);
    // Aujourd'hui est refusé avant tout envoi.
    await fenetre.locator("[data-drawer-body]").evaluate((node) => node.scrollTo(0, 0));
    await fenetre.getByLabel("Date de départ").first().fill("06012027");
    await expect(fenetre.getByText(/commence demain au plus tôt/)).toBeVisible();
    await expect(fenetre.getByRole("button", { name: "Oui, publier" })).toBeDisabled();
    await fenetre.getByLabel("Date de départ").first().fill("18012027");
    await fenetre.getByRole("button", { name: "Non", exact: true }).click();
    await expect(fenetre).toHaveCount(0);
    expect(envois, "« Non » n'envoie rien").toEqual([]);
    await bouton(page, "Publier").click();
    await fenetre.getByRole("button", { name: "Oui, publier" }).click();
    await expect(page.getByText(/Changement publié.*1 enseignant et 23 parents/)).toBeVisible();
    expect(envois).toMatchObject([{ action: "timetable-change-publish", effectiveFrom: "2027-01-11", baseIds: ["v5-c", "v5-s"], restoreIds: ["v7-c", "v7-s"] }]);

    await onglet(page, "Historique");
    const lignes = page.locator("main li h3");
    await expect(lignes).toHaveText(["Lundi 30/11/2026", "Du 01/09/2026 au 06/09/2026", "Vendredi 28/08/2026"]);
    await photo(page, "4-historique", width);
    await bouton(page, /Regarder : Ancien horaire/).click();
    await expect(page.getByRole("heading", { name: "Ancien horaire, du 01/09/2026 au 06/09/2026" })).toBeVisible();
    await photo(page, "5-ancien-horaire", width); await rangee(page, "ancien horaire", width);
    await bouton(page, "Retour à la liste").click();
    await bouton(page, /Regarder : Brouillon/).click();
    await expect(bouton(page, "Reprendre cet horaire")).toHaveCount(0);
  });

  test(`horaires, revenir, changement prévu et brouillon, ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
    const envois = await connecter(page);
    await ouvrir(page, "etat=libre");
    await expect(bouton(page, "Revenir à l’ancien horaire")).toBeEnabled({ timeout: 45_000 });
    await expect(page.getByText("Il a servi du 07/09/2026 au 30/11/2026.")).toBeVisible();
    await bouton(page, "Revenir à l’ancien horaire").click();
    const fenetre = page.getByRole("dialog", { name: /Revenir à l’ancien horaire/ });
    await expect(fenetre.getByText(/L’ancien horaire recommence le lundi 11\/01\/2027/)).toBeVisible();
    await photo(page, "6-revenir", width);
    await fenetre.getByRole("button", { name: "Oui, revenir" }).click();
    await expect.poll(() => envois).toMatchObject([{ action: "timetable-change-publish", restoreIds: ["v3-c", "v3-s"], baseIds: ["v4-c", "v4-s"] }]);
    await onglet(page, "En préparation");
    await expect(page.getByRole("heading", { name: "Rien en préparation" })).toBeVisible();
    await expect(bouton(page, "Modifier l’horaire en cours")).toBeEnabled();
    await photo(page, "7-rien-en-preparation", width);

    await ouvrir(page, "etat=prevu");
    await expect(page.getByRole("heading", { name: "Nouvel horaire à partir du lundi 11/01/2027" })).toBeVisible({ timeout: 45_000 });
    await photo(page, "8-changement-prevu", width);
    await bouton(page, "Voir le nouvel horaire").click();
    await expect(page.getByText(/Vous voyez le nouvel horaire/)).toBeVisible();

    await ouvrir(page, "publie=brouillon");
    await expect(page.getByRole("tab", { name: "En préparation" })).toBeVisible({ timeout: 45_000 });
    await onglet(page, "En préparation");
    await expect(bouton(page, "Continuer ce travail")).toBeEnabled();
    await expect(bouton(page, "Publier")).toBeDisabled();
    await expect(bouton(page, "Valider")).toBeDisabled();
    await photo(page, "9-brouillon", width);
    await bouton(page, "Vérifier").click();
    await expect(page.getByText("Horaire vérifié sans conflit")).toBeVisible();
    await expect(bouton(page, "Valider")).toBeEnabled();
    await expect(bouton(page, "Publier")).toBeDisabled();
  });

  test(`historique, l'original d'une copie numérotée reste montré, ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
    const envois = await connecter(page);
    for (const [cas, nom, etiquette, note] of [["copie-utilisee", "11-deja-utilise", "Déjà utilisé", "Déjà utilisé, depuis le lundi 04/01/2027."], ["copie-prevue", "12-deja-prevu", "Déjà prévu", "L’école le suivra à partir du lundi 11/01/2027."]] as const) {
      await ouvrir(page, `publie=${cas}`);
      await expect(page.getByRole("tab", { name: "Historique" })).toBeVisible({ timeout: 45_000 });
      await onglet(page, "En préparation");
      await expect(page.getByRole("heading", { name: "Rien en préparation" })).toBeVisible();
      await onglet(page, "Historique");
      const carte = page.getByRole("listitem").filter({ hasText: note });
      await expect(carte).toHaveCount(1);
      await expect(carte.getByText(etiquette, { exact: true })).toBeVisible();
      await expect(carte.getByText(/^Préparé par/)).toHaveCSS("text-align", /^(left|start)$/);
      await photo(page, nom, width);
      await carte.getByRole("button", { name: "Regarder" }).click();
      await expect(page.getByText(note, { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Horaire préparé le lundi 28/12/2026" })).toBeVisible();
      await expect(bouton(page, "Reprendre cet horaire")).toHaveCount(0);
      await photo(page, `${nom}-ouvert`, width);
    }
    expect(envois.filter((item) => String((item as { action?: string }).action).startsWith("timetable"))).toEqual([]);
  });
}

const etape = (page: Page, nom: string) => page.locator("li[data-step]").filter({ has: page.getByRole("heading", { name: nom, exact: true }) });
const etapes = async (page: Page) => Promise.all(["Générer", "Vérifier", "Valider", "Publier"].map((nom) => etape(page, nom).getAttribute("data-step")));

for (const [width, height] of TAILLES) test(`horaires, données changées : étapes orange et « Publier » bloqué, ${width}`, async ({ page }) => {
  test.setTimeout(240_000);
  await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
  const envois = await connecter(page), changements = () => envois.filter((item) => String((item as { action?: string }).action).startsWith("timetable"));
  // Rien n'a changé : trois étapes vertes, et « Valider » dit ce qui a été fait.
  await ouvrir(page, "publie=groupe"); await onglet(page, "En préparation");
  await expect(etape(page, "Valider").getByText(/^Validé par Marie Kasongo, Directrice des études le 05\/01\/2027/)).toBeVisible({ timeout: 45_000 });
  expect(await etapes(page)).toEqual(["done", "done", "done", "now"]);
  // Le serveur refuse : des données ont changé entre-temps. L'écran repasse à « À revérifier », rien n'est perdu.
  await page.route("**/api/manage-teacher-grading", (route) => route.request().postDataJSON().action === "timetable-change-publish" ? route.fulfill({ status: 409, json: { code: "stale-timetable", error: "Des données ont changé depuis la vérification. Vérifiez et validez à nouveau cet horaire, puis publiez-le." } }) : route.fallback());
  await bouton(page, "Publier").click();
  await page.getByRole("dialog").getByRole("button", { name: "Oui, publier" }).click();
  await expect(page.getByRole("dialog").getByText(/Des données ont changé depuis la vérification/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Non", exact: true }).click();
  await expect(bouton(page, "Publier")).toBeDisabled();
  expect((await etapes(page)).slice(1)).toEqual(["redo", "redo", "later"]);
  // Une donnée a changé après « Valider ».
  await ouvrir(page, "publie=groupe&donnees=changees"); await onglet(page, "En préparation");
  await expect(etape(page, "Générer").getByText("Des données ont changé. À refaire ou à revérifier.")).toBeVisible({ timeout: 45_000 });
  expect(await etapes(page)).toEqual(["redo", "redo", "redo", "later"]);
  await expect(bouton(page, "Publier")).toBeDisabled(); await expect(bouton(page, "Valider")).toBeDisabled();
  await photo(page, "13-donnees-changees", width);
  await bouton(page, "Vérifier").click();
  expect(await etapes(page)).toEqual(["done", "done", "redo", "later"]);
  await expect(bouton(page, "Publier")).toBeDisabled();
  await photo(page, "14-reverifie", width);
  await bouton(page, "Valider").click();
  await page.getByRole("button", { name: "Confirmer la validation" }).click();
  await expect.poll(changements).toMatchObject([{ action: "timetable-validate", again: true, sourceFingerprint: expect.stringMatching(/^v1-[0-9a-f]{16}$/) }]);
});

for (const [width, height] of TAILLES) test(`horaires, rien du tout, samedi et conflit, ${width}`, async ({ page }) => {
  test.setTimeout(240_000);
  await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
  await connecter(page);
  await ouvrir(page, "publie=vide");
  await expect(page.getByRole("heading", { name: "Aucun horaire en cours" })).toBeVisible({ timeout: 45_000 });
  await photo(page, "15-aucun-horaire", width);
  await onglet(page, "En préparation");
  await expect(page.getByRole("heading", { name: "Rien en préparation" })).toBeVisible();
  await expect(bouton(page, "Générer un horaire")).toBeEnabled();
  await photo(page, "16-aucun-en-preparation", width);
  await onglet(page, "Historique"); await expect(page.getByText("Aucun ancien horaire pour le moment.")).toBeVisible();
  await photo(page, "17-historique-vide", width);

  await ouvrir(page, "publie=groupe&samedi=oui");
  await expect(page.getByRole("heading", { name: /Horaire en cours/ })).toBeVisible({ timeout: 45_000 });
  const samedi = page.getByRole("button", { name: /^Sam/ });
  if (await samedi.count()) await samedi.first().click();
  await expect(page.getByText("08 h 00 – 08 h 50").filter({ visible: true }).first()).toBeVisible();
  await photo(page, "18-samedi", width);

  await ouvrir(page, "publie=conflit"); await onglet(page, "En préparation");
  await bouton(page, "Vérifier").click({ timeout: 45_000 });
  await expect(etape(page, "Vérifier").getByText("Bloqué : des conflits sont à régler.")).toBeVisible();
  expect((await etapes(page)).slice(1)).toEqual(["redo", "later", "later"]);
  await expect(bouton(page, "Valider")).toBeDisabled(); await expect(bouton(page, "Publier")).toBeDisabled();
  await photo(page, "19-conflit", width);
});

// Point 8 de Pacifique : les horaires publiés avant ce lot s'affichent avec les mêmes cours, et ouvrir l'écran n'écrit rien.
for (const [cas, classes] of [["ancien-ecole", { "7ème CTEB": 15, "1ère Humanité": 15 }], ["ancien-section", { "5ème Primaire": 5 }], ["ancien-groupe", { "7ème CTEB": 15, "1ère Humanité": 15 }]] as const) test(`horaire publié avant ce lot (${cas}) : mêmes cours, aucune écriture`, async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const envois = await connecter(page), dehors: string[] = [];
  page.on("request", (request) => { if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(request.url()) && request.method() !== "GET") dehors.push(`${request.method()} ${request.url()}`);
    // Lectures connues de l'écran ; toute autre demande au serveur serait une écriture.
    if (request.method() !== "GET" && new URL(request.url()).pathname.startsWith("/api/") && !["school-leave", "hour-blocks-list", "staff-labels"].includes(String(request.postDataJSON()?.action))) dehors.push(String(request.postData())); });
  await ouvrir(page, `publie=${cas}`);
  await expect(page.getByRole("heading", { name: /Horaire en cours/ })).toBeVisible({ timeout: 45_000 });
  for (const [classe, cours] of Object.entries(classes)) {
    await page.getByLabel("Filtrer l’horaire").selectOption({ label: classe });
    await expect(page.locator("tbody tr").filter({ hasText: "Période" })).toHaveCount(cours);
  }
  for (const nom of ["En préparation", "Historique", "En cours"]) await onglet(page, nom);
  await page.waitForTimeout(1500);
  expect(envois).toEqual([]); expect(dehors).toEqual([]);
});

// Les autres rôles (Administrateur, Secrétaire, Conseiller pédagogique…) regardent l'horaire en cours seulement.
test("horaire en cours, lecture seule des autres rôles", async ({ page }) => {
  test.setTimeout(180_000);
  await mkdir(OUT, { recursive: true });
  const lignes = ["monday", "tuesday"].flatMap((jour) => [["1ère Commerciale et Gestion A", "Comptabilité"], ["7ème CTEB A", "Français"]].map(([classe, matiere], i) => ({ dayOfWeek: jour, periodLabel: `Période ${i + 1} · 08 h 00 – 08 h 50`, startTime: null, classLabel: classe, subjectLabel: matiere, teacherDisplayName: "Jean KABEYA" })));
  await page.route("**/publishedTimetableService.ts*", (route) => route.fulfill({ contentType: "application/javascript", body: `export const canReadPublishedTimetable = () => true; export function subscribeToActivePublishedTimetable(input) { input.onData({ version: 3, rows: ${JSON.stringify(lignes)} }); return () => undefined; }` }));
  for (const [width, height] of TAILLES) {
    await page.setViewportSize({ width, height });
    await page.goto("/e2e/fixtures/defilement-tableaux.html?scene=horaire&theme=clair");
    await page.getByRole("button", { name: /Horaire publié/ }).click({ timeout: 45_000 });
    await expect(page.getByRole("heading", { name: "Horaire en cours", exact: true })).toBeVisible();
    await expect(page.getByRole("tab")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Publier|Modifier|Valider|Revenir/ })).toHaveCount(0);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/10-lecture-seule-${width}.png` });
    const vu = await parcourirRangee(page.locator("[data-button-bar]").filter({ has: page.locator(".pdf-export-button") }));
    expect.soft(vu, `lecture seule à ${width}`).toMatchObject({ jamaisEntiers: [], defauts: [], ...(width < 640 ? { signe: true } : {}), boutons: ["Type de filtre", "Valeur du filtre", "Réinitialiser", "PDF"] });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
