import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
// @ts-expect-error module JavaScript des scripts d'essai, sans types
import { renderPdfPages } from "../scripts/pdfPagesToPng.mjs";

// 01/12/2026 (correction 1.52.1) : « Voir le détail » donnait une page blanche dans l'Historique des Cas sociaux.
// Les lignes ci-dessous ont le format écrit par le serveur le 29/11/2026 : l'instantané « après » d'une création ou
// d'une modification n'a ni validUntil, ni version, ni updatedAt. Affichage seulement : rien n'est envoyé ni modifié.
// Machine parfois très chargée : délais larges.
test.describe.configure({ timeout: 240000 });
let server: Server;
let origin = "";
test.beforeAll(async () => {
  test.setTimeout(120000);
  const fixture = `const year={id:'y',schoolId:'s',name:'2026-2027',status:'active',endsAt:'2027-06-30',currency:'CDF'};
 const oldYear={id:'y0',schoolId:'s',name:'2025-2026',status:'archived',endsAt:'2026-07-01',currency:'CDF'};
 const school={id:'s',name:'Complexe scolaire Les Bambins',activeSchoolYearId:'y',currency:'CDF',address:'Kinshasa',phone:'',email:'',logoUrl:''};
 const minLine=(reduction)=>({min:{feeName:'Minerval annuel',officialMinor:15000000,value:reduction/100,reductionMinor:reduction,commitmentMinor:0}});
 const students=[{id:'p1',schoolId:'s',schoolYearId:'y',nom:'MWILA',postnom:'TUMBA',prenom:'Joseph',matricule:'ECP-0001',className:'5ème Primaire',status:'ACTIVE'},
  {id:'p2',schoolId:'s',schoolYearId:'y',nom:'KAPINGA',postnom:'NTUMBA',prenom:'Esther',matricule:'ECP-0002',className:'Maternelle 2',status:'ACTIVE'}];
 const fees=[{id:'min',schoolId:'s',schoolYearId:'y',name:'Minerval annuel',amount:150000}];
 // Format du 29/11 : ce que le serveur enregistrait dans « after » (avant l'ajout de validUntil, version, updatedAt).
 const snap=(studentId,studentName,className,reduction,extra={})=>({id:'support_'+studentId,schoolId:'s',schoolYearId:'y',studentId,studentName,matricule:'',className,currency:'CDF',reason:'social',nature:'fixed',personnelId:null,thirdPartyName:'',observation:'',lines:minLine(reduction),status:'active',createdAt:'2026-11-29T13:09:00.000Z',createdBy:'admin',...extra});
 const full=(s,version,at)=>({...s,version,updatedAt:at,validUntil:'2027-06-30'});
 const a1=snap('p1','MWILA TUMBA Joseph','5ème Primaire',5000000);
 const a2=snap('p1','MWILA TUMBA Joseph','5ème Primaire',7500000,{observation:'Montant revu'});
 const d1={...full(a2,2,'2026-12-01T09:30:00.000Z'),history:[
  {id:'ev-old-create',action:'create',at:'2026-11-29T13:09:00.000Z',actorId:'admin',actorName:'Lyly BEMBO MISAMBU',actorRole:'school_admin',after:a1},
  {id:'ev-new-update',action:'update',at:'2026-12-01T09:30:00.000Z',actorId:'admin',actorName:'Lyly BEMBO MISAMBU',actorRole:'school_admin',before:full(a1,1,'2026-11-29T13:09:00.000Z'),after:a2},
 ]};
 // Ligne ancienne très incomplète : « after » sans frais, sans devise, sans élève ; puis une ligne sans « after ».
 const d2={...full(snap('p2','KAPINGA NTUMBA Esther','Maternelle 2',3000000),1,'2026-11-29T13:20:00.000Z'),history:[
  {id:'ev-incomplete',action:'create',at:'2026-11-29T13:20:00.000Z',actorName:'Lyly BEMBO MISAMBU',actorRole:'school_admin',after:{id:'support_p2',schoolId:'s',schoolYearId:'y',reason:'social'}},
  {id:'ev-missing',action:'validity-update',at:'2026-11-29T13:25:00.000Z',actorName:'Réconciliation de l’année scolaire',actorRole:'system'},
 ]};
 window.__rows=[d1,d2];
 window.__frozen=JSON.stringify(window.__rows);
 if(new URL(location.href).searchParams.get('piege')){
  // Instantané qui fait planter toute lecture : la protection locale doit garder l'écran.
  d2.history.push({id:'ev-trap',action:'update',at:'2026-11-29T13:30:00.000Z',actorName:'Lyly BEMBO MISAMBU',actorRole:'school_admin',after:new Proxy({},{get(){throw new Error('instantané illisible');}})});
 }
 const data={students,feeTypes:fees,payments:[]};`;
  const result = await build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{SocialSupportDrawer}from'./src/modules/menu/SocialSupportDrawer';${fixture}
 window.__data=data;createRoot(document.getElementById('root')).render(<SocialSupportDrawer user={{id:'a',schoolId:'s',role:'school_admin'}} school={school} years={[year,oldYear]} data={data}/>);`,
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
export async function saveSupport(input){(window.__requests??=[]).push(input);throw new Error('aucune écriture dans cet essai');}`,
          loader: "js",
        }));
        builder.onLoad({ filter: /[\\/]services[\\/]personnel\.ts$/ }, () => ({
          contents: `export const personnelRoleLabels={teacher:'Enseignant'};
export function subscribeToSchoolPersonnel({onData}){onData([]);return()=>{};}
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
    res.setHeader("Content-Type", req.url?.startsWith("/app.js") ? "text/javascript" : "text/html");
    res.end(req.url?.startsWith("/app.js") ? bundle : '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Serveur local indisponible");
  origin = `http://127.0.0.1:${address.port}`;
});
test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });

const pageErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  pageErrors.length = 0;
  await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort("blockedbyclient"));
  page.on("pageerror", (error) => pageErrors.push(error.message));
});

const line = (page: Page, text: RegExp) => page.getByTestId("support-history-event").filter({ hasText: text });
const detail = (page: Page) => page.getByTestId("support-history-detail");
const unchanged = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __rows: unknown; __frozen: string; __requests?: unknown[] };
  return { same: JSON.stringify(w.__rows) === w.__frozen, requests: w.__requests?.length ?? 0 };
});
async function openHistory(page: Page, query = "") {
  await page.goto(`${origin}/${query}`, { timeout: 120000 });
  await page.getByRole("tab", { name: "Historique", exact: true }).click();
  await expect(page.getByTestId("support-history-event")).not.toHaveCount(0, { timeout: 60000 });
}

for (const width of [320, 1440]) {
  test(`à ${width} px : « Voir le détail » et « Anciennes valeurs » marchent sur les lignes du 29/11 et les nouvelles`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await openHistory(page);
    await page.screenshot({ path: testInfo.outputPath(`historique-${width}.png`), fullPage: true });

    // Ligne du 29/11 (format ancien, sans date de fin) : plus de page blanche.
    const old = line(page, /MWILA TUMBA Joseph — Prise en charge créée/);
    await old.getByRole("button", { name: "Voir le détail" }).click();
    await expect(detail(page)).toContainText("MWILA TUMBA Joseph — 5ème Primaire");
    await expect(detail(page)).toContainText("Complexe scolaire Les Bambins · 2026-2027");
    await expect(detail(page)).toContainText("Cas social · Réduction en montant fixe");
    await expect(detail(page)).toContainText("Responsable : Section primaire");
    await expect(detail(page)).toContainText("Active");
    await expect(detail(page)).toContainText("Minerval annuel : réduction 50 000,00 FC");
    await expect(page.getByRole("tab", { name: "Historique", exact: true })).toBeVisible();
    await detail(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`detail-ancienne-ligne-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Fermer le détail de l’historique" }).click();
    await expect(detail(page)).toHaveCount(0);

    // Nouvelle ligne (modification du 01/12) : détail et anciennes valeurs.
    const recent = line(page, /MWILA TUMBA Joseph — Prise en charge modifiée/);
    await recent.getByRole("button", { name: "Voir le détail" }).click();
    await expect(detail(page)).toContainText("Minerval annuel : réduction 75 000,00 FC");
    await expect(detail(page)).toContainText("Montant revu");
    await detail(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`detail-nouvelle-ligne-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Fermer le détail de l’historique" }).click();
    await recent.getByRole("button", { name: "Anciennes valeurs" }).click();
    await expect(detail(page)).toContainText("Minerval annuel : réduction 50 000,00 FC");
    await expect(detail(page)).toContainText("Active");

    // Lignes anciennes incomplètes : textes clairs.
    await page.getByRole("button", { name: "Fermer le détail de l’historique" }).click();
    await line(page, /KAPINGA NTUMBA Esther — Prise en charge créée/).getByRole("button", { name: "Voir le détail" }).click();
    await expect(detail(page)).toContainText("Élève non renseigné — Classe non renseignée");
    await expect(detail(page)).toContainText("Aucun frais enregistré dans cette ligne.");
    await page.getByRole("button", { name: "Fermer le détail de l’historique" }).click();
    await line(page, /KAPINGA NTUMBA Esther — Clôture modifiée/).getByRole("button", { name: "Voir le détail" }).click();
    await expect(detail(page)).toContainText("Le détail de cette ligne ancienne ne peut pas être affiché.");

    // Aucune boîte plus large que l'écran.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(pageErrors).toEqual([]);
    expect(await unchanged(page)).toEqual({ same: true, requests: 0 });
  });
}

test("instantané qui fait planter la lecture : message clair dans le tiroir, l'écran reste affiché", async ({ page }, testInfo) => {
  await openHistory(page, "?piege=1");
  await line(page, /KAPINGA NTUMBA Esther — Prise en charge modifiée/).getByRole("button", { name: "Voir le détail" }).click();
  await expect(detail(page)).toContainText("Le détail de cette ligne ancienne ne peut pas être affiché.");
  await expect(page.getByRole("tab", { name: "Historique", exact: true })).toBeVisible();
  await expect(page.getByTestId("support-history-event")).toHaveCount(5);
  await page.screenshot({ path: testInfo.outputPath("detail-protege.png"), fullPage: true });
  // Une autre ligne s'ouvre ensuite normalement.
  await page.getByRole("button", { name: "Fermer le détail de l’historique" }).click();
  await line(page, /MWILA TUMBA Joseph — Prise en charge créée/).getByRole("button", { name: "Voir le détail" }).click();
  await expect(detail(page)).toContainText("Minerval annuel : réduction 50 000,00 FC");
  await page.getByRole("button", { name: "Fermer le détail de l’historique" }).click();
  await expect(detail(page)).toHaveCount(0);
});

for (const width of [320, 1440]) {
  test(`PDF de l'Historique à ${width} px avec des lignes du 29/11 : montants lus, « Non renseigné » si absents`, async ({ page, browser }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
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
      const w = window as unknown as { __pdf: string[] };
      w.__pdf = [];
      new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && node.classList.contains("acadea-pdf")) setTimeout(() => w.__pdf.push(node.innerText), 0);
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await openHistory(page);
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    await page.waitForFunction(() => (window as unknown as { __pdf: unknown[] }).__pdf.length > 0, null, { timeout: 120000 });
    const text = (await page.evaluate(() => (window as unknown as { __pdf: string[] }).__pdf.at(-1)!)).replace(/\s+/g, " ");
    for (const expected of ["MWILA TUMBA Joseph", "Prise en charge créée", "Prise en charge modifiée", "50 000,00 FC de réduction", "75 000,00 FC de réduction", "Non renseigné", "Clôture modifiée"]) {
      expect(text).toContain(expected);
    }
    await page.waitForFunction(() => !!(window as unknown as { __pdfBytes?: string }).__pdfBytes, null, { timeout: 120000 });
    const bytes = Buffer.from(await page.evaluate(() => (window as unknown as { __pdfBytes: string }).__pdfBytes), "base64");
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(await renderPdfPages(browser, bytes, testInfo.outputPath(`historique-pdf-${width}.png`))).toBeGreaterThan(0);
    expect(pageErrors).toEqual([]);
    expect(await unchanged(page)).toEqual({ same: true, requests: 0 });
  });
}
