import { mkdir, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { ROLES, seed, serveApi } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";

// Liste des élèves sans colonne « Archivage » (décision de Pacifique, 31/12/2026) : un élève actif et deux élèves archivés (motif
// court, motif long), pour chaque rôle qui voit la liste, à 320, 360, 1024 et 1440 px. Émulateurs et noms fictifs uniquement.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/colonne-archivage";
const LARGEURS = [[320, 720], [360, 780], [1024, 768], [1440, 900]] as const;
const CLES = (process.env.ACADEA_ARCHIVAGE_ROLES || "administrateur,secretaire,directeur-etudes,prefet,coordination,sous-coordination").split(",").filter((key) => ROLES[key]);
const LONG = "Déménagement de la famille dans une autre province, dossier remis au parent";

test("liste des élèves : tout est dans « Statut », sans colonne « Archivage »", async ({ browser }) => {
  test.setTimeout(1_800_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  // Site encore froid : la première page est préparée avant toute connexion.
  const froid = await browser.newPage();
  await froid.goto(`${origin}/login`, { timeout: 280_000 }); await froid.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await froid.close();
  const f = fixture();
  await seed(f);
  const mesures: Record<string, unknown> = {};
  try {
    const modele = (await f.db.collection("students").where("schoolId", "==", f.school).where("schoolYearId", "==", f.year).where("className", "==", "1ère Humanité").limit(1).get()).docs[0].data();
    const depart = { status: "TRANSFERRED", searchArchived: true, deletedAt: "2026-12-30T13:09:00.000Z" };
    for (const [index, extra] of [{ nom: "Aaactif" }, { nom: "Aabandon", ...depart, exitReason: "Abandon", exitReasonDetails: "Abandon" }, { nom: "Aautre", ...depart, exitReason: "Autre", exitReasonDetails: LONG }].entries()) {
      const id = `archivage-${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...modele, id, matricule: `ESSAI-ARCH-${index}`, postnom: "Fictif", prenom: "Élève", sortName: `${extra.nom.toLowerCase()} fictif eleve`, ...extra });
    }
    for (const key of CLES) {
      let session: Awaited<ReturnType<typeof f.session>> | undefined;
      for (let essai = 1; !session; essai += 1) {
        try { session = await f.session(browser, key, {}, undefined, (target) => serveApi(target)); } catch (error) { if (essai >= 3) throw error; }
      }
      const { page, context } = session;
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${origin}/`);
        await page.getByRole("navigation").getByRole("button", { name: "Élèves", exact: true }).first().click({ timeout: 90_000 });
        // Le tableau des élèves seulement : à la Coordination, un autre tableau peut être dans la page.
        const tableau = page.locator("main table").filter({ hasText: "Aaactif" });
        const ligne = (nom: string) => tableau.locator("tbody tr", { hasText: nom });
        await expect(ligne("Aaactif")).toBeVisible({ timeout: 90_000 });
        for (const [width, height] of LARGEURS) {
          const ou = `${key}-${width}`;
          await page.setViewportSize({ width, height });
          await page.evaluate((type) => { Object.defineProperty(screen, "orientation", { configurable: true, get: () => ({ type: `${type}-primary`, angle: 0, addEventListener() {}, removeEventListener() {} }) }); dispatchEvent(new Event("resize")); }, height > width ? "portrait" : "landscape");
          await page.waitForTimeout(900);
          const titres = (await tableau.locator("thead th").allTextContents()).map((text) => text.trim());
          expect.soft(titres, `${ou} : plus de colonne « Archivage »`).not.toContain("Archivage");
          const cellule = (nom: string) => ligne(nom).locator("td").nth(titres.indexOf("Statut"));
          expect.soft(await cellule("Aaactif").innerText(), `${ou} : élève actif`).toBe("Actif");
          for (const [nom, motif] of [["Aabandon", "Abandon"], ["Aautre", LONG]]) expect.soft((await cellule(nom).innerText()).replace(/\s+/g, " "), `${ou} : ${nom}`).toBe(`Archivé ${motif} · 30/12/2026`);
          const lu = await tableau.evaluate((table) => {
            return { page: document.documentElement.scrollWidth - innerWidth, colonnes: [...table.querySelectorAll("thead th")].map((th) => `${th.textContent} ${Math.round(th.getBoundingClientRect().width)}`),
              deborde: [...table.querySelectorAll<HTMLElement>("[data-statut-archive]")].filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > el.closest("td")!.getBoundingClientRect().right + 1).length };
          });
          mesures[ou] = lu;
          expect.soft(lu.page, `${ou} : la page ne défile pas de côté`).toBeLessThanOrEqual(0);
          expect.soft(lu.deborde, `${ou} : motif qui dépasse de sa case`).toBe(0);
          // Le tableau au milieu de l'écran, « Statut » visible au téléphone.
          await ligne("Aautre").evaluate((el) => el.scrollIntoView({ block: "center" }));
          await cellule("Aautre").evaluate((el, small) => { const box = el.closest(".overflow-x-auto")!; box.scrollLeft = small ? el.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft - 12 : 0; }, width < 640);
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${OUT}/archivage-${ou}.png` });
        }
      } finally { await context.close().catch(() => undefined); }
    }
  } finally {
    await writeFile(`${OUT}/mesures-archivage.json`, JSON.stringify(mesures, null, 1));
  }
});
