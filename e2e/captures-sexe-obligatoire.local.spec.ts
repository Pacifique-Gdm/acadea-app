import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// Lot « Sexe obligatoire » (demande de Pacifique, 23/12/2026) : captures avant / après, émulateur local, données fictives.
// - Écran Élèves : l'ancienne alerte orange « élèves actifs sans sexe » est remplacée par le message « N élèves n'avaient
//   pas de sexe et ont été mis Masculin par défaut : vérifiez et corrigez », avec la liste (Administrateur et Secrétaire).
// - Fiche de l'élève : marque « Sexe à vérifier » ; « Modifier » : la liste du sexe reste vide jusqu'au choix.
// - Personnels : même message pour le personnel, marque dans la fiche.
// 320, 360, 390 et 1440 px, clair et sombre. Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures.json résume chaque écran.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/sexe-obligatoire";
const now = "2026-12-23T07:00:00.000Z";
const SIZES = [[320, 720], [360, 740], [390, 844], [1440, 900]] as const;
const mesures: Record<string, unknown> = {};

async function setDark(page: Page, dark: boolean) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value);
    document.documentElement.classList.toggle("light", !value);
    document.documentElement.style.colorScheme = value ? "dark" : "light";
  }, dark);
}

function measure(page: Page) {
  return page.evaluate(() => ({
    message: [...document.querySelectorAll("[data-sexe-a-verifier-message]")].map((el) => (el.textContent ?? "").trim()),
    marques: document.querySelectorAll("[data-sexe-a-verifier]").length,
    ancienneAlerte: document.body.innerText.includes("sans sexe renseigné"),
    debordementPage: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
}

async function shoot(page: Page, name: string, target?: Locator) {
  for (const dark of [false, true]) {
    await setDark(page, dark);
    for (const [width, height] of SIZES) {
      const where = `${name}-${dark ? "sombre" : "clair"}-${width}`;
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(800);
      if (target) await target.first().scrollIntoViewIfNeeded().catch(() => undefined);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${OUT}/${where}.png` });
      const m = await measure(page);
      mesures[where] = m;
      expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
    }
  }
  await setDark(page, false);
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function step(name: string, run: () => Promise<void>) {
  try { await run(); } catch (error) { mesures[`${name}-erreur`] = String(error).slice(0, 400); }
}

test("Sexe obligatoire : message, marque et formulaire (captures avant / après)", async ({ browser }) => {
  test.setTimeout(1_800_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary", "teacher"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`users/${uid("school_admin")}`).update({ name: "Administrateur Fictif", displayName: "Administrateur Fictif", gender: "M" });
    await f.db.doc(`users/${uid("secretary")}`).update({ name: "Secrétaire Fictif", displayName: "Secrétaire Fictif", gender: "F" });
    // Membre du personnel mis « Masculin » par défaut (ce que ferait l'outil des anciennes fiches).
    await f.db.doc(`users/${uid("teacher")}`).update({ name: "Kabeya Jean", displayName: "Kabeya Jean", gender: "M", sexToVerify: true });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    const student = (index: number, extra: Record<string, unknown>) => {
      const id = `s${index}-${f.tag}`;
      const nom = ["Mukendi", "Ilunga", "Kalala", "Mbuyi", "Tshala"][index];
      return f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom, postnom: "Kasongo", prenom: "Patrick", sexe: "F", className: "1ère Primaire", classId: p1,
        section: "Primaire", status: "ACTIVE", birthDate: "2018-04-05", address: "", sortName: `${nom.toLowerCase()} kasongo patrick`, searchArchived: false, searchPrefixes: [], createdAt: now, updatedAt: now, ...extra });
    };
    // Deux élèves importés sans sexe (Masculin + marque), une ancienne fiche sans sexe (alerte d'avant), deux normaux.
    await student(0, { sexe: "M", sexToVerify: true });
    await student(1, { sexe: "M", sexToVerify: true });
    await student(2, { sexe: "" });
    await student(3, {});
    await student(4, { sexe: "M" });

    for (const role of ["school_admin", "secretary"] as const) {
      const who = role === "school_admin" ? "administrateur" : "secretaire";
      let session: Awaited<ReturnType<typeof f.session>> | undefined;
      for (let attempt = 1; !session; attempt += 1) {
        try { session = await f.session(browser, role, {}); } catch (error) { if (attempt >= 3) throw error; }
      }
      const { page, context } = session;
      try {
        page.setDefaultTimeout(60_000);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(2500);
        await step(`${who}-eleves`, async () => {
          await page.getByRole("navigation").getByRole("button", { name: "Élèves", exact: true }).first().click();
          await expect(page.locator("main table tbody tr").first()).toBeVisible({ timeout: 90_000 });
          await page.waitForTimeout(1500);
          await shoot(page, `${who}-1-eleves`);
        });
        await step(`${who}-fiche`, async () => {
          await page.locator("main").getByRole("button", { name: /Mukendi/ }).first().click();
          await expect(page.getByText("Informations générales").first()).toBeVisible();
          await shoot(page, `${who}-2-fiche-eleve`, page.getByText("Informations générales"));
        });
        await step(`${who}-modifier`, async () => {
          // La fiche se ferme par sa croix : pour le Secrétaire, « Élèves » est déjà l'écran ouvert.
          await page.getByRole("button", { name: "Retour à la liste des élèves" }).first().click();
          await expect(page.locator("main table tbody tr").first()).toBeVisible({ timeout: 90_000 });
          await page.locator("main tbody tr").filter({ hasText: "Mukendi" }).getByRole("button", { name: "Modifier", exact: true }).first().click();
          const sexe = page.locator("select").filter({ has: page.locator('option[value="F"]') }).first();
          await expect(sexe).toBeVisible();
          await shoot(page, `${who}-3-modifier-eleve`, sexe);
          mesures[`${who}-modifier-valeur-sexe`] = await sexe.inputValue();
          await page.keyboard.press("Escape");
        });
        await step(`${who}-personnel`, async () => {
          await page.goto("/dashboard");
          await page.getByRole("button", { name: "Menu", exact: true }).last().click();
          await page.getByRole("button", { name: /^Personnes/ }).click();
          await page.getByRole("button", { name: /Personnels/ }).first().click();
          const dialog = page.getByRole("dialog", { name: "Personnels" });
          await expect(dialog).toBeVisible();
          await page.waitForTimeout(1500);
          await shoot(page, `${who}-4-personnels`);
          await dialog.getByText("Kabeya Jean").first().click();
          await page.waitForTimeout(1500);
          await shoot(page, `${who}-5-fiche-personnel`);
        });
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});
