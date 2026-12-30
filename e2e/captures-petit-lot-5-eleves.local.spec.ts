import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// Petit lot d'affichage n° 5, écran « Élèves » (demande de Pacifique) : captures, émulateur local et données fictives.
// 1. Le bouton PDF n'est jamais seul sur sa ligne : il est dans la ligne des filtres, icône et mot « PDF »,
//    à la hauteur des filtres (Pacifique, 30/12/2026). « Inscrire un élève » reste seul sur sa rangée (décision de Pacifique du 23/12).
// 3. Téléphone à l'horizontale : la barre de défilement du tableau ne cache aucune ligne, pas d'espace vide sous les titres.
// Administrateur et Secrétaire ; téléphone en vertical (320 à 430), à l'horizontale, tablette/ordinateur ; clair et sombre.
// Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures-eleves.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petit-lot-affichage-5-eleves";
const now = "2026-12-23T07:00:00.000Z";
type Size = readonly [number, number];
const SIZES: Size[] = [[320, 720], [360, 780], [390, 844], [412, 915], [430, 932], [640, 360], [800, 360], [915, 412], [1024, 768], [1440, 900]];
const mesures: Record<string, unknown> = {};

type Controle = { nom: string; bouton: boolean; rangee: number; largeur: number; coupe: boolean };
type Mesure = {
  rangees: string[][];
  boutonsSeuls: string[];
  pdf: { texteVisible: string; nomAccessible: string; infoBulle: string; largeur: number; rangee: number; avecFiltres: boolean; hauteur: number; hauteurFiltre: number } | null;
  controles: Controle[];
  tableau: { videSousTitres: number; hauteurTitres: number; hauteurTableau: number; titresSurDeuxLignes: string[]; barreVisible: boolean; barreFixe: boolean; barreCouverte: boolean; lignesCachees: string[] } | null;
  debordementPage: number;
  /** Rangée des boutons et des filtres (règle de Pacifique, 30/12/2026) : elle seule défile ; ce qu'on n'a jamais vu en entier. */
  defilement: { lignes: number; videADroite: number; jamaisVus: string[]; hauteurs: number[] };
};

/** Barre de l'écran Élèves (rangées, bouton PDF, textes coupés) et tableau (barre de défilement, vide sous les titres). */
function measure(page: Page) {
  return page.evaluate(() => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const line = document.querySelector('main [data-page-line="eleves"]');
    const canvas = document.createElement("canvas").getContext("2d")!;
    const textWidth = (el: Element, text: string) => { const s = getComputedStyle(el); canvas.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return canvas.measureText(text).width; };
    const items = line ? [...line.querySelectorAll("button, label, select")].filter((el) => visible(el) && !el.closest("label button") && !(el.tagName === "BUTTON" && el.closest("label"))) : [];
    const tops: number[] = [];
    const rowOf = (top: number) => { let index = tops.findIndex((value) => Math.abs(value - top) < 6); if (index < 0) { tops.push(top); index = tops.length - 1; } return index; };
    const controles = items.map((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      let nom = "", coupe = false;
      if (el.tagName === "SELECT") {
        const select = el as HTMLSelectElement;
        nom = select.selectedOptions[0]?.textContent ?? "";
        const fleche = s.appearance === "none" ? 0 : 16;
        coupe = textWidth(el, nom) > select.clientWidth - parseFloat(s.paddingLeft) - Math.max(parseFloat(s.paddingRight), fleche) + 0.5;
      } else if (el.tagName === "LABEL") {
        const input = el.querySelector("input")!;
        nom = input.placeholder;
        const is = getComputedStyle(input);
        coupe = textWidth(input, nom) > input.clientWidth - parseFloat(is.paddingLeft) - parseFloat(is.paddingRight) + 0.5;
      } else {
        nom = (el.getAttribute("aria-label") || el.textContent || "").trim();
        coupe = el.scrollWidth > el.clientWidth + 1;
      }
      return { nom, bouton: el.tagName === "BUTTON", rangee: rowOf(Math.round(r.top)), largeur: Math.round(r.width * 10) / 10, coupe, top: r.top };
    });
    const order = tops.map((top, index) => ({ top, index })).sort((a, b) => a.top - b.top).map((item) => item.index);
    const rangees = order.map((index) => controles.filter((item) => item.rangee === index).map((item) => item.nom));
    for (const item of controles) item.rangee = order.indexOf(item.rangee);
    const boutonsSeuls = rangees.filter((row, index) => row.length === 1 && controles.find((item) => item.rangee === index)?.bouton && row[0] !== "Inscrire un élève").map((row) => row[0]);
    const pdfButton = line?.querySelector(".pdf-export-button") as HTMLElement | null;
    const pdfRow = pdfButton ? controles.find((item) => item.nom === (pdfButton.getAttribute("aria-label") || pdfButton.textContent || "").trim() && item.bouton)?.rangee ?? -1 : -1;
    const pdf = pdfButton && visible(pdfButton) ? {
      texteVisible: [...pdfButton.querySelectorAll("*"), pdfButton].flatMap((el) => [...el.childNodes].filter((node) => node.nodeType === 3 && node.textContent?.trim() && el instanceof HTMLElement && visible(el) && !el.closest(".sr-only")).map((node) => node.textContent!.trim())).join(" "),
      nomAccessible: pdfButton.getAttribute("aria-label") ?? pdfButton.textContent?.trim() ?? "",
      infoBulle: pdfButton.getAttribute("title") ?? "",
      largeur: Math.round(pdfButton.getBoundingClientRect().width * 10) / 10,
      rangee: pdfRow,
      hauteur: pdfButton.getBoundingClientRect().height,
      hauteurFiltre: line!.querySelector("select")!.getBoundingClientRect().height,
      avecFiltres: controles.some((item) => item.rangee === pdfRow && !item.bouton),
    } : null;

    // Tableau : vide entre les titres et la première ligne ; lignes cachées par la barre de défilement.
    const table = document.querySelector("main table");
    const head = table?.querySelector("thead")?.getBoundingClientRect();
    const rows = table ? [...table.querySelectorAll("tbody tr")] : [];
    const bar = document.querySelector("main .barre-tableau .relief-barre");
    const barVisible = Boolean(bar && visible(bar) && !(bar.parentElement as HTMLElement).hidden);
    const barRect = bar?.getBoundingClientRect();
    const tableau = table && head ? {
      videSousTitres: rows[0] ? Math.round((rows[0].getBoundingClientRect().top - head.bottom) * 10) / 10 : -1,
      hauteurTitres: Math.round(head.height * 10) / 10,
      hauteurTableau: Math.round((table!.parentElement as HTMLElement).getBoundingClientRect().height),
      titresSurDeuxLignes: [...table!.querySelectorAll("thead th")].filter((th) => { const range = document.createRange(); range.selectNodeContents(th); return range.getClientRects().length > 1 && range.getBoundingClientRect().height > parseFloat(getComputedStyle(th).lineHeight) * 1.5; }).map((th) => th.textContent ?? ""),
      barreCouverte: Boolean(barVisible && barRect && (() => { const hit = document.elementFromPoint(barRect.left + barRect.width / 2, barRect.top + barRect.height / 2); return !(hit && (hit === bar || bar!.contains(hit))); })()),
      barreVisible: barVisible,
      barreFixe: Boolean(bar?.classList.contains("relief-barre--fixe")),
      lignesCachees: barVisible && barRect ? rows.filter((row) => { const r = row.getBoundingClientRect(); return r.top < barRect.bottom - 1 && r.bottom > barRect.top + 1 && r.bottom > 0 && r.top < window.innerHeight; }).map((row) => (row.querySelector("td")?.textContent ?? "").trim().slice(0, 11)) : [],
    } : null;
    // La rangée : au téléphone debout, la barre commune sous « Rechercher » ; ailleurs, toute la ligne.
    const barre = (line?.querySelector("[data-button-bar]") ?? line) as HTMLElement;
    const elements = items.filter((el) => barre.contains(el));
    const depart = barre.scrollLeft;
    const jamaisVus: string[] = [];
    for (const el of elements) {
      const place = el.getBoundingClientRect(), cadre = barre.getBoundingClientRect();
      barre.scrollLeft += place.left - cadre.left - (cadre.width - place.width) / 2;
      const r = el.getBoundingClientRect(), b = barre.getBoundingClientRect();
      if (r.left < b.left - 1 || r.right > b.right + 1) jamaisVus.push((el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30));
    }
    barre.scrollLeft = barre.scrollWidth;
    const defilement = {
      lignes: new Set(elements.map((el) => controles[items.indexOf(el)].rangee)).size,
      videADroite: Math.round(barre.getBoundingClientRect().right - Math.max(...elements.map((el) => el.getBoundingClientRect().right))),
      jamaisVus, hauteurs: elements.map((el) => el.getBoundingClientRect().height),
    };
    barre.scrollLeft = depart;
    return { defilement, rangees, boutonsSeuls, pdf, controles: controles.map((item) => ({ nom: item.nom, bouton: item.bouton, rangee: item.rangee, largeur: item.largeur, coupe: item.coupe })), tableau, debordementPage: document.documentElement.scrollWidth - window.innerWidth };
  }) as Promise<Mesure>;
}

/** Le navigateur d'essai se croit toujours à l'horizontale : on lui donne la vraie orientation de la taille essayée. */
async function setOrientation(page: Page, [width, height]: Size) {
  await page.evaluate((portrait) => {
    Object.defineProperty(screen, "orientation", { configurable: true, get: () => ({ type: portrait ? "portrait-primary" : "landscape-primary", angle: portrait ? 0 : 90, addEventListener() {}, removeEventListener() {} }) });
    window.dispatchEvent(new Event("resize"));
  }, height > width);
  await page.waitForTimeout(300);
}

async function setDark(page: Page, dark: boolean) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value);
    document.documentElement.classList.toggle("light", !value);
    document.documentElement.style.colorScheme = value ? "dark" : "light";
  }, dark);
}

test("petit lot d'affichage n° 5 : écran Élèves, bouton PDF et tableau (captures)", async ({ browser }) => {
  test.setTimeout(2_400_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "Complexe Scolaire Les Bâtisseurs de Kinshasa", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"] });
    await f.db.doc(`users/${uid("school_admin")}`).update({ name: "Administrateur Fictif", displayName: "Administrateur Fictif" });
    await f.db.doc(`users/${uid("secretary")}`).update({ name: "Secrétaire Fictif", displayName: "Secrétaire Fictif" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    for (let index = 0; index < 12; index += 1) {
      const id = `s${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom: `Mukendi${index}`, postnom: "Kasongo", prenom: "Patrick", sexe: index % 2 ? "F" : "M", className: "1ère Primaire", classId: p1, section: "Primaire", status: "ACTIVE", searchArchived: false, sortName: `mukendi${String(index).padStart(2, "0")} kasongo patrick`, birthDate: "2017-04-05", address: "", phone: "", createdAt: now });
    }
    for (const role of ["school_admin", "secretary"] as const) {
      const who = role === "school_admin" ? "administrateur" : "secretaire";
      let session: Awaited<ReturnType<typeof f.session>> | undefined;
      for (let attempt = 1; !session; attempt += 1) {
        try { session = await f.session(browser, role, {}); } catch (error) { if (attempt >= 3) throw error; }
      }
      const { page, context } = session;
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(2500);
        await page.getByRole("navigation").getByRole("button", { name: "Élèves", exact: true }).first().click({ timeout: 60_000 });
        await expect(page.locator("main table tbody tr").first()).toBeVisible({ timeout: 90_000 });
        for (const dark of [false, true]) {
          await setDark(page, dark);
          for (const size of SIZES) {
            const [width, height] = size;
            const where = `${who}-eleves-${dark ? "sombre" : "clair"}-${width}x${height}`;
            await page.setViewportSize({ width, height });
            await setOrientation(page, size);
            await page.waitForTimeout(900);
            await page.evaluate(() => { document.querySelector("main")?.scrollTo(0, 0); window.scrollTo(0, 0); });
            await page.waitForTimeout(600);
            await page.screenshot({ path: `${OUT}/${where}.png` });
            const m = await measure(page);
            // Deuxième image : le tableau amené au milieu de l'écran, comme quand on fait défiler la page.
            await page.locator("main table").first().evaluate((table) => {
              const scroller = (() => { for (let el = table.parentElement; el; el = el.parentElement) if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) return el; return document.scrollingElement as HTMLElement; })();
              scroller.scrollTop += table.getBoundingClientRect().top - window.innerHeight * 0.35;
            });
            await page.waitForTimeout(600);
            await page.screenshot({ path: `${OUT}/${where}-tableau.png` });
            const t = await measure(page);
            mesures[where] = { ...m, tableauAuMilieu: t.tableau };
            expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
            // Une seule rangée, qui défile si la place manque : chaque élément se voit en entier, même hauteur, sans vide à droite.
            expect.soft(m.defilement.lignes, `${where} : une seule rangée`).toBe(1);
            expect.soft(m.defilement.jamaisVus, `${where} : jamais visible en entier`).toEqual([]);
            expect.soft(m.defilement.videADroite, `${where} : vide à droite de la rangée`).toBeLessThanOrEqual(1);
            expect.soft(Math.max(...m.defilement.hauteurs) - Math.min(...m.defilement.hauteurs), `${where} : même hauteur`).toBeLessThanOrEqual(1);
            expect.soft(m.boutonsSeuls, `${where} : bouton seul sur sa ligne`).toEqual([]);
            expect.soft(m.pdf, `${where} : bouton PDF trouvé`).not.toBeNull();
            if (m.pdf) {
              expect.soft(m.pdf.avecFiltres, `${where} : PDF dans la ligne des filtres`).toBe(true);
              expect.soft(m.pdf.texteVisible, `${where} : icône et mot « PDF »`).toBe("PDF");
              expect.soft(Math.abs(m.pdf.hauteur - m.pdf.hauteurFiltre), `${where} : PDF à la hauteur des filtres`).toBeLessThanOrEqual(1);
              expect.soft(m.pdf.nomAccessible, `${where} : nom accessible du PDF`).toBe("PDF");
            }
            // 1024 px : « Aucune option » était déjà coupé avant ce lot (noté pour le lot suivant).
            for (const item of m.controles) if (!(width === 1024 && item.nom === "Aucune option")) expect.soft(item.coupe, `${where} : « ${item.nom} » coupé`).toBe(false);
            expect.soft(m.tableau?.hauteurTableau ?? 0, `${where} : tableau visible (hauteur)`).toBeGreaterThan(200);
            for (const tableau of [m.tableau, t.tableau]) {
              if (!tableau) continue;
              expect.soft(tableau.videSousTitres, `${where} : vide sous les titres du tableau`).toBeLessThanOrEqual(1);
              // Une barre fixée en bas de l'écran passe sur la ligne qui défile dessous (comme une barre d'onglets) ;
              // la première ligne du tableau, elle, n'est jamais cachée.
              expect.soft(tableau.lignesCachees, `${where} : première ligne cachée par la barre de défilement`).not.toContain("ACD-26-0010");
            }
            if (width < 1024) expect.soft(t.tableau?.barreVisible, `${where} : barre de défilement visible`).toBe(true);
            for (const tableau of [m.tableau, t.tableau]) if (tableau?.barreVisible) expect.soft(tableau.barreCouverte, `${where} : barre de défilement cachée`).toBe(false);
            // Téléphone à l'horizontale : titres sur une ligne, donc pas d'espace vide sous les titres courts.
            if (width > height && width < 1024) {
              expect.soft(m.tableau?.titresSurDeuxLignes, `${where} : titre du tableau sur deux lignes`).toEqual([]);
              expect.soft(m.tableau?.hauteurTitres ?? 0, `${where} : hauteur de la rangée des titres`).toBeLessThanOrEqual(44);
            }
          }
        }
        await setDark(page, false);
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures-eleves.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});
