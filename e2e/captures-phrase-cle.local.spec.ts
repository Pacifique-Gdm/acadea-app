import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// Phrase « GÉNÉRER UNE NOUVELLE CLÉ » (demande de Pacifique, 24/12/2026) : sur les émulateurs (données fictives, projet
// demo-acadea, aucun service distant). Pour chaque appareil : « Oui » ne crée rien ; la phrase est tapée à la main ;
// incomplète, fausse ou collée, elle est refusée. La clé montrée n'est jamais photographiée ni écrite dans un journal.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/phrase-cle";
const SIZES = [[1440, 900, 100], [390, 844, 100], [320, 720, 100], [320, 720, 125], [740, 360, 100]] as const;
const PHRASE = "GÉNÉRER UNE NOUVELLE CLÉ";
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

/** Boutons d'une rangée : même ligne, texte entier sur une seule ligne ; « besoin » = largeur qu'il faut pour le texte entier. */
function buttons(page: Page, selector: string) {
  return page.locator(selector).evaluate((row) => [...row.querySelectorAll("button")].map((button) => {
    const box = button.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(button);
    const text = range.getBoundingClientRect();
    const style = getComputedStyle(button);
    const besoin = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce((somme, valeur) => somme + parseFloat(valeur), text.width);
    return { texte: button.textContent, besoin, largeur: Math.round(box.width), haut: Math.round(box.top), police: getComputedStyle(button).fontSize,
      lignes: Math.round(text.height / parseFloat(getComputedStyle(button).lineHeight)), depasse: text.left < box.left - 0.5 || text.right > box.right + 0.5 };
  }));
}

/** Fait défiler la barre jusqu'à chaque bouton : il doit être vu en entier, texte net (hors du fondu), et la barre reste dans la carte. */
function defilement(page: Page, carte: string, barre: string) {
  return page.locator(`${carte} ${barre}`).evaluate(async (bar, selecteur) => {
    const cadre = bar.closest(selecteur)!.getBoundingClientRect();
    const depart = bar.scrollLeft;
    const defauts: string[] = [];
    for (const button of bar.querySelectorAll<HTMLElement>("button")) {
      const avant = bar.getBoundingClientRect(), place = button.getBoundingClientRect();
      bar.scrollLeft += (place.left + place.right - avant.left - avant.right) / 2;
      await new Promise((fini) => requestAnimationFrame(() => requestAnimationFrame(fini)));
      const vue = bar.getBoundingClientRect(), box = button.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(button);
      const text = range.getBoundingClientRect(), cotes = (bar.getAttribute("data-more") ?? "").split(" ");
      const fondu = (cote: string) => cotes.includes(cote) ? parseFloat((bar as HTMLElement).style.getPropertyValue(`--fade-${cote}`)) : 0;
      if (vue.left < cadre.left - 0.5 || vue.right > cadre.right + 0.5) defauts.push("la barre sort de la carte");
      if (box.left < vue.left - 1 || box.right > vue.right + 1) defauts.push(`${button.textContent} : jamais entier`);
      if (text.left < vue.left + fondu("left") - 1 || text.right > vue.right - fondu("right") + 1) defauts.push(`${button.textContent} : texte pâli`);
    }
    bar.scrollLeft = depart;
    return { boutons: [...bar.querySelectorAll("button")].map((button) => button.textContent?.trim()), defauts };
  }, carte);
}

test("nouvelle clé : phrase tapée à la main pour chaque appareil", async ({ browser }) => {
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
          mesures.push({ tag, actions: PHONE, boutons: await buttons(page, `${card(PHONE)} [data-terminal-device-actions]`) });
          await shot("0-actions-telephone", PHONE);
          for (const id of ["pc", PHONE]) {
            const device = page.locator(card(id));
            await device.getByRole("button", { name: "Nouvelle clé", exact: true }).click();
            await device.getByRole("button", { name: "Oui", exact: true }).click();
            const box = page.locator(`${card(id)} [data-terminal-device-phrase]`);
            await expect(box).toContainText(`L'ancienne clé de «\u00a0${id === "pc" ? "PC" : "Téléphone Tecno"}\u00a0» cesse de marcher tout de suite.`);
            await expect(page.locator("[data-terminal-key]")).toHaveCount(0);
            const input = box.locator("[data-terminal-key-phrase]");
            const go = box.getByRole("button", { name: "Générer", exact: true });
            await expect(go).toBeDisabled();
            await shot(`1-vide-${id === "pc" ? "pc" : "telephone"}`, id);
            await input.pressSequentially("générer une nouvelle");
            await expect(go).toBeDisabled();
            await shot(`2-incomplete-${id === "pc" ? "pc" : "telephone"}`, id);
            await input.pressSequentially(" cle");
            await expect(go).toBeEnabled();
            await shot(`3-exacte-${id === "pc" ? "pc" : "telephone"}`, id);
            mesures.push({ tag, question: id, boutons: await buttons(page, `${card(id)} [data-terminal-device-phrase]`) });
            mesures.push({ tag, appareil: id, sortDeLaCarte: await page.locator(card(id)).evaluate((node) => { const right = node.getBoundingClientRect().right; return [...node.querySelectorAll("[data-terminal-device-phrase], [data-terminal-device-phrase] *")].filter((el) => !el.parentElement?.closest("[data-button-bar]") && el.getBoundingClientRect().right > right + 0.5).map((el) => el.textContent); }) });
            // Les boutons cachés par la barre ne comptent pas comme sortis de la carte : chacun doit donc se voir en entier en la faisant défiler.
            expect.soft(await defilement(page, card(id), "[data-terminal-phrase-actions]"), `${tag} ${id} : défilement`).toEqual({ boutons: ["Annuler", "Générer"], defauts: [] });
            await expect(go).toBeEnabled();
            await input.fill("");
            await expect(go).toBeDisabled();
            await box.getByRole("button", { name: "Annuler", exact: true }).click();
            await expect(box).toHaveCount(0);
            await expect(device.getByRole("button", { name: "Nouvelle clé", exact: true })).toBeVisible();
          }
          mesures.push({ tag, debordementPage: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) });
        }
      }
      // Collage refusé, faute refusée, puis la phrase exacte crée vraiment la clé du téléphone ; le PC ne bouge pas.
      await page.setViewportSize({ width: 1440, height: 900 });
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const phone = page.locator(card(PHONE));
      const shown = page.locator("[data-terminal-key]");
      await phone.getByRole("button", { name: "Nouvelle clé", exact: true }).click();
      await phone.getByRole("button", { name: "Oui", exact: true }).click();
      const input = phone.locator("[data-terminal-key-phrase]");
      const go = phone.getByRole("button", { name: "Générer", exact: true });
      await page.evaluate((text) => navigator.clipboard.writeText(text), PHRASE);
      await input.focus();
      await page.keyboard.press("Control+V");
      await expect(input).toHaveValue("");
      await expect(go).toBeDisabled();
      await input.pressSequentially("GENERER UNE NOUVELE CLE");
      await expect(go).toBeDisabled();
      await input.press("Enter");
      await expect(shown).toHaveCount(0);
      await input.fill("");
      await input.pressSequentially(PHRASE);
      await go.click();
      await expect(page.getByText("Clé créée pour « Téléphone Tecno » : à copier maintenant")).toBeVisible({ timeout: 60_000 });
      await expect(shown).toHaveCount(1);
      // La clé se montre sur la carte de l'appareil cliqué, déjà à l'écran sans défiler ; son texte est masqué sur l'image.
      const keySeen = async (id: string, name: string, tag: string) => {
        const box = page.locator(`${card(id)} [data-terminal-created-key]`);
        await expect(box).toBeVisible({ timeout: 60_000 });
        await expect(page.locator("[data-terminal-created-key]")).toHaveCount(1);
        await expect(box).toContainText(`Clé créée pour « ${name} » : à copier maintenant`);
        await expect(box.getByRole("button", { name: "Copier la clé", exact: true })).toBeInViewport({ ratio: 1 });
        await expect(shown).toBeInViewport();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/4-cle-${tag}.png`, mask: [shown] });
        expect.soft(await defilement(page, card(id), "[data-terminal-created-key-actions]"), `${tag} : défilement de la clé`).toEqual({ boutons: ["Copier la clé", "J'ai fini"], defauts: [] });
        mesures.push({ tag: tag.replace(/^\D+/, ""), cle: name, boutons: await buttons(page, `${card(id)} [data-terminal-created-key-actions]`) });
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${tag} : rien ne déborde`).toBeLessThanOrEqual(0);
      };
      await keySeen(PHONE, "Téléphone Tecno", "telephone-1440");
      await expect(page.locator(card("pc")).getByRole("button", { name: "Nouvelle clé", exact: true })).toBeVisible();
      // Même endroit au téléphone, pour le PC, puis pour un appareil ajouté depuis le formulaire du bas.
      for (const [width, height, text] of [[320, 720, 100], [320, 720, 125], [740, 360, 100], [1440, 900, 100]] as const) for (const dark of [false, true]) {
        await page.setViewportSize({ width, height });
        await open();
        await look(page, dark, text);
        const pc = page.locator(card("pc"));
        await pc.getByRole("button", { name: "Nouvelle clé", exact: true }).click();
        await pc.getByRole("button", { name: "Oui", exact: true }).click();
        await pc.locator("[data-terminal-key-phrase]").pressSequentially(PHRASE);
        await pc.getByRole("button", { name: "Générer", exact: true }).click();
        await keySeen("pc", "PC", `pc-${width}-${text}-${dark ? "sombre" : "clair"}`);
        if (width === 320 && text === 100 && !dark) {
          await pc.getByRole("button", { name: "J'ai fini", exact: true }).click();
          await expect(shown).toHaveCount(0);
          await page.getByLabel("Nom du nouvel appareil").fill("Tablette neuve");
          await page.getByRole("button", { name: "Ajouter un appareil", exact: true }).click();
          await expect(shown).toHaveCount(1, { timeout: 60_000 });
          const added = await page.locator("[data-terminal-device]", { has: shown }).getAttribute("data-terminal-device");
          await keySeen(String(added), "Tablette neuve", "ajoute-320");
        }
      }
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
    expect.soft(row.length, name).toBe(2);
    // Barre de boutons (24/12/2026) : une seule ligne partout, texte agrandi compris.
    expect.soft(new Set(row.map((b) => b.haut)).size, `${name} : une seule rangée`).toBe(1);
    // Règle de la barre (Pacifique, 24/12/2026) : 50/50 dès que le texte le plus long tient dans sa part ; sinon, au téléphone seulement, texte entier.
    const part = row.reduce((somme, b) => somme + b.largeur, 0) / row.length;
    const tropLong = Number(String(m.tag).split("-")[0]) < 640 && Math.max(...row.map((b) => b.besoin)) > part + 1;
    if (!tropLong) expect.soft(Math.max(...row.map((b) => b.largeur)) - Math.min(...row.map((b) => b.largeur)), `${name} : 50/50`).toBeLessThanOrEqual(1);
    expect.soft(new Set(row.map((b) => b.police)).size, `${name} : même police`).toBe(1);
    expect.soft(row.every((b) => b.lignes === 1 && !b.depasse), `${name} : texte entier sur une ligne`).toBe(true);
  }
});
