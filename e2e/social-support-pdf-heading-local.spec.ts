import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
// @ts-expect-error module JavaScript des scripts d'essai, sans types
import { renderPdfPages } from "../scripts/pdfPagesToPng.mjs";

// 01/12/2026 (décision de Pacifique, 1.52.2) : PDF « Liste des cas sociaux et prises en charge » lisible.
// Titre et année scolaire en cours, seulement les filtres choisis, responsable « NOM, Fonction »,
// natures « Exonération totale / partielle (x %) / Montant unique », nom de fichier sans code, date sans secondes.
// Affichage seulement : les montants restent ceux du calcul habituel, au centime. Données fictives, sans réseau.
// PDF_MAQUETTE_DIR : dossier où ranger aussi l'image du PDF (maquette pour Pacifique).
let server: Server;
let origin = "";
test.beforeAll(async () => {
  test.setTimeout(120000);
  const fixture = `const year={id:'y',schoolId:'s',name:'2026-2027',status:'active',endsAt:'2099-06-30',currency:'CDF'};
 const school={id:'s',name:'Complexe scolaire Les Bambins',activeSchoolYearId:'y',currency:'CDF',address:'Kinshasa',phone:'',email:'',logoUrl:''};
 const line=(official,value,reduction)=>({min:{feeName:'Minerval annuel',officialMinor:official,value,reductionMinor:reduction,commitmentMinor:0}});
 const pupil=(id,nom,postnom,prenom,className,lines)=>({id,schoolId:'s',schoolYearId:'y',nom,postnom,prenom,matricule:'ECP-'+id,className,status:'ACTIVE',financialSupport:{['d-'+id]:{id:'d-'+id,schoolYearId:'y',lines}}});
 const students=[
  pupil('p1','TOVU','MAKANDA','Esther','5ème Primaire',line(15000000,50,7500000)),
  pupil('p2','KABONGO','MUTOMBO','Grâce','Maternelle 2',line(15000000,0,15000000)),
  pupil('p3','NSIMBA','KIALA','Merveille','7ème CTEB',line(15000000,50000,5000000)),
  pupil('p4','ILUNGA','TSHIBANGU','Josué','2ème Humanité',line(15000000,30,4500000)),
 ];
 const fees=[{id:'min',schoolId:'s',schoolYearId:'y',name:'Minerval annuel',amount:150000},{id:'fon',schoolId:'s',schoolYearId:'y',name:'Frais de fonctionnement',amount:45000}];
 const decision=(id,studentId,studentName,className,reason,nature,lines,extra={})=>({id,schoolId:'s',schoolYearId:'y',studentId,studentName,matricule:'',className,reason,nature,personnelId:null,thirdPartyName:'',observation:'',lines,status:'active',version:1,validUntil:'2099-06-30',createdAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-01T00:00:00Z',currency:'CDF',history:[],...extra});
 window.__rows=[
  decision('d-p1','p1','TOVU MAKANDA Esther','5ème Primaire','personnel','percent',line(15000000,50,7500000),{personnelId:'t1'}),
  decision('d-p2','p2','KABONGO MUTOMBO Grâce','Maternelle 2','direction','full',line(15000000,0,15000000)),
  decision('d-p3','p3','NSIMBA KIALA Merveille','7ème CTEB','social','fixed',line(15000000,50000,5000000)),
  decision('d-p4','p4','ILUNGA TSHIBANGU Josué','2ème Humanité','scholarship','percent',line(15000000,30,4500000)),
 ];
 window.__frozen=JSON.stringify(window.__rows);
 const data={students,feeTypes:fees,payments:[{id:'pay1',schoolId:'s',schoolYearId:'y',studentId:'p1',feeTypeId:'min',amount:40000},{id:'pay2',schoolId:'s',schoolYearId:'y',studentId:'p3',feeTypeId:'fon',amount:20000}]};`;
  const result = await build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{SocialSupportDrawer}from'./src/modules/menu/SocialSupportDrawer';${fixture}
 window.__data=data;createRoot(document.getElementById('root')).render(<SocialSupportDrawer user={{id:'a',schoolId:'s',role:'school_admin'}} school={school} years={[year]} data={data}/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    jsx: "automatic",
    bundle: true,
    write: false,
    format: "iife",
    define: { "import.meta.env": JSON.stringify({ VITE_APP_ENV: "staging", VITE_FIREBASE_API_KEY: "test-public-api-key", VITE_FIREBASE_AUTH_DOMAIN: "acadea-staging.firebaseapp.com", VITE_FIREBASE_PROJECT_ID: "acadea-staging", VITE_FIREBASE_STORAGE_BUCKET: "acadea-staging.firebasestorage.app", VITE_FIREBASE_MESSAGING_SENDER_ID: "123", VITE_FIREBASE_APP_ID: "1:123:web:test" }) },
    plugins: [{
      name: "local-only-services",
      setup(builder) {
        builder.onLoad({ filter: /[\\/]services[\\/]socialSupport\.ts$/ }, () => ({
          contents: `export async function reconcileSupport(){}export async function loadSupportPersonnel(){return [];}
export function subscribeSupport(id,onData){onData(window.__rows);return()=>{};}
export function subscribeSupportContext(id,onData){for(const name of ['students','payments','feeTypes'])onData({[name]:window.__data[name]});return()=>{};}
export async function saveSupport(input){(window.__requests??=[]).push(input);throw Error('local');}`,
          loader: "js",
        }));
        builder.onLoad({ filter: /[\\/]services[\\/]personnel\.ts$/ }, () => ({
          contents: `export const personnelRoleLabels={teacher:'Enseignant'};
export function subscribeToSchoolPersonnel({onData}){onData([{id:'t1',name:'Jonathan TOVU NGONGO',role:'teacher'}]);return()=>{};}
export function subscribeToServicePersonnel({onData}){onData([]);return()=>{};}`,
          loader: "js",
        }));
      },
    }],
  });
  const bundle = result.outputFiles[0].text;
  const cssFile = readdirSync("dist/assets").find((name) => name.endsWith(".css"));
  const css = cssFile ? readFileSync(`dist/assets/${cssFile}`, "utf8") : "";
  server = createServer((req, res) => {
    if (req.url === "/styles.css") { res.setHeader("Content-Type", "text/css"); res.end(css); return; }
    res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : "text/html");
    res.end(req.url === "/app.js" ? bundle : '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Serveur local indisponible");
  origin = `http://127.0.0.1:${address.port}`;
});
test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort("blockedbyclient"));
  page.on("pageerror", (error) => console.error("Local UI:", error.message));
  await page.addInitScript(() => {
    const original = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      if (blob instanceof Blob && blob.type === "application/pdf") void blob.arrayBuffer().then((buffer) => {
        let binary = "";
        for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
        (window as unknown as { __pdfBytes: string }).__pdfBytes = btoa(binary);
      });
      return original(blob);
    };
    const w = window as unknown as { __pdf: { text: string; title: string; subtitle: string; date: string; cells: string[][]; glued: string[]; cut: string[] }[] };
    w.__pdf = [];
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || !node.classList.contains("acadea-pdf")) continue;
        setTimeout(() => {
          const block = node.querySelector(".document-title");
          const glued: string[] = [];
          const cut: string[] = [];
          for (const span of node.querySelectorAll<HTMLElement>(".support-amount")) {
            if (!/^(Officiel|Réduction|Encaissé|Solde) \S/.test((span.textContent ?? "").replace(/\s/g, " "))) glued.push(span.textContent ?? "");
            // Un montant coupé en deux lignes ferait plus d'une boîte de texte.
            if (span.getClientRects().length !== 1) cut.push(span.textContent ?? "");
          }
          w.__pdf.push({
            text: node.innerText,
            title: block?.querySelector("h2")?.textContent ?? "",
            subtitle: block?.querySelector("span")?.textContent ?? "",
            date: block?.querySelector("small")?.textContent ?? "",
            cells: [...node.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim())),
            glued,
            cut,
          });
        }, 0);
      }
    }).observe(document, { childList: true, subtree: true });
  });
});

type PdfSeen = { text: string; title: string; subtitle: string; date: string; cells: string[][]; glued: string[]; cut: string[] };
const lastPdf = async (page: import("@playwright/test").Page) => {
  await page.waitForFunction(() => (window as unknown as { __pdf: unknown[] }).__pdf.length > 0, null, { timeout: 30000 });
  return page.evaluate(() => (window as unknown as { __pdf: PdfSeen[] }).__pdf.at(-1)!);
};
const space = (text: string) => text.replace(/\s+/g, " ");

for (const width of [320, 1440]) {
  test(`PDF des Cas sociaux à ${width} px : titre, année en cours, filtres choisis seulement, responsable, nature, date, nom du fichier`, async ({ page, browser }, testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin);
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    const pdf = await lastPdf(page);
    expect(pdf.title).toBe("Liste des cas sociaux et prises en charge");
    // Aucun filtre choisi : seulement l'année scolaire en cours, lue dans l'école.
    expect(pdf.subtitle).toBe("Année scolaire 2026-2027");
    expect(pdf.text).not.toMatch(/Recherche :|Classe : Toutes|Frais : Tous|Motif : Tous|Statut : Tous/);
    // Date sans les secondes : « 01/12/2026 à 18 h 54 ».
    expect(space(pdf.date)).toMatch(/^Date de génération : \d{2}\/\d{2}\/\d{4} à \d{2} h \d{2}$/);
    const row = (name: string) => pdf.cells.find((cells) => cells[0].startsWith(name))!;
    expect(row("TOVU MAKANDA Esther").slice(1, 4)).toEqual(["Personnel de l’école", "Exonération partielle (50 %)", "Jonathan TOVU NGONGO, Enseignant"].map(space));
    expect(row("KABONGO MUTOMBO Grâce").slice(1, 4)).toEqual(["Décision de la direction", "Exonération totale", "Section maternelle"]);
    expect(row("NSIMBA KIALA Merveille").slice(1, 4)).toEqual(["Cas social", "Montant unique", "Section secondaire - CTEB"]);
    expect(row("ILUNGA TSHIBANGU Josué").slice(2, 3).map(space)).toEqual(["Exonération partielle (30 %)"]);
    expect(pdf.text).not.toMatch(/enfant de|Réduction en pourcentage|Réduction en montant fixe/);
    // Montants : ceux du calcul habituel, au centime ; aucun collé à un mot, aucun coupé.
    for (const amount of ["Officiel 150 000,00 FC", "Réduction 75 000,00 FC", "Encaissé 40 000,00 FC", "Solde 35 000,00 FC", "Encaissé 20 000,00 FC", "Solde 25 000,00 FC"]) {
      expect(space(row(amount.startsWith("Encaissé 20") || amount.startsWith("Solde 25") ? "NSIMBA" : "TOVU").at(-1)!)).toContain(amount);
    }
    expect(pdf.glued).toEqual([]);
    expect(pdf.cut).toEqual([]);
    // Nom du fichier : école et année, sans code.
    await expect(page.locator("[data-pdf-download]")).toHaveAttribute("download", "Cas-sociaux-Complexe-scolaire-Les-Bambins-2026-2027.pdf");
    await page.waitForFunction(() => !!(window as unknown as { __pdfBytes?: string }).__pdfBytes, null, { timeout: 30000 });
    const bytes = Buffer.from(await page.evaluate(() => (window as unknown as { __pdfBytes: string }).__pdfBytes), "base64");
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(await renderPdfPages(browser, bytes, testInfo.outputPath(`cas-sociaux-${width}.png`))).toBeGreaterThan(0);
    const dir = process.env.PDF_MAQUETTE_DIR;
    if (dir) { mkdirSync(dir, { recursive: true }); await renderPdfPages(browser, bytes, join(dir, `pdf-cas-sociaux-${width}px.png`)); }
    const w = await page.evaluate(() => ({ same: JSON.stringify((window as unknown as { __rows: unknown }).__rows) === (window as unknown as { __frozen: string }).__frozen, requests: (window as unknown as { __requests?: unknown[] }).__requests?.length ?? 0 }));
    expect(w).toEqual({ same: true, requests: 0 });
  });
}

test("PDF des Cas sociaux : un filtre choisi est écrit, les autres non", async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto(origin);
  await page.getByLabel("Filtres", { exact: true }).selectOption("class");
  await page.getByLabel("Classe", { exact: true }).selectOption("5ème Primaire");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  const pdf = await lastPdf(page);
  expect(pdf.subtitle).toBe("Année scolaire 2026-2027 · Classe : 5ème Primaire");
  expect(pdf.cells.map((cells) => cells[0].split(" / ")[0])).toEqual(["TOVU MAKANDA Esther"]);
  const dir = process.env.PDF_MAQUETTE_DIR;
  if (dir) {
    await page.waitForFunction(() => !!(window as unknown as { __pdfBytes?: string }).__pdfBytes, null, { timeout: 30000 });
    const bytes = Buffer.from(await page.evaluate(() => (window as unknown as { __pdfBytes: string }).__pdfBytes), "base64");
    await renderPdfPages(browser, bytes, join(dir, "pdf-cas-sociaux-filtre-classe.png"));
  }
});
