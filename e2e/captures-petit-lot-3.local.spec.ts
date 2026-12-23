import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { fixture } from "./support/emulatorRecipe";

// 23/12/2026 — petit lot d'affichage n° 3 : captures, émulateur local et données fictives seulement.
// A. Accueil de l'Administrateur à 320 : « Administrateurs » en entier dans sa carte (jamais « Administrateur / s ») ;
// B. Élèves du Secrétaire à 320 : le texte d'aide « Rechercher » se lit en entier dans sa case ;
// C. PDF « Tableau d'homogénéité d'âge » : dates de naissance jj/mm/aaaa (jamais « 2012-09-25 ») ;
// D. tableaux PDF (liste des élèves, du personnel, des parents) : « — » au lieu de « Non renseigné(e) ».
// Écrans : 320 et 1440, clair et sombre. PDF : « avant » (code de main) et « après » (code de la PR), même données fictives.
// Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petit-lot-affichage-3";
const now = "2026-12-23T07:00:00.000Z";
type Size = readonly [number, number];
const SIZES: Size[] = [[320, 720], [1440, 900]];
const mesures: Record<string, unknown> = {};

type Mesure = {
  motsCoupes: string[];
  debordeZone: boolean;
  trouvee: boolean;
  debordementPage: number;
  recherche: { texte: string; largeurTexte: number; place: number } | null;
};

/** Mots coupés en deux lignes et texte qui dépasse de la zone ; texte d'aide de la recherche des Élèves. */
function measure(page: Page, zone: string) {
  return page.evaluate((selector) => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const rectsOf = (node: Text, start: number, end: number) => {
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, end);
      return [...range.getClientRects()].filter((rect) => rect.width > 0.5);
    };
    const lines = (rects: DOMRect[]) => new Set(rects.map((rect) => Math.round(rect.top + rect.height / 2))).size;
    const roots = [...document.querySelectorAll(selector)].filter(visible);
    const motsCoupes: string[] = [];
    let debordeZone = false;
    for (const root of roots) {
      const box = root.getBoundingClientRect();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        if (!node.textContent?.trim() || !node.parentElement || !visible(node.parentElement) || node.parentElement.closest(".sr-only, option, select")) continue;
        const text = node.textContent;
        const re = /[^ \n\t\u00a0]+/g;
        for (let match = re.exec(text); match; match = re.exec(text)) if (match[0].length > 1 && lines(rectsOf(node, match.index, match.index + match[0].length)) > 1) motsCoupes.push(match[0]);
        if (getComputedStyle(node.parentElement).textOverflow !== "ellipsis") for (const rect of rectsOf(node, 0, text.length)) if (rect.right > box.right + 1 || rect.left < box.left - 1) debordeZone = true;
      }
    }
    const input = document.querySelector<HTMLInputElement>('main [data-page-line="eleves"] label > input');
    const recherche = input && visible(input) ? (() => {
      const style = getComputedStyle(input);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const place = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return { texte: input.placeholder, largeurTexte: Math.round(canvas.measureText(input.placeholder).width * 10) / 10, place: Math.round(place * 10) / 10 };
    })() : null;
    return { motsCoupes, debordeZone, trouvee: roots.length > 0, debordementPage: document.documentElement.scrollWidth - window.innerWidth, recherche };
  }, zone) as Promise<Mesure>;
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

/** 320 et 1440 × clair et sombre ; chaque mesure est vérifiée (sans arrêter les autres captures). */
async function shoot(page: Page, name: string, zone: string, extra?: (m: Mesure, where: string, size: Size) => void) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse');
  for (const dark of [false, true]) {
    await setDark(page, dark);
    for (const size of SIZES) {
      const [width, height] = size;
      const where = `${name}-${dark ? "sombre" : "clair"}-${width}x${height}`;
      await page.setViewportSize({ width, height });
      await setOrientation(page, size);
      await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
      await page.waitForTimeout(700);
      await page.evaluate(() => { document.querySelector("main")?.scrollTo(0, 0); window.scrollTo(0, 0); });
      await page.waitForTimeout(1300);
      await page.screenshot({ path: `${OUT}/${where}.png` });
      const m = await measure(page, zone);
      mesures[where] = m;
      expect.soft(m.trouvee, `${where} ${zone} trouvée`).toBe(true);
      expect.soft(m.motsCoupes, `${where} : mot coupé`).toEqual([]);
      expect.soft(m.debordeZone, `${where} : texte qui dépasse`).toBe(false);
      expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
      extra?.(m, where, size);
    }
  }
  await setDark(page, false);
}

async function nav(page: Page, label: string) {
  await page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first().click({ timeout: 60_000 });
  await page.waitForTimeout(1500);
}

test.describe.configure({ mode: "serial" });

test("petit lot d'affichage n° 3 : écrans (captures)", async ({ browser }) => {
  test.setTimeout(1_500_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Écrans : émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "Complexe Scolaire Les Bâtisseurs de Kinshasa", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"] });
    await f.db.doc(`users/${uid("school_admin")}`).update({ name: "Administrateur Fictif", displayName: "Administrateur Fictif" });
    await f.db.doc(`users/${uid("secretary")}`).update({ name: "Compte secrétaire ESSAI", displayName: "Compte secrétaire ESSAI" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    for (let index = 0; index < 4; index += 1) {
      const id = `s${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom: `Mukendi${index}`, postnom: "Kasongo", prenom: "Patrick", sexe: index % 2 ? "F" : "M", className: "1ère Primaire", classId: p1, section: "Primaire", status: "ACTIVE", birthDate: "2017-04-05", address: "", phone: "", createdAt: now });
    }

    // A. Administrateur : cartes de l'Accueil.
    {
      const { page, context } = await f.session(browser, "school_admin", {});
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        const grid = page.getByTestId("sphere-grid").first();
        await expect(grid).toContainText("Administrateurs", { timeout: 90_000 });
        await shoot(page, "A-accueil-cartes", '[data-testid="sphere-grid"] .sphere-label');
      } finally { await context.close(); }
    }

    // B. Secrétaire : barre des Élèves.
    {
      const { page, context } = await f.session(browser, "secretary", {});
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(2000);
        await nav(page, "Élèves");
        await expect(page.locator('main [data-page-line="eleves"] label > input').first()).toBeVisible({ timeout: 60_000 });
        await shoot(page, "B-secretaire-eleves-recherche", 'main [data-page-line="eleves"]', (m, where) => {
          expect.soft(m.recherche, `${where} : case de recherche trouvée`).not.toBeNull();
          if (m.recherche) expect.soft(m.recherche.largeurTexte, `${where} : « ${m.recherche.texte} » coupé`).toBeLessThanOrEqual(m.recherche.place);
        });
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures-ecrans.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});

// C et D : vrais PDF, fabriqués dans un navigateur sans Firebase (données fictives), « avant » = code de main.
const PDF_ENTRY = (root: string) => `
  export { exportAgeHomogeneityPdf, exportStudentsPdf } from ${JSON.stringify(join(root, "src/utils/studentPdf.ts"))};
  export { printPersonnelListPdf } from ${JSON.stringify(join(root, "src/utils/personnelPdf.ts"))};
  export { printParentsDirectoryPdf } from ${JSON.stringify(join(root, "src/utils/parentsDirectoryPdf.ts"))};
`;

async function bundle(root: string, out: string) {
  const entry = join(out, "entree.ts");
  await writeFile(entry, PDF_ENTRY(root).replace(/\\\\/g, "/"));
  const file = join(out, "pdf.js");
  await build({ entryPoints: [entry], outfile: file, bundle: true, platform: "browser", format: "iife", globalName: "PdfLot3", logLevel: "silent",
    nodePaths: [resolve("node_modules")],
    define: { "import.meta.env": JSON.stringify({ DEV: true, VITE_APP_ENV: "staging" }) },
    // Aucune connexion Firebase : le module firebase est remplacé par une version vide.
    plugins: [{ name: "pdf-sans-firebase", setup(builder) {
      builder.onResolve({ filter: /(^|\/)firebase$/ }, (args) => args.path.startsWith(".") ? { path: "firebase-vide", namespace: "pdf-lot-3" } : undefined);
      builder.onLoad({ filter: /.*/, namespace: "pdf-lot-3" }, () => ({ contents: "export const firebaseConfig = {}; export const firebaseEnvironment = {}; export const firebaseReady = false; export const app = undefined; export const auth = undefined; export const db = undefined; export const storage = undefined;", loader: "js" }));
    } }],
  });
  return file;
}

test("petit lot d'affichage n° 3 : PDF avant / après (captures)", async ({ browser }) => {
  test.setTimeout(600_000);
  await mkdir(OUT, { recursive: true });
  const work = await mkdtemp(join(tmpdir(), "acadea-lot3-"));
  // « Avant » : les fichiers src de main (même dépôt), sans rien changer au dossier de travail.
  const mainTree = join(work, "main");
  await mkdir(mainTree, { recursive: true });
  const base = process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : "origin/main";
  execFileSync("git", ["archive", "--format=tar", "-o", join(work, "main.tar"), base, "src", "api/_lib"]);
  // Chemin relatif : le tar de Git pour Windows lit « C: » comme un autre ordinateur.
  execFileSync("tar", ["-xf", "../main.tar"], { cwd: mainTree });
  const pdfMesures: Record<string, unknown> = {};
  for (const [etape, root] of [["avant", mainTree], ["apres", resolve(".")]] as const) {
    const outDir = join(work, etape); await mkdir(outDir, { recursive: true });
    const script = await bundle(root, outDir);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      await page.setContent("<!doctype html><html lang='fr'><body></body></html>");
      await page.addScriptTag({ path: script });
      const school = { id: "e2e-school", name: "École fictive Les Bâtisseurs", activeSchoolYearId: "e2e-year", status: "active", address: "Kinshasa", phone: "", email: "" };
      const year = { id: "e2e-year", schoolId: "e2e-school", name: "2026-2027", status: "active" };
      const pupils = [
        { id: "pupil-1", schoolId: "e2e-school", schoolYearId: "e2e-year", matricule: "E2E-1", nom: "ALPHA", postnom: "Kanku", prenom: "Alice", sexe: "F", className: "1ère Primaire", birthDate: "2019-09-25" },
        { id: "pupil-2", schoolId: "e2e-school", schoolYearId: "e2e-year", matricule: "E2E-2", nom: "BETA", postnom: "", prenom: "Boris", sexe: "M", className: "1ère Primaire", birthDate: "2018-12-01T00:00:00.000Z" },
        { id: "pupil-3", schoolId: "e2e-school", schoolYearId: "e2e-year", matricule: "E2E-3", nom: "GAMMA", postnom: "", prenom: "Grâce", sexe: "F", className: "1ère Primaire" },
      ];
      const jobs: [string, string][] = [
        ["C-homogeneite-age", "exportAgeHomogeneityPdf(school, year, pupils, {})"],
        ["D-liste-eleves", "exportStudentsPdf(school, year, pupils, ['Élèves fictifs'])"],
        ["D-liste-personnel", "printPersonnelListPdf(school, [{ id: 't-1', name: 'KABEYA Ilunga Alice', email: 'alice@exemple.invalid', phone: '', role: 'teacher', schoolId: 'e2e-school', sectionIds: [] }], 'active', new Date('2026-12-23T08:00:00Z'))"],
        ["D-liste-parents", "printParentsDirectoryPdf({ school, year, entries: [{ parent: { id: 'p1', fullName: '', phone: '', email: '', studentIds: [] }, children: [], searchableText: '' }, { parent: { id: 'p2', fullName: 'MBALA Françoise', phone: '+243 000 000 000', email: '', studentIds: ['pupil-1'] }, children: [{ studentId: 'pupil-1', displayName: 'ALPHA Kanku Alice', classLabel: '1ère Primaire' }], searchableText: '' }], classFilterLabel: '', printedAt: new Date('2026-12-23T08:00:00Z') })"],
      ];
      for (const [name, call] of jobs) {
        await page.evaluate(async ({ call, school, year, pupils }) => {
          const api = (window as unknown as { PdfLot3: Record<string, (...args: unknown[]) => Promise<void>> }).PdfLot3;
          await new Function("api", "school", "year", "pupils", `with (api) { return ${call}; }`)(api, school, year, pupils);
        }, { call, school, year, pupils });
        const link = page.locator("[data-pdf-download]");
        await expect(link).toHaveAttribute("href", /^blob:/, { timeout: 60_000 });
        const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector<HTMLAnchorElement>("[data-pdf-download]")!.href)).arrayBuffer())));
        const pdf = await getDocument({ data: new Uint8Array(bytes) }).promise;
        let texte = "";
        for (let number = 1; number <= pdf.numPages; number += 1) {
          const pdfPage = await pdf.getPage(number);
          texte += " " + (await pdfPage.getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ");
          const viewport = pdfPage.getViewport({ scale: 1.5 });
          const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
          await pdfPage.render({ canvasContext: canvas.getContext("2d") as never, viewport, canvas: canvas as never }).promise;
          await writeFile(`${OUT}/${name}-${etape}-page-${number}.png`, canvas.toBuffer("image/png"));
        }
        const datesBrutes = texte.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
        const nonRenseigne = texte.match(/Non renseign\w*/g) ?? [];
        pdfMesures[`${name}-${etape}`] = { pages: pdf.numPages, datesBrutes, nonRenseigne, tirets: (texte.match(/—/g) ?? []).length };
        if (etape === "apres") {
          expect.soft(datesBrutes, `${name} après : date brute`).toEqual([]);
          expect.soft(nonRenseigne, `${name} après : « Non renseigné »`).toEqual([]);
          if (name === "C-homogeneite-age") expect.soft(texte, `${name} après : 01/12/2018`).toContain("01/12/2018");
        }
        await page.locator("[data-pdf-close]").click();
      }
    } finally { await page.close(); }
  }
  await writeFile(`${OUT}/mesures-pdf.json`, JSON.stringify(pdfMesures, null, 1));
});
