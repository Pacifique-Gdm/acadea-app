import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { seed, serveApi } from "./support/ecolesFictives";
import { fixture } from "./support/emulatorRecipe";

// Fiches compactes d'un élève et d'un membre du personnel (30/12/2026, « OUI, code les fiches »). Émulateurs locaux, données fictives.
// Administrateur (deux fiches), Secrétaire (élève), Directeur des études (deux fiches), Coordination (personnel) ; le Parent n'ouvre pas ces fiches.
// 320, 360, 390 et 1440 ; clair et sombre ; nom court avec photo et nom très long avec initiale ; actif et archivé.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/fiches-compactes";
const now = "2026-12-30T07:00:00.000Z";
const TAILLES = [[320, 720], [360, 780], [390, 844], [1440, 900]] as const;
const PHOTO = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 100"><rect width="80" height="100" fill="#bfdbfe"/><circle cx="40" cy="42" r="20" fill="#8d5a3b"/><path d="M10 100c0-24 14-34 30-34s30 10 30 34z" fill="#1d4ed8"/></svg>').toString("base64")}`;
const LONG = ["Kabongo-Tshibangu", "Mwamba Ilunga", "Jean-Christophe Emmanuel"] as const;
const COURT = ["Mbuyi", "Ilunga", "Anne"] as const;
const CAS = [["court", "actif"], ["court", "archive"], ["long", "actif"], ["long", "archive"]] as const;
const mesures: Record<string, unknown> = {};

async function theme(page: Page, sombre: boolean) {
  await page.evaluate((d) => { document.documentElement.classList.toggle("dark", d); document.documentElement.classList.toggle("light", !d); document.documentElement.style.colorScheme = d ? "dark" : "light"; }, sombre);
}

/** Haut de fiche visible : statut sous la photo et de sa largeur, nom entier, 8 px avant la croix, rien qui déborde. */
function mesurer(page: Page, croixNom: string) {
  return page.evaluate((label) => {
    const tete = [...document.querySelectorAll<HTMLElement>("[data-fiche-tete]")].find((el) => el.offsetWidth > 0)!;
    const r = (el: Element) => el.getBoundingClientRect();
    const photo = r(tete.querySelector("[data-fiche-photo]")!), statutEl = tete.querySelector<HTMLElement>("[data-fiche-statut]")!, statut = r(statutEl);
    const titre = tete.querySelector<HTMLElement>(".titre-fenetre")!, infos = tete.querySelector<HTMLElement>("[data-fiche-infos]")!;
    const croix = r([...document.querySelectorAll<HTMLElement>("button")].find((el) => el.getAttribute("aria-label") === label && el.offsetWidth > 0)!);
    // Lignes de texte réelles (nom et informations) : distance avec la croix pour celles qui sont à sa hauteur.
    const lignes: DOMRect[] = [];
    for (const el of [titre, ...infos.querySelectorAll("p")]) { const range = document.createRange(); range.selectNodeContents(el); lignes.push(...range.getClientRects()); }
    const ecarts = lignes.filter((l) => l.width > 0 && l.bottom > croix.top && l.top < croix.bottom).map((l) => croix.left - l.right);
    const texte = lignes.filter((l) => l.width > 0);
    const main = document.querySelector("main");
    const css = getComputedStyle(titre), tiroir = document.querySelector<HTMLElement>("[data-drawer-head]");
    return {
      nom: titre.textContent, taille: css.fontSize, lignesDuNom: Math.round(titre.offsetHeight / parseFloat(css.lineHeight)),
      photo: [photo.width, photo.height], statutMemeLargeur: Math.abs(photo.width - statut.width) <= 0.5 && Math.abs(photo.left - statut.left) <= 0.5,
      statutDessous: statut.top - photo.bottom, statutEntier: statutEl.scrollWidth <= statutEl.clientWidth + 1, carteFinitAuStatut: Math.abs(r(tete).bottom - statut.bottom),
      // Demande de Pacifique : le texte commence en haut de la photo et finit au bas du statut.
      hautDuTexte: Math.min(...texte.map((l) => l.top)) - photo.top, basDuTexte: Math.max(...texte.map((l) => l.bottom)) - statut.bottom,
      defilement: Math.max(main?.scrollTop ?? 0, scrollY),
      ecartCroix: ecarts.length ? Math.min(...ecarts) : null,
      coupes: [...tete.querySelectorAll<HTMLElement>("h1,h2,h3,p")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
      deborde: document.documentElement.scrollWidth - innerWidth, barreDuTitre: tiroir ? r(tiroir).height : null,
    };
  }, croixNom);
}

async function photographier(page: Page, nom: string, croix: string, attendu: string) {
  for (const [width, height] of TAILLES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    for (const sombre of [false, true]) {
      await theme(page, sombre);
      await page.waitForTimeout(250);
      const ou = `${nom}-${sombre ? "sombre" : "clair"}-${width}`;
      await page.screenshot({ path: `${OUT}/${ou}.png` });
      const m = await mesurer(page, croix);
      mesures[ou] = m;
      expect.soft(m.nom, `${ou} : nom complet`).toBe(attendu);
      expect.soft(m.lignesDuNom > 2 ? ["15px"] : ["15px", "18px"], `${ou} : 18 px, ou 15 px pour un nom de plus de deux lignes`).toContain(m.taille);
      expect.soft(m.statutMemeLargeur, `${ou} : statut de la largeur de la photo`).toBe(true);
      expect.soft(m.statutDessous, `${ou} : statut juste sous la photo`).toBeLessThanOrEqual(4);
      expect.soft(m.statutDessous, `${ou} : statut sans chevauchement`).toBeGreaterThanOrEqual(0);
      expect.soft(m.statutEntier, `${ou} : statut entier`).toBe(true);
      expect.soft(m.carteFinitAuStatut, `${ou} : la carte finit au bas du statut`).toBeLessThanOrEqual(1);
      expect.soft(Math.abs(m.hautDuTexte), `${ou} : le nom commence en haut de la photo (${m.hautDuTexte})`).toBeLessThanOrEqual(3);
      expect.soft(Math.abs(m.basDuTexte), `${ou} : la dernière ligne finit au bas du statut (${m.basDuTexte})`).toBeLessThanOrEqual(3);
      if (nom.includes("eleve")) expect.soft(m.defilement, `${ou} : fiche ouverte tout en haut`).toBe(0);
      if (m.ecartCroix !== null) expect.soft(m.ecartCroix, `${ou} : 8 px avant la croix`).toBeGreaterThanOrEqual(8);
      expect.soft(m.coupes, `${ou} : texte coupé`).toEqual([]);
      expect.soft(m.deborde, `${ou} : défilement de côté`).toBeLessThanOrEqual(0);
      if (width === 1440 && nom.includes("personnel")) expect.soft(Math.abs((m.barreDuTitre ?? 0) - 56), `${ou} : barre du titre à la hauteur du logo`).toBeLessThanOrEqual(1);
    }
    await theme(page, false);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** Une fiche qui ne s'ouvre pas est un échec, mais les autres sont quand même photographiées. */
async function etape(page: Page, nom: string, ouvrir: () => Promise<void>) {
  try { await ouvrir(); } catch (error) {
    await page.screenshot({ path: `${OUT}/ECHEC-${nom}.png` }).catch(() => undefined);
    expect.soft(String(error).slice(0, 600), `${nom} : fiche non ouverte`).toBe("");
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

test("fiches compactes : élève et personnel, chaque rôle", async ({ browser }) => {
  test.setTimeout(1_800_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  const base = { schoolId: f.school, schoolYearId: f.year }, classId = `c8-${f.tag}`;
  try {
    await seed(f);
    await f.put(`classes/${classId}`, { ...base, id: classId, name: "8ème CTEB", section: "Secondaire", active: true, createdAt: now });
    let numero = 160;
    for (const [taille, statut] of CAS) {
      const [nom, postnom, prenom] = taille === "long" ? LONG : COURT, archive = statut === "archive";
      const cle = `${taille}-${statut}-${f.tag}`, complet = `${nom} ${postnom} ${prenom}`;
      numero += 1;
      await f.put(`students/e-${cle}`, { ...base, id: `e-${cle}`, matricule: `ACD-27-0${numero}`, nom, postnom, prenom, sexe: "F", className: "8ème CTEB", classId, section: "Secondaire", birthDate: "2012-04-05", address: "12, avenue Fictive",
        status: archive ? "ARCHIVED" : "ACTIVE", isDeleted: archive, ...(archive ? { exitReason: "Départ fictif", deletedAt: now } : {}), ...(taille === "court" ? { photoUrl: PHOTO } : {}), searchArchived: archive, sortName: complet.toLowerCase(), createdAt: now, updatedAt: now });
      const uid = `p-${cle}`;
      await f.put(`users/${uid}`, { id: uid, role: "teacher", schoolId: f.school, name: complet, lastName: nom, middleName: postnom, firstName: prenom, email: `${uid}@example.invalid`, phone: "+243 900 000 000", matricule: `PER-000${numero}`, status: archive ? "disabled" : "active", active: !archive, sectionIds: ["Secondaire"], section: "Secondaire", createdAt: now });
      await f.put(`personnelProfiles/${uid}`, { id: uid, personnelId: uid, schoolId: f.school, matricule: `PER-000${numero}`, gender: "F", birthDate: "1990-04-05", birthPlace: "Kinshasa", address: "128, avenue Kasa-Vubu, quartier Matonge, commune de Kalamu, Kinshasa", contractType: "Contrat fictif", ...(taille === "court" ? { photoUrl: PHOTO } : {}), createdAt: now });
    }
    const personnelDe = { administrateur: /^Personnels/, secretaire: null, "directeur-etudes": /^Personnels enseignants/, coordination: /^Personnels/ } as const;
    for (const qui of ["administrateur", "secretaire", "directeur-etudes", "coordination"] as const) {
      const outil = personnelDe[qui];
      const { page, context } = await f.session(browser, qui, {}, undefined, (target) => serveApi(target));
      try {
        for (const [taille, statut] of CAS) {
          const complet = (taille === "long" ? LONG : COURT).join(" ");
          if (qui !== "coordination") await etape(page, `${qui}-eleve-${taille}-${statut}`, async () => {
            await page.goto("/");
            await page.getByRole("navigation").getByRole("button", { name: "Élèves", exact: true }).first().click({ timeout: 60_000 });
            if (statut === "archive") await page.locator("[data-eleves-barre] select:has(option[value='archived'])").selectOption("archived", { timeout: 60_000 });
            await page.getByRole("button", { name: new RegExp(complet) }).first().click({ timeout: 60_000 });
            await expect(page.locator("[data-fiche-eleve-carte]")).toBeVisible({ timeout: 60_000 });
            await photographier(page, `${qui}-eleve-${taille}-${statut}`, "Retour à la liste des élèves", complet);
          });
          if (!outil) continue;
          await etape(page, `${qui}-personnel-${taille}-${statut}`, async () => {
            await page.goto("/");
            await page.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).first().click({ timeout: 60_000 });
            const famille = page.getByRole("button", { name: /^Personnes/ }).first();
            await famille.waitFor({ timeout: 60_000 });
            if (await famille.getAttribute("aria-expanded") !== "true") await famille.click();
            await page.getByRole("button", { name: outil }).first().click();
            const liste = page.getByRole("dialog", { name: outil });
            if (qui === "coordination") await liste.getByLabel("Filtrer par statut").selectOption(statut === "archive" ? "inactive" : "active");
            else if (statut === "archive") {
              await liste.getByRole("button", { name: /^Statut : Actifs/ }).click();
              await liste.getByRole("option", { name: "Archivés", exact: true }).click();
            }
            await liste.getByRole("button", { name: complet, exact: true }).click();
            const tiroir = page.getByRole("dialog", { name: `Personnel — ${complet}` });
            await expect(tiroir.getByText("COORDONNÉES")).toBeVisible({ timeout: 60_000 });
            await photographier(page, `${qui}-personnel-${taille}-${statut}`, "Fermer la fiche Personnel", complet);
          });
        }
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures-fiches-compactes.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup().catch(() => undefined); // Émulateurs jetés après l'essai : ne jamais cacher la vraie erreur.
  }
});
