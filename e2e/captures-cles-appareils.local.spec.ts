import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// « Clés des appareils » (demande de Pacifique, 24/12/2026) : sur les émulateurs (données fictives, projet demo-acadea,
// aucun service distant). Chaque appareil a les mêmes boutons (50/50, une ligne) et sa note ; Non / Oui avant toute action ;
// « Oui » remplace vraiment la clé de l'appareil. La clé montrée n'est jamais photographiée ni écrite dans un journal.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/cles-appareils";
const SIZES = [[1440, 900, 100], [390, 844, 100], [360, 780, 100], [320, 720, 100], [320, 720, 125]] as const;
const PHONE = "a1b2c3d4e5f6";
const TABLET = "ffffffffffff";

async function look(page: Page, dark: boolean, text: number) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate(([isDark, size]) => {
    document.documentElement.classList.toggle("dark", Boolean(isDark));
    document.documentElement.classList.toggle("light", !isDark);
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";
    document.documentElement.style.fontSize = size === 100 ? "" : `${size}%`;
  }, [dark, text] as const);
  await page.waitForTimeout(300);
}

/** Boutons d'une rangée : même largeur, même ligne, texte entier sur une seule ligne. */
function buttons(page: Page, selector: string) {
  return page.locator(selector).evaluate((row) => [...row.querySelectorAll("button")].map((button) => {
    const box = button.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(button);
    const text = range.getBoundingClientRect();
    return { texte: button.textContent, largeur: Math.round(box.width), haut: Math.round(box.top), police: getComputedStyle(button).fontSize,
      lignes: Math.round(text.height / parseFloat(getComputedStyle(button).lineHeight)), depasse: text.left < box.left - 0.5 || text.right > box.right + 0.5 };
  }));
}

test("clés des appareils : mêmes actions partout, Non / Oui, clé vraiment remplacée", async ({ browser }) => {
  test.setTimeout(1_200_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["super_admin"]);
  const terminalId = `${f.tag}-terminal`;
  const day = "2026-12-23T07:00:00.000Z";
  await f.put(`biometricTerminals/${terminalId}`, {
    id: terminalId, terminalId, schoolId: f.school, name: "Entrée principale fictive", brand: "Hikvision", model: "DS-K1T341",
    serialNumber: "ESSAI-CLES-01", deviceId: "DEV-ESSAI", location: "Entrée fictive", status: "connected", lastSyncAt: day, createdAt: day, updatedAt: day,
    verificationRule: "card_or_fingerprint", keyStatus: "active", keyIssuedAt: day, keyRevokedAt: null,
    keyDevices: {
      pc: { lastSyncAt: day },
      [PHONE]: { name: "Téléphone Tecno", status: "active", issuedAt: day, revokedAt: null, lastSyncAt: day },
      [TABLET]: { name: "Ancienne tablette", status: "revoked", issuedAt: day, revokedAt: day, lastSyncAt: null },
    },
  });
  const mesures: Array<Record<string, unknown>> = [];
  const card = (id: string) => `[data-terminal-device="${id}"]`;
  try {
    const { page, context } = await f.session(browser, "super_admin", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
    try {
      const open = async () => {
        await page.reload();
        const schools = page.getByRole("button", { name: "Écoles", exact: true }).locator("visible=true").first();
        await expect(schools).toBeVisible({ timeout: 60_000 });
        await schools.click();
        await page.getByPlaceholder("Rechercher une école...").fill("École recette locale");
        await page.getByText("École recette locale", { exact: true }).locator("visible=true").first().click({ timeout: 60_000 });
        await page.locator('[data-line="actions"]').getByRole("button", { name: "Terminal biométrique", exact: true }).click({ timeout: 60_000 });
        await expect(page.locator(card(PHONE))).toBeVisible({ timeout: 60_000 });
      };
      for (const [width, height, text] of SIZES) {
        for (const dark of [false, true]) {
          const tag = `${width}-${text}-${dark ? "sombre" : "clair"}`;
          const shot = async (name: string, id: string) => {
            await page.locator(card(id)).evaluate((node) => node.scrollIntoView({ block: "center" }));
            await page.waitForTimeout(300);
            await page.screenshot({ path: `${OUT}/${name}-${tag}.png` });
          };
          await page.setViewportSize({ width, height });
          await open();
          await look(page, dark, text);
          for (const id of ["pc", PHONE, TABLET]) mesures.push({ tag, appareil: id, boutons: await buttons(page, `${card(id)} [data-terminal-device-actions]`) });
          for (const id of ["pc", PHONE, TABLET]) mesures.push({ tag, appareil: id, ...(await page.locator(card(id)).evaluate((node) => {
            const row = node.querySelector("[data-terminal-device-actions]")!;
            const right = node.getBoundingClientRect().right;
            return { defile: row.scrollWidth > row.clientWidth + 1, sortDeLaCarte: [...node.querySelectorAll("*")].filter((el) => !row.contains(el) && el.getBoundingClientRect().right > right + 0.5).map((el) => el.textContent) };
          })) });
          await shot("1-pc", "pc");
          await shot("2-telephone", PHONE);
          await shot("3-tablette", TABLET);
          for (const [name, label] of [["4-question-nouvelle", "Nouvelle clé"], ["5-question-annuler", "Annuler la clé"]] as const) {
            await page.locator(card(PHONE)).getByRole("button", { name: label, exact: true }).click();
            const question = page.locator(`${card(PHONE)} [data-terminal-device-question]`);
            await expect(question).toContainText("Téléphone Tecno");
            mesures.push({ tag, question: label, boutons: await buttons(page, `${card(PHONE)} [data-terminal-device-question]`) });
            await shot(name, PHONE);
            await question.getByRole("button", { name: "Non", exact: true }).click();
            await expect(question).toHaveCount(0);
            await expect(page.locator(card(PHONE)).getByRole("button", { name: label, exact: true })).toBeVisible();
          }
          mesures.push({ tag, debordementPage: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) });
        }
      }
      // « Oui » : la clé du téléphone est remplacée, puis annulée, puis recréée ; le PC ne bouge pas.
      const phone = page.locator(card(PHONE));
      const shown = page.locator("[data-terminal-key]");
      await phone.getByRole("button", { name: "Nouvelle clé", exact: true }).click();
      await phone.getByRole("button", { name: "Oui", exact: true }).click();
      // 24/12/2026 (Pacifique) : après « Oui », rien n'est créé avant la phrase tapée à la main.
      await expect(shown).toHaveCount(0);
      await phone.locator("[data-terminal-key-phrase]").pressSequentially("GÉNÉRER UNE NOUVELLE CLÉ");
      await phone.getByRole("button", { name: "Générer", exact: true }).click();
      await expect(page.getByText("Clé créée pour « Téléphone Tecno » : à copier maintenant")).toBeVisible({ timeout: 60_000 });
      await expect(shown).toHaveCount(1);
      await phone.getByRole("button", { name: "Annuler la clé", exact: true }).click();
      await phone.getByRole("button", { name: "Oui", exact: true }).click();
      await expect(phone.getByRole("button", { name: "Créer la clé", exact: true })).toBeVisible({ timeout: 60_000 });
      await expect(shown).toHaveCount(0);
      await phone.getByRole("button", { name: "Créer la clé", exact: true }).click();
      await expect(phone.getByRole("button", { name: "Annuler la clé", exact: true })).toBeVisible({ timeout: 60_000 });
      await expect(page.locator(card("pc")).getByRole("button", { name: "Nouvelle clé", exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
  for (const m of mesures) {
    if (typeof m.debordementPage === "number") { expect.soft(m.debordementPage, `${m.tag} : rien ne déborde`).toBeLessThanOrEqual(0); continue; }
    if (m.sortDeLaCarte) { expect.soft(m.sortDeLaCarte, `${m.tag} ${m.appareil} : rien ne sort de la carte`).toEqual([]); continue; }
    const row = m.boutons as Awaited<ReturnType<typeof buttons>>;
    const name = JSON.stringify(m);
    expect.soft(row.length, name).toBe(m.appareil === TABLET ? 1 : 2);
    expect.soft(new Set(row.map((b) => b.haut)).size, `${name} : une seule rangée`).toBe(1);
    // 50/50 quand le texte tient ; sinon la rangée défile sur une seule ligne (règle des boutons au téléphone).
    const scrolls = mesures.some((other) => other.tag === m.tag && other.appareil === m.appareil && other.defile === true);
    if (!scrolls) expect.soft(Math.max(...row.map((b) => b.largeur)) - Math.min(...row.map((b) => b.largeur)), `${name} : 50/50`).toBeLessThanOrEqual(1);
    expect.soft(new Set(row.map((b) => b.police)).size, `${name} : même police`).toBe(1);
    expect.soft(row.every((b) => b.lignes === 1 && !b.depasse), `${name} : texte entier sur une ligne`).toBe(true);
  }
});
