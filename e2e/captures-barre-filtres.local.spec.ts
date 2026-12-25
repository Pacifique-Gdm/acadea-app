import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// Barre commune avec listes, dates et menus (demande de Pacifique, 24/12/2026). Page d'essai locale, données fictives.
// Au téléphone : une seule ligne, 14 px (plus grand si le texte est agrandi), valeur entière, « PDF » écrit, fondu au bord ;
// une liste ouverte reste entière à l'écran et utilisable. À 1440 : la rangée garde sa disposition d'origine.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/barre-filtres";
const barre = (page: Page, nom: string) => page.locator(`[data-essai="${nom}"]`);

async function ouvrir(page: Page, largeur: number, theme: string, texte: number) {
  await page.setViewportSize({ width: largeur, height: 780 });
  await page.goto(`/e2e/fixtures/barre-filtres.html?theme=${theme}`);
  if (texte !== 100) await page.addStyleTag({ content: `html { font-size: ${texte}% !important; }` });
  await page.waitForSelector("[data-essai]");
  await page.waitForTimeout(250);
}

/** Pour chaque barre : lignes, polices, valeurs coupées, défilement et fondu. */
function mesurer(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-essai]")].map((bar) => {
    const items = [...bar.querySelectorAll<HTMLElement>("button, select, input")];
    const canvas = document.createElement("canvas").getContext("2d")!;
    const boxes = items.map((item) => item.getBoundingClientRect());
    const bas = boxes.map((box) => Math.round(box.bottom));
    return {
      nom: bar.dataset.essai, uneLigne: Math.max(...bas) - Math.min(...bas) <= 4,
      polices: [...new Set(items.map((item) => parseFloat(getComputedStyle(item).fontSize)))],
      coupes: items.flatMap((item) => {
        const style = getComputedStyle(item);
        const text = item instanceof HTMLSelectElement ? item.selectedOptions[0].text : item instanceof HTMLInputElement ? item.type === "date" ? "00/00/0000" : item.placeholder : "";
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        // Flèche d'une liste ou calendrier d'une date : au moins 16 px en plus du texte.
        const place = item.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (item instanceof HTMLSelectElement || (item as HTMLInputElement).type === "date" ? 16 : 0);
        return item.scrollWidth > item.clientWidth + 1 || text && canvas.measureText(text).width > place + 0.5 ? [`${item.getAttribute("aria-label") ?? item.textContent} : ${text}`] : [];
      }),
      defile: bar.scrollWidth > bar.clientWidth + 1,
      // On devine que la barre défile : un élément est coupé par le bord (au moins 12 px de chaque côté), sauf si moins de 12 px sont cachés en tout.
      deviner: bar.scrollWidth <= bar.clientWidth + 12 || [...bar.children].some((item) => { const box = item.getBoundingClientRect(), edge = bar.getBoundingClientRect().right; return box.left < edge - 12 && box.right > edge + 12; }),
      fondu: bar.dataset.more ?? "", sort: bar.getBoundingClientRect().right > window.innerWidth,
    };
  }));
}

/** La liste ouverte est entière à l'écran et rien ne la recouvre ni ne la coupe. */
async function ouverteEntiere(page: Page, menu: ReturnType<Page["locator"]>, nom: string) {
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const points = [[box.left + 6, box.top + 6], [box.right - 6, box.top + 6], [box.left + 6, box.bottom - 6], [box.right - 6, box.bottom - 6]];
    return { dansEcran: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, visible: points.every(([x, y]) => node.contains(document.elementFromPoint(x, y))), haute: box.height > 60 };
  }), nom).toEqual({ dansEcran: true, visible: true, haute: true });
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

test("barre avec listes, dates et menus : une ligne, valeur entière, liste ouverte jamais coupée", async ({ page }) => {
  test.setTimeout(600_000);
  await mkdir(OUT, { recursive: true });
  for (const theme of ["clair", "sombre"]) for (const texte of [100, 125]) for (const largeur of [320, 360, 390, 430]) {
    const nom = `${largeur}-${theme}-texte${texte}`;
    await ouvrir(page, largeur, theme, texte);
    await page.screenshot({ path: `${OUT}/barre-filtres-${nom}.png` });
    for (const bar of await mesurer(page)) {
      expect.soft(bar, `${nom} ${bar.nom}`).toMatchObject({ uneLigne: true, polices: [14 * texte / 100], coupes: [], sort: false, fondu: bar.defile ? "right" : "" });
      if (["listes", "dates", "menus"].includes(bar.nom!)) expect.soft(bar.defile, `${nom} ${bar.nom} défile`).toBe(true);
      if (bar.nom !== "etroite") expect.soft(bar.deviner, `${nom} ${bar.nom} : on devine que la barre défile`).toBe(true);
    }
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${nom} : la page ne déborde pas`).toBeLessThanOrEqual(0);
    await expect(barre(page, "listes").getByRole("button", { name: "PDF" })).toHaveText("PDF");
    // Barre étroite : chaque bouton se voit en entier en faisant défiler, texte net ; au départ aussi, le premier est net.
    expect.soft(await defilement(page, "[data-carte]", '[data-essai="etroite"]'), `${nom} : défilement`).toEqual({ boutons: ["Copier la clé", "J'ai fini"], defauts: [] });
    // Une valeur longue choisie reste écrite en entier.
    await barre(page, "listes").getByLabel("Classes").selectOption("6ème Humanité Commerciale et Gestion - A");
    expect.soft((await mesurer(page))[0], `${nom} : longue classe`).toMatchObject({ uneLigne: true, coupes: [] });
    // Menus maison : ouverts dans la barre, entiers à l'écran, choix possible.
    const montant = barre(page, "menus").getByRole("button", { name: "Montant payé" });
    await montant.click();
    await page.waitForTimeout(150);
    await ouverteEntiere(page, page.getByRole("group", { name: "Critères de montant payé" }), `${nom} : montant payé`);
    await page.screenshot({ path: `${OUT}/barre-filtres-menu-${nom}.png` });
    await page.getByRole("button", { name: "Montant payé supérieur ou égal" }).click();
    await expect(montant).toHaveText("Montant payé supérieur ou égal");
    const roles = barre(page, "libelles").locator('[aria-haspopup="listbox"]');
    await roles.click();
    await page.waitForTimeout(150);
    await ouverteEntiere(page, page.getByRole("listbox"), `${nom} : rôles`);
    await page.getByRole("option", { name: "Secrétaire" }).click();
    await page.keyboard.press("Escape");
    await expect(roles).toContainText("Secrétaire");
    expect.soft((await mesurer(page)).map((bar) => bar.uneLigne), `${nom} : après les choix`).toEqual([true, true, true, true, true, true]);
    // Au clavier, l'élément atteint est montré en entier.
    await barre(page, "dates").getByRole("button", { name: "PDF" }).press("Shift");
    await barre(page, "dates").locator("select").press("Tab");
    expect.soft(await barre(page, "dates").evaluate((bar) => { const box = bar.getBoundingClientRect(), item = document.activeElement!.getBoundingClientRect(); return bar.contains(document.activeElement) && item.right <= box.right + 1 && item.left >= box.left - 1; }), `${nom} : clavier`).toBe(true);
  }
  // Ordinateur : disposition d'origine (4 colonnes égales), aucun fondu.
  await ouvrir(page, 1440, "clair", 100);
  await page.screenshot({ path: `${OUT}/barre-filtres-1440.png` });
  const bureau = await barre(page, "listes").evaluate((bar) => ({ colonnes: getComputedStyle(bar).gridTemplateColumns.split(" ").length, fondu: bar.dataset.more ?? "", masque: getComputedStyle(bar).maskImage }));
  expect(bureau).toEqual({ colonnes: 4, fondu: "", masque: "none" });
});
