import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";
import { buildXlsx } from "../src/services/studentExcelFile";
import { IMPORT_HEADERS } from "../src/utils/studentExcelImport";
import { schoolToday } from "../src/modules/biometrics/presenceDesk";

// 22/12/2026 — petit lot d'affichage n° 2 : captures FINALES, émulateur local seulement, données fictives.
// 1. compte rendu « Import terminé » : aucun guillemet seul, aucun mot coupé (320, 430) ;
// 2. Coordination > Contrôle : le choix d'option lisible en entier (320, 430, et autres tailles) ;
// 3. Parent : « Cotes de mes enfants » (jamais « Côtes ») ;
// 4. en-tête du Parent et du Secrétaire à 320 : rien ne se chevauche ;
// 5. tablette verticale (768×1024, 820×1180) : pas de trou à gauche de « PDF » ; fenêtres sous la bande orange du site d'essai ;
// 6. Historique du contrôle à 1440 : espace propre entre « PDF » et la barre verticale ;
// 7. Accueil : « dont N sans élèves » jamais affiché avant d'être sûr ;
// 8. Accueil : l'étiquette « 40 % » de chaque type de frais a la couleur de sa barre (clair et sombre).
// Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petit-lot-2";
const now = "2026-12-22T07:00:00.000Z";
type Size = readonly [number, number];
const PHONES: Size[] = [[320, 720], [430, 932]];
const TABLETS: Size[] = [[768, 1024], [820, 1180]];
const WIDE: Size[] = [[1024, 768], [1440, 900]];
const LATERAL: Size[] = [[640, 360], [915, 412]];
const mesures: Record<string, unknown> = {};

type Zone = { zone: string; trouvee: boolean; boutons: { texte: string; deborde: boolean }[]; motsCoupes: string[]; guillemetsSeuls: string[]; debordeZone: boolean };
type Mesure = {
  zones: Zone[];
  debordementPage: number;
  pdf: { trou: number; collerDroite: number; texte: string }[];
  selects: { nom: string; texte: string; largeurTexte: number; place: number }[];
  frais: { nom: string; etiquette: string; couleurEtiquette: string; fondEtiquette: string; couleurBarre: string; ecartTeinte: number }[];
  entete: { chevauchements: string[]; texteVisible: string } | null;
  bande: { basBande: number; hautFenetre: number } | null;
  historique: { ecartBarre: number } | null;
};

/** Mesures dans le navigateur. */
function measure(page: Page, zones: string[]) {
  return page.evaluate((selectors) => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const textNodes = (root: Element) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent?.trim() && node.parentElement && visible(node.parentElement) && !node.parentElement.closest(".sr-only, option, select")) nodes.push(node as Text);
      return nodes;
    };
    const rectsOf = (node: Text, start: number, end: number) => {
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, end);
      return [...range.getClientRects()].filter((rect) => rect.width > 0.5);
    };
    const lines = (rects: DOMRect[]) => new Set(rects.map((rect) => Math.round(rect.top + rect.height / 2))).size;
    const out = selectors.map((selector) => {
      const roots = [...document.querySelectorAll(selector)].filter(visible);
      const motsCoupes: string[] = [], guillemetsSeuls: string[] = [];
      let debordeZone = false;
      for (const root of roots) {
        const box = root.getBoundingClientRect();
        for (const node of textNodes(root)) {
          const text = node.textContent ?? "";
          const re = /[^ \n\t]+/g;
          for (let match = re.exec(text); match; match = re.exec(text)) {
            let from = match.index;
            for (const part of match[0].split("\u00a0")) {
              const at = text.indexOf(part, from); from = at + part.length;
              if (part.length > 1 && lines(rectsOf(node, at, at + part.length)) > 1) motsCoupes.push(part);
            }
          }
          for (let i = 0; i < text.length; i += 1) {
            const ch = text[i];
            if (ch !== "«" && ch !== "»" && ch !== ":") continue;
            let j = ch === "«" ? i + 1 : i - 1;
            while (j >= 0 && j < text.length && /\s/.test(text[j])) j += ch === "«" ? 1 : -1;
            if (j < 0 || j >= text.length) continue;
            const a = rectsOf(node, i, i + 1)[0], b = rectsOf(node, j, j + 1)[0];
            if (a && b && Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) > 2) guillemetsSeuls.push(text.slice(Math.max(0, i - 12), i + 12));
          }
          // Texte terminé par « … » (coupé exprès, nom complet au survol) : il ne déborde pas, il est rogné.
          const clipped = getComputedStyle(node.parentElement!).textOverflow === "ellipsis";
          if (!clipped) for (const rect of rectsOf(node, 0, text.length)) if (rect.right > box.right + 1 || rect.left < box.left - 1) debordeZone = true;
        }
      }
      const boutons = roots.flatMap((root) => [...(root.matches("button") ? [root] : []), ...root.querySelectorAll("button")]).filter(visible).map((button) => {
        const r = button.getBoundingClientRect();
        const rects = textNodes(button).flatMap((node) => rectsOf(node, 0, (node.textContent ?? "").length));
        // Texte terminé par « … » dans le bouton (coupé exprès, réglage de la barre sur une ligne) : rogné, pas débordant.
        const clipped = [button, ...button.querySelectorAll("*")].some((el) => getComputedStyle(el).textOverflow === "ellipsis");
        const deborde = !clipped && (button.scrollWidth > button.clientWidth + 1 || rects.some((rect) => rect.left < r.left - 0.5 || rect.right > r.right + 0.5 || rect.top < r.top - 0.5 || rect.bottom > r.bottom + 0.5));
        return { texte: (button.textContent ?? "").trim(), deborde };
      });
      return { zone: selector, trouvee: roots.length > 0, boutons, motsCoupes, guillemetsSeuls, debordeZone };
    });

    // 5. Bouton « PDF » des barres : rien de vide à sa gauche sur sa ligne, collé au bord droit.
    const pdf = [...document.querySelectorAll("main .pdf-export-button")].filter((el) => visible(el) && !el.closest("[data-drawer-panel]")).map((button) => {
      const bar = button.parentElement as HTMLElement;
      const box = bar.getBoundingClientRect(), r = button.getBoundingClientRect();
      const row = [...bar.children].filter(visible).map((el) => el.getBoundingClientRect()).filter((rect) => Math.abs(rect.top - r.top) < 4).sort((a, b) => a.left - b.left);
      const style = getComputedStyle(bar);
      const left = box.left + parseFloat(style.paddingLeft), right = box.right - parseFloat(style.paddingRight);
      let trou = row[0].left - left;
      for (let i = 1; i < row.length; i += 1) trou = Math.max(trou, row[i].left - row[i - 1].right - (parseFloat(style.columnGap) || 0));
      return { trou: Math.round(trou * 10) / 10, collerDroite: Math.round((right - r.right) * 10) / 10, texte: (button.textContent ?? "").trim() };
    });

    // 2. Listes : le texte choisi tient dans la liste (flèche comprise).
    const canvas = document.createElement("canvas").getContext("2d")!;
    const selects = [...document.querySelectorAll("main select, [data-capture-select] select")].filter(visible).map((el) => {
      const select = el as HTMLSelectElement, style = getComputedStyle(select);
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const texte = select.selectedOptions[0]?.textContent ?? "";
      const place = select.clientWidth - parseFloat(style.paddingLeft) - Math.max(parseFloat(style.paddingRight), 16);
      return { nom: select.getAttribute("aria-label") ?? "", texte, largeurTexte: Math.round(canvas.measureText(texte).width * 10) / 10, place: Math.round(place * 10) / 10 };
    });

    // 8. Types de frais : couleur de l'étiquette = couleur de la barre.
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const hue = ([r, g, b]: number[]) => {
      const R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
      if (d < 0.0001) return -1;
      const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
      return (h * 60 + 360) % 360;
    };
    const frais = [...document.querySelectorAll(".relief-frais")].filter(visible).map((row) => {
      const label = row.querySelector("span.rounded") as HTMLElement, bar = row.querySelector(".relief-creux > *") as HTMLElement;
      const ls = getComputedStyle(label), bs = getComputedStyle(bar);
      const a = hue(rgb(ls.color)), b = hue(rgb(bs.backgroundColor));
      const ecart = a < 0 || b < 0 ? 360 : Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
      return { nom: row.querySelector("p")?.textContent ?? "", etiquette: label.textContent ?? "", couleurEtiquette: ls.color, fondEtiquette: ls.backgroundColor, couleurBarre: bs.backgroundColor, ecartTeinte: Math.round(ecart) };
    });

    // 4. En-tête : texte visible, logo et boutons ne se chevauchent pas.
    const header = document.querySelector('[data-testid="compact-header"]');
    const entete = header ? (() => {
      const current = header.querySelector('[data-header-info-current="true"]');
      const boxes: { nom: string; r: DOMRect }[] = [];
      const logo = header.querySelector("button"); if (logo) boxes.push({ nom: "logo", r: logo.getBoundingClientRect() });
      if (current) for (const p of current.querySelectorAll("p")) {
        const range = document.createRange(); range.selectNodeContents(p);
        const r = range.getBoundingClientRect(), pr = p.getBoundingClientRect();
        // Texte tronqué (« … ») : il s'arrête au bord de son paragraphe.
        boxes.push({ nom: `texte « ${(p.textContent ?? "").slice(0, 30)} »`, r: new DOMRect(pr.left, pr.top, Math.min(r.width, pr.width), pr.height) });
      }
      for (const tool of header.querySelectorAll(":scope > :last-child button, :scope > :last-child a")) if (visible(tool)) boxes.push({ nom: tool.getAttribute("aria-label") ?? (tool.textContent ?? "").trim(), r: tool.getBoundingClientRect() });
      const chevauchements: string[] = [];
      for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i].r, b = boxes[j].r;
        if (boxes[i].nom.startsWith("texte") && boxes[j].nom.startsWith("texte")) continue;
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) chevauchements.push(`${boxes[i].nom} / ${boxes[j].nom}`);
      }
      // Pendant le fondu, deux informations à moitié visibles : jamais plus d'une à pleine opacité.
      const pleines = [...header.querySelectorAll("[data-header-info]")].filter((el) => Number(getComputedStyle(el).opacity) > 0.5).length;
      if (pleines > 1) chevauchements.push(`${pleines} informations visibles à la fois`);
      return { chevauchements, texteVisible: (current?.textContent ?? "").trim() };
    })() : null;

    // 5. Bande orange du site d'essai : la fenêtre ouverte commence sous elle.
    const banner = document.querySelector("[data-environment-banner]"), panel = document.querySelector("[data-drawer-panel]");
    const bande = banner && panel ? { basBande: Math.round(banner.getBoundingClientRect().bottom), hautFenetre: Math.round(panel.getBoundingClientRect().top) } : null;

    // 6. Historique du contrôle : espace entre « PDF » et la barre verticale (bord gauche de la barre = bord droit de son ancre).
    const filters = document.querySelector("[data-control-history-filters]"), anchor = document.querySelector("[data-vertical-scrollbar]");
    const pdfButton = filters?.querySelector(".pdf-export-button");
    const historique = filters && anchor && pdfButton ? (() => {
      const thumb = anchor.querySelector('[role="scrollbar"]');
      const barLeft = thumb ? thumb.getBoundingClientRect().left : anchor.getBoundingClientRect().right;
      return { ecartBarre: Math.round((barLeft - pdfButton.getBoundingClientRect().right) * 10) / 10 };
    })() : null;

    return { zones: out, debordementPage: document.documentElement.scrollWidth - window.innerWidth, pdf, selects, frais, entete, bande, historique };
  }, zones) as Promise<Mesure>;
}

/** Le navigateur d'essai se croit toujours à l'horizontale (écran 1280×720) : on lui donne la vraie orientation de la taille
 * essayée, pour que la tablette verticale (768×1024, 820×1180) ait l'affichage vertical et non le menu latéral. */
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

/** Tailles demandées × clair et sombre ; chaque mesure est vérifiée (sans arrêter les autres captures). */
async function shoot(page: Page, name: string, sizes: Size[], zones: string[], locate: () => Promise<unknown>, extra?: (m: Mesure, where: string, size: Size) => void) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse');
  for (const dark of [false, true]) {
    await setDark(page, dark);
    for (const size of sizes) {
      const [width, height] = size;
      const where = `${name}-${dark ? "sombre" : "clair"}-${width}x${height}`;
      await page.setViewportSize({ width, height });
      await setOrientation(page, size);
      await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
      await page.waitForTimeout(700);
      await locate();
      await page.waitForTimeout(1300); // fondu de l'en-tête terminé (1 s)
      await page.screenshot({ path: `${OUT}/${where}.png` });
      const m = await measure(page, zones);
      mesures[where] = m;
      for (const zone of m.zones) {
        expect.soft(zone.trouvee, `${where} ${zone.zone} trouvée`).toBe(true);
        expect.soft(zone.motsCoupes, `${where} ${zone.zone} : mot coupé`).toEqual([]);
        expect.soft(zone.guillemetsSeuls, `${where} ${zone.zone} : guillemet seul`).toEqual([]);
        expect.soft(zone.debordeZone, `${where} ${zone.zone} : texte qui dépasse`).toBe(false);
        for (const button of zone.boutons) expect.soft(button.deborde, `${where} « ${button.texte} » dépasse de son bouton`).toBe(false);
      }
      expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
      extra?.(m, where, size);
    }
  }
  await setDark(page, false);
}

/** Fait défiler jusqu'à l'élément et le marque (de nouveau à chaque taille : l'écran peut le recréer). */
const into = (locator: Locator, mark?: string) => async () => {
  await locator.first().scrollIntoViewIfNeeded().catch(() => undefined);
  if (mark) await locator.first().evaluate((el, name) => el.setAttribute(name, ""), mark).catch(() => undefined);
};
const top = (page: Page) => async () => { await page.evaluate(() => { document.querySelector("main")?.scrollTo(0, 0); window.scrollTo(0, 0); }); };

async function nav(page: Page, label: string) {
  const button = page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first();
  await button.click({ timeout: 60_000 });
  await page.waitForTimeout(1500);
}

/** Bande orange « ENVIRONNEMENT DE TEST » telle que le site d'essai la montre (EnvironmentBanner), ajoutée dans la page d'essai. */
async function addBanner(page: Page) {
  await page.evaluate(() => {
    if (document.querySelector("[data-environment-banner]")) return;
    const band = document.createElement("div");
    band.setAttribute("data-environment-banner", "");
    band.className = "fixed inset-x-0 top-0 z-[70] bg-amber-500 px-3 py-2 text-center text-xs font-extrabold uppercase tracking-wide text-ink shadow-sm sm:text-sm";
    band.textContent = "ENVIRONNEMENT DE TEST";
    const room = document.createElement("div"); room.className = "h-9 sm:h-10";
    const root = document.getElementById("root")?.firstElementChild ?? document.body.firstElementChild!;
    root.prepend(room); root.prepend(band);
  });
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("petit lot d'affichage n° 2 (captures)", async ({ browser }) => {
  test.setTimeout(2_700_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary", "coordination_admin"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "Complexe Scolaire Les Bâtisseurs de Kinshasa", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"], schoolOptions: ["Scientifique", "Commerciale"] });
    await f.db.doc(`users/${uid("school_admin")}`).update({ name: "Administrateur Fictif", displayName: "Administrateur Fictif" });
    await f.db.doc(`users/${uid("secretary")}`).update({ name: "Compte secrétaire ESSAI", displayName: "Compte secrétaire ESSAI" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    for (const letter of ["A", "B"]) await f.put(`classes/${p1}-${letter}`, { ...base, id: `${p1}-${letter}`, name: `1ère Primaire ${letter}`, parentClassId: p1, subClassLabel: letter, section: "Primaire", active: true, createdAt: now });
    // 10 élèves en 1ère Primaire A, aucun en B : « dont 1 sans élèves ».
    const students = Array.from({ length: 10 }, (_, index) => `s${index}-${f.tag}`);
    for (const [index, id] of students.entries()) {
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom: `Mukendi${index}`, postnom: "Kasongo", prenom: "Patrick", sexe: index % 2 ? "F" : "M", className: "1ère Primaire A", classId: p1, subClassId: `${p1}-A`, subClassLabel: "A", section: "Primaire", status: "ACTIVE", birthDate: "2017-04-05", address: "", phone: "", createdAt: now });
    }
    // Trois types de frais (fictifs) : 40 % (barre rouge), 60 % (orange), 90 % (verte). Paiements d'aujourd'hui (historique).
    const today = schoolToday(undefined);
    const fees: [string, string, number, number][] = [["minerval", "Minerval", 100, 40], ["bulletin", "Frais de bulletin", 20, 12], ["assurance", "Assurance", 10, 9]];
    for (const [key, name, amount, paid] of fees) {
      await f.put(`feeTypes/${f.tag}-${key}`, { ...base, id: `${f.tag}-${key}`, name, amount, currency: "CDF", active: true, createdAt: now });
      for (const [index, studentId] of students.entries()) {
        await f.put(`payments/${f.tag}-${key}-${index}`, { ...base, id: `${f.tag}-${key}-${index}`, studentId, feeTypeId: `${f.tag}-${key}`, amount: paid, currency: "CDF", paidAt: today, createdAt: now, cashierId: uid("school_admin"), receiptNumber: `E2E-${key}-${index}` });
      }
    }
    // Parent fictif (un enfant).
    const parentUid = uid("parent"), parentId = `${f.tag}-pA`;
    f.accounts.parent = { uid: parentUid, email: `${parentUid}@example.invalid`, password: "LocalOnly-" + randomUUID() + "!" };
    await f.auth.createUser(f.accounts.parent);
    await f.auth.setCustomUserClaims(parentUid, { role: "parent", schoolId: f.school, parentId });
    await f.put(`users/${parentUid}`, { id: parentUid, role: "parent", schoolId: f.school, parentId, name: "Compte parent ESSAI", email: f.accounts.parent.email, status: "active", active: true, activeSchoolYearId: f.year });
    await f.put(`parents/${parentId}`, { ...base, id: parentId, userId: parentUid, fullName: "Compte parent ESSAI", name: "Compte parent ESSAI", lastName: "ESSAI", firstName: "Compte", phone: "+243000000000", email: f.accounts.parent.email, studentIds: [students[0]], active: true, createdAt: now });
    await f.db.doc(`students/${students[0]}`).update({ parentId });
    // Coordination fictive.
    const coordinationId = `${f.tag}-coord`;
    await f.put(`coordinations/${coordinationId}`, { id: coordinationId, name: "Coordination fictive", status: "active" });
    await f.put(`coordinationSchools/${coordinationId}__${f.school}`, { coordinationId, schoolId: f.school, active: true });
    await f.auth.setCustomUserClaims(uid("coordination_admin"), { role: "coordination_admin", schoolId: f.school, coordinationId });
    await f.db.doc(`users/${uid("coordination_admin")}`).update({ coordinationId, name: "Coordination fictive" });

    // A. Administrateur : Accueil (7, 8, tablette), Élèves (tablette), import Excel (1), bande orange (5).
    {
      const { page, context } = await f.session(browser, "school_admin", { "/api/provision-school-account": provision }, undefined, async (ctx) => {
        // 7. Toute apparition de « dont N sans élèves » pendant le chargement est notée.
        await ctx.addInitScript(() => {
          const seen: string[] = [];
          (window as unknown as { __sansEleves: string[] }).__sansEleves = seen;
          new MutationObserver(() => {
            const found = document.body?.innerText.match(/dont \d+ sans élèves/g) ?? [];
            for (const text of found) if (seen[seen.length - 1] !== text) seen.push(text);
          }).observe(document, { subtree: true, childList: true, characterData: true });
        });
      });
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        const grid = page.getByTestId("sphere-grid");
        await expect(grid).toContainText("dont 1 sans élèves", { timeout: 90_000 });
        await expect(page.locator(".relief-frais")).toHaveCount(3, { timeout: 90_000 });
        const seen = await page.evaluate(() => (window as unknown as { __sansEleves: string[] }).__sansEleves);
        mesures["7-sans-eleves-vus-pendant-le-chargement"] = seen;
        expect.soft(seen, "7 : seul le chiffre sûr est affiché").toEqual(["dont 1 sans élèves"]);
        // Mesuré : la carte « Nombre de classes » et la note sous les cartes (« Administrateurs » coupé à 320 : défaut ancien, noté pour le lot suivant).
        await shoot(page, "7-accueil-classes", [PHONES[0], WIDE[1]], ['[data-testid="sphere-grid"] .sphere-item:nth-child(2)', '[data-testid="sphere-grid"] .sphere-notes, [data-testid="sphere-grid"] .sphere-detail'], into(grid));
        const fees = page.locator(".relief-liste").first();
        await shoot(page, "8-accueil-types-de-frais", [PHONES[0], TABLETS[0], WIDE[1]], [".relief-liste"], into(fees), (m, where) => {
          expect.soft(m.frais.length, `${where} : 3 types de frais`).toBe(3);
          for (const row of m.frais) expect.soft(row.ecartTeinte, `${where} ${row.nom} ${row.etiquette} : couleur de l'étiquette ≠ barre`).toBeLessThanOrEqual(25);
          const labels = Object.fromEntries(m.frais.map((row) => [row.nom, row.etiquette.replace(/\s/g, " ")]));
          expect.soft(labels, `${where} : pourcentages inchangés`).toEqual({ Minerval: "40 %", "Frais de bulletin": "60 %", Assurance: "90 %" });
        });
        await shoot(page, "5-tablette-accueil", TABLETS, ['[data-testid="dashboard-date-controls"]'], top(page), (m, where) => {
          for (const pdf of m.pdf) {
            expect.soft(pdf.trou, `${where} : trou à gauche de « PDF »`).toBeLessThanOrEqual(1);
            expect.soft(pdf.collerDroite, `${where} : « PDF » collé à droite`).toBeLessThanOrEqual(1);
          }
        });

        // Élèves : barre du haut sur tablette.
        await nav(page, "Élèves");
        await expect(page.locator("main [data-page-line]").first()).toBeVisible({ timeout: 60_000 });
        await shoot(page, "5-tablette-eleves", TABLETS, ["main [data-page-line]"], top(page), (m, where) => {
          for (const pdf of m.pdf) {
            expect.soft(pdf.trou, `${where} : trou à gauche de « PDF »`).toBeLessThanOrEqual(1);
            expect.soft(pdf.collerDroite, `${where} : « PDF » collé à droite`).toBeLessThanOrEqual(1);
          }
        });

        // 1. Import Excel : compte rendu (un élève créé « à placer », une ligne refusée).
        await page.setViewportSize({ width: 1440, height: 900 });
        // 22/12/2026 : « Importer les élèves » est dans la liste du bouton « Ajouter ».
        await page.getByRole("button", { name: "Ajouter", exact: true }).click();
        await page.getByRole("menuitem", { name: "Importer les élèves" }).click();
        const entry = page.getByRole("dialog", { name: "Importer des élèves depuis Excel" });
        await expect(entry).toBeVisible();
        const rows = [[...IMPORT_HEADERS], ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "1ère Primaire", "", "A"], ["Nsimba", "Lukusa", "Esther", "F", "11/11/2009", "1ère Sciences", "", ""]];
        await entry.locator('input[type="file"]').setInputFiles({ name: "eleves-2026.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(buildXlsx([{ name: "Élèves", rows, widths: rows[0].map(() => 18) }])) });
        await entry.getByRole("button", { name: "Voir l'aperçu" }).click();
        const preview = page.getByRole("dialog", { name: "Aperçu avant d'enregistrer" });
        await expect(preview).toBeVisible({ timeout: 30_000 });
        await preview.getByRole("button", { name: /Enregistrer les 2 élèves prêts \(dont 1 à placer\)/ }).click();
        const report = page.getByRole("dialog", { name: "Import terminé" });
        await expect(report).toBeVisible({ timeout: 180_000 });
        const created = report.locator("[data-import-created]");
        await expect(created).toContainText("à placer");
        await shoot(page, "1-import-cree", [...PHONES, WIDE[1]], ["[data-import-created] > p"], into(created.locator("p").first()));

        // 5. Bande orange du site d'essai : la fenêtre « Import terminé » commence sous la bande.
        await addBanner(page);
        await shoot(page, "5-bande-orange-fenetre", [PHONES[0], ...TABLETS], ["[data-environment-banner]"], async () => undefined, (m, where) => {
          expect.soft(m.bande, `${where} : bande et fenêtre trouvées`).not.toBeNull();
          if (m.bande) expect.soft(m.bande.hautFenetre, `${where} : fenêtre sous la bande`).toBeGreaterThanOrEqual(m.bande.basBande);
        });
      } finally { await context.close(); }
    }

    // B. Parent : en-tête à 320 (4) et « Cotes de mes enfants » (3).
    {
      const { page, context } = await f.session(browser, "parent", {});
      try {
        await page.setViewportSize({ width: 320, height: 720 });
        const header = page.getByTestId("compact-header");
        await expect(header).toBeVisible({ timeout: 60_000 });
        await shoot(page, "4-entete-parent", [PHONES[0], PHONES[1], WIDE[1]], ['[data-testid="compact-header"] [data-header-info-current="true"]'], async () => undefined, (m, where) => {
          expect.soft(m.entete?.chevauchements ?? ["en-tête absent"], `${where} : chevauchement dans l'en-tête`).toEqual([]);
        });
        // Chaque information de l'en-tête, une par une, à 320 (le nom de l'école compris).
        await page.setViewportSize({ width: 320, height: 720 });
        const count = Number(await page.locator("[data-header-rotation]").first().getAttribute("data-header-rotation-count"));
        for (let step = 1; step <= count; step += 1) {
          await expect(page.locator(`[data-header-info="${step}"]`)).toHaveAttribute("data-header-info-current", "true", { timeout: 15_000 });
          await page.waitForTimeout(1300);
          const where = `4-entete-parent-information-${step}-clair-320x720`;
          await page.screenshot({ path: `${OUT}/${where}.png`, clip: { x: 0, y: 0, width: 320, height: 120 } });
          const m = await measure(page, []);
          mesures[where] = m.entete;
          expect.soft(m.entete?.chevauchements ?? ["en-tête absent"], `${where} : chevauchement`).toEqual([]);
        }
        // Pendant le fondu croisé de 1 s (choix de Pacifique du 11/12) : capture prise au milieu du changement.
        await page.waitForTimeout(500);
        const now1 = await page.locator('[data-header-info-current="true"]').first().getAttribute("data-header-info");
        await expect(page.locator('[data-header-info-current="true"]').first()).not.toHaveAttribute("data-header-info", now1 ?? "", { timeout: 15_000 });
        await page.waitForTimeout(450);
        await page.screenshot({ path: `${OUT}/4-entete-parent-pendant-le-fondu-clair-320x720.png`, clip: { x: 0, y: 0, width: 320, height: 120 } });
        await page.setViewportSize({ width: 1440, height: 900 });
        await setOrientation(page, [1440, 900]);
        await nav(page, "Menu");
        const children = page.getByRole("button", { name: /^Mes enfants/ }).first();
        if (await children.getAttribute("aria-expanded") !== "true") await children.click();
        const cotes = page.getByText("Cotes de mes enfants", { exact: true }).first();
        await expect(cotes).toBeVisible({ timeout: 60_000 });
        expect.soft(await page.getByText(/Côtes/).count(), "3 : « Côtes » ne s'affiche jamais").toBe(0);
        await shoot(page, "3-parent-cotes", [PHONES[0], WIDE[1]], ["[data-capture-cotes]"], into(cotes, "data-capture-cotes"));
        await cotes.click();
        const drawer = page.getByRole("dialog", { name: "Cotes de mes enfants" });
        await expect(drawer).toBeVisible({ timeout: 30_000 });
        await shoot(page, "3-parent-cotes-fenetre", [PHONES[0], WIDE[1]], ["[data-drawer-panel] h2"], async () => undefined);
      } finally { await context.close(); }
    }

    // C. Secrétaire : en-tête à 320 (4).
    {
      const { page, context } = await f.session(browser, "secretary", {});
      try {
        await page.setViewportSize({ width: 320, height: 720 });
        await expect(page.getByTestId("compact-header")).toBeVisible({ timeout: 60_000 });
        await shoot(page, "4-entete-secretaire", [PHONES[0], PHONES[1], WIDE[1]], ['[data-testid="compact-header"] [data-header-info-current="true"]'], async () => undefined, (m, where) => {
          expect.soft(m.entete?.chevauchements ?? ["en-tête absent"], `${where} : chevauchement dans l'en-tête`).toEqual([]);
        });
      } finally { await context.close(); }
    }

    // D. Coordination : Contrôle (2), Élèves sur tablette (5), Historique du contrôle (6).
    {
      const { page, context } = await f.session(browser, "coordination_admin", {});
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(3000);
        await nav(page, "Contrôle");
        const option = page.locator('main select[aria-label="Option"]').first();
        await expect(option).toBeVisible({ timeout: 60_000 });
        await shoot(page, "2-coordination-controle-options", [...PHONES, ...LATERAL, ...WIDE], ["main [data-barre-haut]"], top(page), (m, where, size) => {
          const select = m.selects.find((item) => item.nom === "Option");
          expect.soft(select, `${where} : liste Option trouvée`).toBeTruthy();
          // 640×360 : barre du haut sur UNE ligne (réglage du 18/12/2026), chaque liste abrégée par « … » : mesuré, non exigé.
          if (select && size[0] !== 640) expect.soft(select.largeurTexte, `${where} : « ${select.texte} » coupé`).toBeLessThanOrEqual(select.place);
        });
        await shoot(page, "5-tablette-coordination-controle", TABLETS, ["main [data-barre-haut]"], top(page), (m, where) => {
          for (const pdf of m.pdf) expect.soft(pdf.trou, `${where} : trou à gauche de « PDF »`).toBeLessThanOrEqual(1);
        });
        // 6. Historique du contrôle.
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByRole("button", { name: "Historique", exact: true }).first().click();
        const history = page.getByRole("dialog", { name: "Historique du contrôle" });
        await expect(history).toBeVisible({ timeout: 30_000 });
        await expect(history.getByText(/Mukendi0/i).first()).toBeVisible({ timeout: 60_000 }).catch(() => undefined);
        await shoot(page, "6-historique-controle", [WIDE[1], WIDE[0]], ["[data-control-history-filters]"], async () => undefined, (m, where) => {
          expect.soft(m.historique, `${where} : barre et bouton trouvés`).not.toBeNull();
          if (m.historique) expect.soft(m.historique.ecartBarre, `${where} : espace entre « PDF » et la barre`).toBeGreaterThanOrEqual(6);
        });
        await page.getByRole("button", { name: "Fermer l’historique" }).first().click();
        await page.waitForTimeout(800);
        await nav(page, "Élèves");
        await expect(page.locator('main select[aria-label="Option"]').first()).toBeVisible({ timeout: 60_000 });
        await shoot(page, "5-tablette-coordination-eleves", TABLETS, ["main [data-barre-haut]"], top(page), (m, where) => {
          for (const pdf of m.pdf) {
            expect.soft(pdf.trou, `${where} : trou à gauche de « PDF »`).toBeLessThanOrEqual(1);
            expect.soft(pdf.collerDroite, `${where} : « PDF » collé à droite`).toBeLessThanOrEqual(1);
          }
        });
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});
