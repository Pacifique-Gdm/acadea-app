import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";
import { schoolToday } from "../src/modules/biometrics/presenceDesk";

// « Clés des appareils » (demande de Pacifique, 24/12/2026) : sur les émulateurs (données fictives, projet demo-acadea,
// aucun service distant). Chaque appareil a les mêmes boutons (50/50, une ligne) et sa note ; Non / Oui avant toute action ;
// « Oui » remplace vraiment la clé de l'appareil. Petits défauts à 320 (24/12/2026) : les dates restent entières dans la carte,
// jamais collées au libellé, et aucun « », : ou ? n'est seul en bout de ligne ; mêmes lignes dans « À traiter ». La clé montrée n'est jamais photographiée ni écrite dans un journal.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/cles-appareils";
const SIZES = [[1440, 900, 100], [390, 844, 100], [390, 844, 125], [360, 780, 100], [320, 720, 100], [320, 720, 125]] as const;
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

/** Lignes « libellé | valeur » et ponctuation : ce qui sort de la zone, ce qui se touche, ce qui est seul en bout de ligne. */
function layout(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((zone) => {
    const right = zone.getBoundingClientRect().right;
    const rects = (node: Node, start?: number, end?: number) => {
      const range = document.createRange(); range.selectNodeContents(node);
      if (start !== undefined && end !== undefined) { range.setStart(node, start); range.setEnd(node, end); }
      return [...range.getClientRects()].filter((rect) => rect.width > 0.5);
    };
    const lignes = [...zone.querySelectorAll("div.border-b")].filter((row) => row.children.length === 2);
    const defauts: string[] = [];
    for (const row of lignes) {
      const [label, value] = [...row.children].map((cell) => rects(cell));
      if ([...label, ...value].some((rect) => rect.right > right + 0.5)) defauts.push(`dépasse : ${row.textContent}`);
      if (label.some((a) => value.some((b) => a.top < b.bottom - 1 && b.top < a.bottom - 1 && b.left - a.right < 8))) defauts.push(`collé : ${row.textContent}`);
    }
    const walker = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      // Note bleue et questions : aucun mot coupé au milieu.
      if (node.parentElement?.closest(".acadea-notice__text, [data-terminal-device-question]")) for (const word of text.matchAll(/[^\s]+/g)) {
        const tops = rects(node, word.index, word.index + word[0].length).map((rect) => rect.top);
        if (Math.max(...tops) - Math.min(...tops) > 3) defauts.push(`mot coupé « ${word[0]} » : ${text}`);
      }
      for (let i = 0; i < text.length; i += 1) {
        const step = text[i] === "«" ? 1 : /[»:?]/.test(text[i]) ? -1 : 0;
        if (!step) continue;
        let j = i + step;
        while (j >= 0 && j < text.length && /\s/.test(text[j])) j += step;
        if (j < 0 || j >= text.length) continue;
        const [sign, word] = [rects(node, i, i + 1)[0], rects(node, j, j + 1)[0]];
        if (sign && word && Math.abs(sign.top - word.top) > 3) defauts.push(`« ${text[i]} » seul : ${text}`);
      }
    }
    return { lignes: lignes.length, defauts };
  });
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

test("clés des appareils : mêmes actions partout, Non / Oui, clé vraiment remplacée", async ({ browser }) => {
  test.setTimeout(1_200_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["super_admin", "school_admin", "cashier"]);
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
  // « À traiter » (Empreintes et Cartes) : les mêmes lignes, avec les valeurs les plus longues.
  const passage = { schoolId: f.school, schoolYearId: f.year, terminalId: `${f.tag}-ancien`, serialNumber: "SN-ANCIEN-01", personNumber: "PER000001", personType: "staff", personId: `${f.tag}-cashier`,
    localDate: schoolToday(undefined), localTime: "07:12", occurredAt: day, flags: [], lateAfter: "07:30", terminalTime: null, receivedAt: day, createdAt: day };
  await f.put(`biometricPassages/${f.tag}-p1`, { ...passage, id: `${f.tag}-p1`, verification: "fingerprint", outcome: "to_check", clockDriftSeconds: 5400, correctedLocalTime: "05:42" });
  await f.put(`biometricPassages/${f.tag}-p2`, { ...passage, id: `${f.tag}-p2`, verification: "card", outcome: "incomplete", clockDriftSeconds: 0, correctedLocalTime: null });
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
          for (const id of ["pc", PHONE, TABLET]) expect.soft(await defilement(page, card(id), "[data-terminal-device-actions]"), `${tag} ${id} : défilement`).toEqual({ boutons: id === TABLET ? ["Créer la clé"] : ["Nouvelle clé", "Annuler la clé"], defauts: [] });
          for (const id of ["pc", PHONE, TABLET]) mesures.push({ tag, zone: id, ...(await layout(page, card(id))) });
          await shot("1-pc", "pc");
          await shot("2-telephone", PHONE);
          await shot("3-tablette", TABLET);
          for (const [name, label] of [["4-question-nouvelle", "Nouvelle clé"], ["5-question-annuler", "Annuler la clé"]] as const) {
            await page.locator(card(PHONE)).getByRole("button", { name: label, exact: true }).click();
            const question = page.locator(`${card(PHONE)} [data-terminal-device-question]`);
            await expect(question).toContainText("Téléphone Tecno");
            mesures.push({ tag, question: label, boutons: await buttons(page, `${card(PHONE)} [data-terminal-device-question]`) });
            mesures.push({ tag, zone: `question ${label}`, ...(await layout(page, `${card(PHONE)} [data-terminal-device-question]`)) });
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
    const admin = await f.session(browser, "school_admin", { "/api/provision-school-account": provision });
    try {
      const desk = admin.page;
      await desk.setViewportSize({ width: 1440, height: 900 });
      await desk.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).first().click({ timeout: 60_000 });
      await desk.waitForTimeout(1500);
      const family = desk.getByRole("button", { name: /École et organisation/ }).first();
      if (await family.count() && await family.getAttribute("aria-expanded") === "false") await family.click();
      await desk.locator('[data-menu-tool="biometrics"]').first().click({ timeout: 30_000 });
      await desk.locator('[data-tab="pending"]').first().click({ timeout: 60_000 });
      await expect(desk.locator("[data-to-check]")).toHaveCount(2, { timeout: 60_000 });
      for (const [width, height, text] of SIZES) for (const dark of [false, true]) {
        const tag = `${width}-${text}-${dark ? "sombre" : "clair"}`;
        await desk.setViewportSize({ width, height });
        await look(desk, dark, text);
        for (const index of [0, 1]) {
          const zone = desk.locator("[data-to-check]").nth(index);
          await zone.evaluate((node, at) => { node.setAttribute("data-capture-a-traiter", String(at)); node.scrollIntoView({ block: "center" }); }, index);
          mesures.push({ tag, zone: `à traiter ${index + 1}`, ...(await layout(desk, `[data-capture-a-traiter="${index}"]`)) });
          await desk.waitForTimeout(200);
          await desk.screenshot({ path: `${OUT}/${6 + index}-a-traiter-${tag}.png` });
        }
      }
    } finally {
      await admin.context.close();
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
  for (const m of mesures) {
    if (m.defauts) { expect.soft(m.defauts, `${m.tag} ${m.zone}`).toEqual([]); if (!String(m.zone).startsWith("question")) expect.soft(m.lignes, `${m.tag} ${m.zone} : lignes trouvées`).toBeGreaterThan(0); continue; }
    if (typeof m.debordementPage === "number") { expect.soft(m.debordementPage, `${m.tag} : rien ne déborde`).toBeLessThanOrEqual(0); continue; }
    if (m.sortDeLaCarte) { expect.soft(m.sortDeLaCarte, `${m.tag} ${m.appareil} : rien ne sort de la carte`).toEqual([]); continue; }
    const row = m.boutons as Awaited<ReturnType<typeof buttons>>;
    const name = JSON.stringify(m);
    expect.soft(row.length, name).toBe(m.appareil === TABLET ? 1 : 2);
    expect.soft(new Set(row.map((b) => b.haut)).size, `${name} : une seule rangée`).toBe(1);
    // Règle de la barre (Pacifique, 24/12/2026) : 50/50 dès que le texte le plus long tient dans sa part ; sinon, au téléphone seulement, texte entier.
    const part = row.reduce((somme, b) => somme + b.largeur, 0) / row.length;
    const tropLong = Number(String(m.tag).split("-")[0]) < 640 && Math.max(...row.map((b) => b.besoin)) > part + 1;
    if (!tropLong) expect.soft(Math.max(...row.map((b) => b.largeur)) - Math.min(...row.map((b) => b.largeur)), `${name} : 50/50`).toBeLessThanOrEqual(1);
    expect.soft(new Set(row.map((b) => b.police)).size, `${name} : même police`).toBe(1);
    expect.soft(row.every((b) => b.lignes === 1 && !b.depasse), `${name} : texte entier sur une ligne`).toBe(true);
  }
});
