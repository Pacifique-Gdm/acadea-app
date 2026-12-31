import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// Lot « Fiches d'élève » (23/12/2026, demande de Pacifique) : captures sur émulateur local, données fictives.
// 1. Contrôle, fiche d'un élève : PDF en icône seule, carré de la taille exacte de la croix : sous la croix au téléphone,
//    à sa gauche sur la même ligne à l'ordinateur (Pacifique, 30/12/2026) ;
//    bande « Total attendu / payé / restant » nette (trois cases égales, chiffres gras contrastés, sans transparence).
//    AUCUN montant ne change : les montants affichés sont comparés au centime aux textes relevés avant ce lot.
// 2. Élèves, fiche d'un élève : photo réduite, informations à droite, la classe une seule fois, croix en haut à droite,
//    rien qui déborde ni coupé à 320 (les noms longs passent à la ligne).
// Administrateur, Secrétaire et Caissière ; 320, 360, 390, 430 et 1440 ; clair et sombre.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/fiches-eleve";
const now = "2026-12-23T07:00:00.000Z";
const SIZES = [[320, 720], [360, 780], [390, 844], [430, 932], [1440, 900]] as const;
const mesures: Record<string, unknown> = {};
const ROLES = [["school_admin", "administrateur"], ["secretary", "secretaire"], ["cashier", "caissiere"]] as const;
// Textes relevés avec la fonction de format de main (1.96.4), avant ce lot : milliers séparés par une espace fine.
const ATTENDU: Record<"CDF" | "USD", [string, string, string]> = {
  CDF: ["1\u202f336,25\u00a0FC", "685,75\u00a0FC", "650,50\u00a0FC"],
  USD: ["1\u202f336,25\u00a0$", "685,75\u00a0$", "650,50\u00a0$"],
};

async function setDark(page: Page, dark: boolean) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value);
    document.documentElement.classList.toggle("light", !value);
    document.documentElement.style.colorScheme = value ? "dark" : "light";
  }, dark);
}

async function nav(page: Page, label: string) {
  const button = page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first();
  if (!(await button.count())) return false;
  await button.click({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  return true;
}

/** Contrôle : croix et PDF (taille, alignement, texte visible), bande des totaux (cases, couleurs, montants). */
function mesureControle(page: Page) {
  return page.evaluate(() => {
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => { const c = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const contraste = (a: string, b: string) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((m, n) => n - m); return Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10; };
    const croix = document.querySelector<HTMLElement>("[data-fiche-croix]")!.getBoundingClientRect();
    const pdfButton = document.querySelector<HTMLElement>("[data-fiche-actions] [data-pdf-icone]")!;
    const pdf = pdfButton.getBoundingClientRect();
    const texteVisible = [...pdfButton.querySelectorAll("*"), pdfButton].flatMap((el) => [...el.childNodes].filter((node) => node.nodeType === 3 && node.textContent?.trim() && !(el as HTMLElement).closest(".sr-only")).map((node) => node.textContent!.trim())).join("");
    const bande = document.querySelector<HTMLElement>("[data-totaux-fiche]")!;
    const fond = getComputedStyle(bande).backgroundColor;
    const cases = [...bande.children].map((el) => el.getBoundingClientRect().width);
    const libelles = [...bande.querySelectorAll<HTMLElement>("[data-totaux-libelle]")];
    const montants = [...bande.querySelectorAll<HTMLElement>("[data-totaux-montant]")];
    const transparence: string[] = [];
    for (let el: HTMLElement | null = bande; el; el = el.parentElement) if (parseFloat(getComputedStyle(el).opacity) < 1) transparence.push(el.tagName);
    for (const el of [...libelles, ...montants]) { const c = rgb(getComputedStyle(el).color); if (c.length > 3 && c[3] < 1) transparence.push("couleur"); }
    if (rgb(fond).length > 3 && rgb(fond)[3] < 1) transparence.push("fond");
    const coupes = [...libelles, ...montants].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
    return {
      croix: { largeur: croix.width, hauteur: croix.height },
      pdf: { largeur: pdf.width, hauteur: pdf.height, texteVisible, nomLu: pdfButton.getAttribute("aria-label"), infoBulle: pdfButton.getAttribute("title") },
      memeTaille: Math.abs(croix.width - pdf.width) <= 0.5 && Math.abs(croix.height - pdf.height) <= 0.5,
      alignesADroite: Math.abs(croix.right - pdf.right) <= 0.5,
      pdfSousLaCroix: pdf.top >= croix.bottom - 0.5,
      pdfAGaucheDeLaCroix: pdf.right <= croix.left + 0.5 && Math.abs(pdf.top - croix.top) <= 0.5,
      casesEgales: cases.length === 3 && Math.max(...cases) - Math.min(...cases) <= 1.5,
      montants: montants.map((el) => el.textContent ?? ""),
      grasMontants: montants.map((el) => Number(getComputedStyle(el).fontWeight)),
      contrasteMontants: montants.map((el) => contraste(getComputedStyle(el).color, fond)),
      contrasteLibelles: libelles.map((el) => contraste(getComputedStyle(el).color, fond)),
      separations: [...bande.children].slice(1).map((el) => contraste(getComputedStyle(el).borderLeftColor, fond)),
      transparence,
      coupes,
      debordePage: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

/** Élèves : cadre de la photo, informations à droite, classe une seule fois, croix dans le coin, rien de coupé. */
function mesureEleve(page: Page, classe: string) {
  return page.evaluate((nomClasse) => {
    const carte = document.querySelector<HTMLElement>("[data-fiche-eleve-carte]")!;
    const c = carte.getBoundingClientRect();
    const photo = carte.querySelector<HTMLElement>("[data-fiche-photo]")!.getBoundingClientRect();
    const infos = carte.querySelector<HTMLElement>("[data-fiche-infos]")!.getBoundingClientRect();
    // 30/12/2026 : le statut est maintenant sous la photo ; c'est lui qui finit la colonne de gauche.
    const statut = carte.querySelector<HTMLElement>("[data-fiche-statut]")!.getBoundingClientRect();
    // 30/12/2026 : lignes réelles du nom et des informations ; celles à la hauteur de la croix restent à 8 px au moins.
    const lignes = [...carte.querySelectorAll<HTMLElement>("[data-fiche-infos] h1, [data-fiche-infos] p")].flatMap((el) => { const range = document.createRange(); range.selectNodeContents(el); return [...range.getClientRects()]; });
    const croix = document.querySelector<HTMLElement>('button[aria-label="Retour à la liste des élèves"]')!.getBoundingClientRect();
    const texte = carte.innerText;
    const coupes = [...carte.querySelectorAll<HTMLElement>("h1, p, span")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
    return {
      photo: { largeur: photo.width, hauteur: photo.height },
      infosADroite: infos.left >= photo.right - 0.5,
      classeUneFois: texte.split(nomClasse).length - 1,
      croixEnHautADroite: Math.abs(c.right - croix.right) <= 16 && Math.abs(croix.top - c.top) <= 16,
      croixSansChevauchement: lignes.length > 0 && lignes.every((ligne) => croix.left - ligne.right >= 8 || ligne.top >= croix.bottom || ligne.bottom <= croix.top),
      coupes,
      vide: Math.round(c.bottom - Math.max(statut.bottom, infos.bottom)),
      debordePage: document.documentElement.scrollWidth - window.innerWidth,
    };
  }, classe);
}

test("fiches d'élève : Contrôle (PDF, bande des totaux, mêmes montants) et Élèves (carte du haut)", async ({ browser }) => {
  test.setTimeout(2_400_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary", "cashier"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  const classe = "8ème CTEB";
  const eleve = `e-${f.tag}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "Complexe Scolaire Les Bâtisseurs de Kinshasa" });
    for (const [role, nom] of [["school_admin", "Administrateur Fictif"], ["secretary", "Secrétaire Fictif"], ["cashier", "Caissière Fictive"]]) await f.db.doc(`users/${uid(role)}`).update({ name: nom, displayName: nom });
    const c8 = `c8-${f.tag}`;
    await f.put(`classes/${c8}`, { ...base, id: c8, name: classe, section: "Secondaire", active: true, createdAt: now });
    // Nom long : il doit passer à la ligne, jamais être coupé.
    await f.put(`students/${eleve}`, { ...base, id: eleve, matricule: "ACD-26-0042", nom: "Kabongo-Tshibangu", postnom: "Mwamba Ilunga", prenom: "Jean-Christophe Emmanuel", sexe: "M", className: classe, classId: c8, section: "Secondaire", status: "ACTIVE", searchArchived: false, sortName: "kabongo-tshibangu mwamba ilunga jean-christophe emmanuel", birthDate: "2012-04-05", address: "", phone: "", createdAt: now });
    // Frais fictifs : attendu 1 336,25 ; payé 685,75 ; reste 650,50 (centimes compris).
    const fees: [string, string, number, number][] = [["minerval", "Minerval", 1250.75, 600.25], ["bulletin", "Frais de bulletin", 85.5, 85.5]];
    for (const [key, name, amount, paid] of fees) {
      await f.put(`feeTypes/${f.tag}-${key}`, { ...base, id: `${f.tag}-${key}`, name, amount, currency: "CDF", active: true, createdAt: now });
      await f.put(`payments/${f.tag}-${key}`, { ...base, id: `${f.tag}-${key}`, studentId: eleve, feeTypeId: `${f.tag}-${key}`, amount: paid, currency: "CDF", paidAt: "2026-12-22", createdAt: now, cashierId: uid("cashier"), receiptNumber: `E2E-${key}` });
    }

    const ouvrirControle = async (page: Page) => {
      if (!(await nav(page, "Contrôle"))) return false;
      await page.getByRole("button", { name: /Kabongo-Tshibangu/ }).first().click({ timeout: 90_000 });
      await expect(page.locator("[data-totaux-fiche]")).toBeVisible({ timeout: 90_000 });
      return true;
    };
    const ouvrirEleves = async (page: Page) => {
      if (!(await nav(page, "Élèves"))) return false;
      await page.getByRole("button", { name: /Kabongo-Tshibangu/ }).first().click({ timeout: 90_000 });
      await expect(page.locator("[data-fiche-eleve-carte]")).toBeVisible({ timeout: 90_000 });
      return true;
    };

    const passer = async (page: Page, who: string, ecran: "controle" | "eleves", devise: "CDF" | "USD", tailles: readonly (readonly [number, number])[]) => {
      for (const dark of [false, true]) {
        await setDark(page, dark);
        for (const [width, height] of tailles) {
          const where = `${who}-${ecran}${devise === "USD" ? "-usd" : ""}-${dark ? "sombre" : "clair"}-${width}`;
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(900);
          await page.evaluate(() => { document.querySelector("main")?.scrollTo(0, 0); window.scrollTo(0, 0); });
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${OUT}/${where}.png` });
          if (ecran === "controle") {
            const m = await mesureControle(page);
            mesures[where] = m;
            expect.soft(m.montants, `${where} : mêmes montants au centime qu'avant`).toEqual(ATTENDU[devise]);
            expect.soft(m.pdf.texteVisible, `${where} : PDF en icône seule`).toBe("");
            expect.soft(m.pdf.nomLu, `${where} : nom lu du PDF`).toBe("PDF");
            expect.soft(m.pdf.infoBulle, `${where} : info-bulle du PDF`).toBe("PDF");
            expect.soft(m.memeTaille, `${where} : PDF de la taille exacte de la croix`).toBe(true);
            if (width >= 1024) expect.soft(m.pdfAGaucheDeLaCroix, `${where} : PDF à gauche de la croix, même ligne`).toBe(true);
            else {
              expect.soft(m.alignesADroite, `${where} : croix et PDF alignés à droite`).toBe(true);
              expect.soft(m.pdfSousLaCroix, `${where} : PDF sous la croix`).toBe(true);
            }
            expect.soft(m.casesEgales, `${where} : trois cases égales`).toBe(true);
            for (const gras of m.grasMontants) expect.soft(gras, `${where} : chiffres en gras`).toBeGreaterThanOrEqual(700);
            for (const value of m.contrasteMontants) expect.soft(value, `${where} : chiffres contrastés`).toBeGreaterThanOrEqual(7);
            for (const value of m.contrasteLibelles) expect.soft(value, `${where} : libellés lisibles`).toBeGreaterThanOrEqual(4.5);
            for (const value of m.separations) expect.soft(value, `${where} : séparations bien marquées`).toBeGreaterThanOrEqual(2);
            expect.soft(m.transparence, `${where} : aucune transparence`).toEqual([]);
            expect.soft(m.coupes, `${where} : texte coupé dans la bande`).toEqual([]);
            expect.soft(m.debordePage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
          } else {
            const m = await mesureEleve(page, classe);
            mesures[where] = m;
            expect.soft(m.photo.largeur, `${where} : cadre de la photo réduit`).toBeLessThanOrEqual(80);
            expect.soft(m.infosADroite, `${where} : informations à droite de la photo`).toBe(true);
            expect.soft(m.classeUneFois, `${where} : la classe une seule fois`).toBe(1);
            expect.soft(m.croixEnHautADroite, `${where} : croix en haut à droite`).toBe(true);
            expect.soft(m.croixSansChevauchement, `${where} : croix sans chevauchement`).toBe(true);
            expect.soft(m.coupes, `${where} : texte coupé`).toEqual([]);
            expect.soft(m.vide, `${where} : trou vide sous les informations`).toBeLessThanOrEqual(20);
            expect.soft(m.debordePage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
          }
        }
      }
      await setDark(page, false);
    };

    for (const [role, who] of ROLES) {
      let session: Awaited<ReturnType<typeof f.session>> | undefined;
      for (let attempt = 1; !session; attempt += 1) {
        try { session = await f.session(browser, role, {}); } catch (error) { if (attempt >= 3) throw error; }
      }
      const { page, context } = session;
      try {
        const vus: string[] = [];
        for (const ecran of ["controle", "eleves"] as const) {
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.waitForTimeout(2500);
          const ouvert = ecran === "controle" ? await ouvrirControle(page) : await ouvrirEleves(page);
          if (!ouvert) continue;
          vus.push(ecran);
          await passer(page, who, ecran, "CDF", SIZES);
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.reload();
        }
        mesures[`${who}-ecrans`] = vus;
        // Chaque rôle voit au moins une des deux fiches ; l'Administrateur voit les deux.
        expect.soft(vus.length, `${who} : fiches visibles`).toBeGreaterThan(0);
        if (role === "school_admin") expect.soft(vus, "administrateur : les deux fiches").toEqual(["controle", "eleves"]);
      } finally { await context.close(); }
    }

    // Même fiche en dollars : mêmes montants, seule la devise change (Administrateur, 390 et 1440).
    for (const path of [`schools/${f.school}`, `schoolYears/${f.year}`]) await f.db.doc(path).update({ currency: "USD" });
    for (const [key] of fees) {
      await f.db.doc(`feeTypes/${f.tag}-${key}`).update({ currency: "USD" });
      await f.db.doc(`payments/${f.tag}-${key}`).update({ currency: "USD" });
    }
    const { page, context } = await f.session(browser, "school_admin", {});
    try {
      await page.waitForTimeout(2500);
      if (await ouvrirControle(page)) await passer(page, "administrateur", "controle", "USD", [[390, 844], [1440, 900]]);
    } finally { await context.close(); }
  } finally {
    await writeFile(`${OUT}/mesures-fiches-eleve.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});
