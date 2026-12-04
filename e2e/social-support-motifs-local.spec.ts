import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
// @ts-expect-error module JavaScript des scripts d'essai, sans types
import { renderPdfPages } from "../scripts/pdfPagesToPng.mjs";

// 01/12/2026 (décision de Pacifique) : motif choisi pour chaque élève, plus de case « Responsable ».
// Le responsable est calculé à l'affichage : membre du personnel choisi, sinon section de l'enfant.
// Les décisions déjà enregistrées s'affichent ainsi sans aucune écriture ; aucun montant ne change.
let server: Server;
let origin = "";
test.beforeAll(async () => {
  test.setTimeout(120000);
  const fixture = `const year={id:'y',schoolId:'s',name:'2026-2027',status:'active',endsAt:'2099-06-30',currency:'CDF'};
 const oldYear={id:'y0',schoolId:'s',name:'2025-2026',status:'archived',endsAt:'2026-07-01',currency:'CDF'};
 const school={id:'s',name:'Complexe scolaire Les Bambins',activeSchoolYearId:'y',currency:'CDF',address:'Kinshasa',phone:'',email:'',logoUrl:''};
 const minLine=(reduction)=>({min:{feeName:'Minerval annuel',officialMinor:15000000,value:50,reductionMinor:reduction,commitmentMinor:0}});
 const pupil=(id,nom,postnom,prenom,matricule,className,lines)=>({id,schoolId:'s',schoolYearId:'y',nom,postnom,prenom,matricule,className,status:'ACTIVE',...(lines?{financialSupport:{['d-'+id]:{id:'d-'+id,schoolYearId:'y',lines}}}:{})});
 const students=[
  pupil('p1','MBUYI','KALALA','Sarah','ECP-0142','Maternelle 2',minLine(7500000)),
  pupil('p2','KABONGO','MUTOMBO','Grâce','ECP-0088','5ème Primaire',minLine(15000000)),
  pupil('p3','NSIMBA','KIALA','Merveille','ECP-0175','7ème CTEB',minLine(5000000)),
  pupil('p4','ILUNGA','TSHIBANGU','Josué','ECP-0103','2ème Humanité',minLine(3000000)),
  pupil('p5','BOSOLO','NGOMA','Ruth','ECP-0190','Classe spéciale',minLine(1000000)),
  pupil('p6','MAKIESE','LUZOLO','David','ECP-0201','3ème Primaire',minLine(2000000)),
 ];
 const fees=[{id:'min',schoolId:'s',schoolYearId:'y',name:'Minerval annuel',amount:150000},{id:'fon',schoolId:'s',schoolYearId:'y',name:'Frais de fonctionnement',amount:45000}];
 const decision=(id,studentId,studentName,className,reason,nature,reduction,extra={})=>{const d={id,schoolId:'s',schoolYearId:'y',studentId,studentName,matricule:'',className,reason,nature,personnelId:null,thirdPartyName:'',observation:'',lines:minLine(reduction),status:'active',version:3,validUntil:'2099-06-30',createdAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-01T00:00:00Z',currency:'CDF',...extra};d.history=[{id:'ev-'+id,action:'create',at:'2026-10-01T00:00:00Z',actorName:'Admin',before:null,after:{...d}}];return d;};
 window.__rows=[
  decision('d-p1','p1','MBUYI KALALA Sarah','Maternelle 2','personnel','percent',7500000,{personnelId:'t1'}),
  decision('d-p2','p2','KABONGO MUTOMBO Grâce','5ème Primaire','social','full',15000000),
  decision('d-p3','p3','NSIMBA KIALA Merveille','7ème CTEB','other','fixed',5000000,{otherReasonText:'Enfant orphelin'}),
  decision('d-p4','p4','ILUNGA TSHIBANGU Josué','2ème Humanité','scholarship','fixed',3000000,{responsibleName:'Paroisse Saint-Joseph'}),
  decision('d-p5','p5','BOSOLO NGOMA Ruth','Classe spéciale','direction','fixed',1000000),
  decision('d-p6','p6','MAKIESE LUZOLO David','3ème Primaire','personnel','fixed',2000000,{personnelId:'parti'}),
  {...decision('past','p3','NSIMBA KIALA Merveille','6ème Primaire','social','full',12000000),schoolYearId:'y0',status:'expired'},
 ];
 window.__rows.at(-1).history=[{id:'ev-past',action:'create',at:'2025-10-14T10:22:00Z',actorName:'Admin',before:null,after:{...window.__rows.at(-1),history:[]}}];
 window.__frozen=JSON.stringify(window.__rows);
 const data={students,feeTypes:fees,payments:[{id:'pay',schoolId:'s',schoolYearId:'y',studentId:'p1',feeTypeId:'min',amount:40000}]};
 const role=new URL(location.href).searchParams.get('role')||'school_admin';`;
  const result = await build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{SocialSupportDrawer}from'./src/modules/menu/SocialSupportDrawer';${fixture}
 window.__data=data;createRoot(document.getElementById('root')).render(<SocialSupportDrawer user={{id:'a',schoolId:'s',role}} school={school} years={[year,oldYear]} data={data} readOnly={role!=='school_admin'}/>);`,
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
          contents: `const people=[{id:'t1',name:'KALALA MUJINGA Thérèse',role:'teacher'},{id:'srv',name:'MBALA Jean',kind:'service',jobTitle:'Sentinelle'}];
export async function reconcileSupport(){}export async function loadSupportPersonnel(){(window.__personnelApi??=0);window.__personnelApi++;return people;}
export function subscribeSupport(id,onData){onData(window.__rows);return()=>{};}
export function subscribeSupportContext(id,onData){for(const name of ['students','payments','feeTypes'])onData({[name]:window.__data[name]});return()=>{};}
export async function saveSupport(input){(window.__requests??=[]).push(input);return {...window.__rows[1],id:'new-'+input.studentId,studentId:input.studentId,reason:input.reason,nature:input.nature,personnelId:input.personnelId||null,version:1,history:[]};}`,
          loader: "js",
        }));
        builder.onLoad({ filter: /[\\/]services[\\/]personnel\.ts$/ }, () => ({
          contents: `export const personnelRoleLabels={teacher:'Enseignant',cashier:'Caissier'};
export function subscribeToSchoolPersonnel({user,onData}){if(user.role!=='school_admin')return()=>{};onData([{id:'t1',name:'KALALA MUJINGA Thérèse',role:'teacher'}]);return()=>{};}
export function subscribeToServicePersonnel({user,onData}){if(user.role!=='school_admin')return()=>{};onData([{id:'srv',name:'MBALA Jean',kind:'service',jobTitle:'Sentinelle'}]);return()=>{};}`,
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
});

const card = (page: Page, name: string) => page.locator("article").filter({ hasText: name });
const responsibleOf = (page: Page, name: string) => card(page, name).getByTestId("support-responsible");
const unchanged = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __rows: unknown; __frozen: string; __requests?: unknown[] };
  return { same: JSON.stringify(w.__rows) === w.__frozen, requests: w.__requests?.length ?? 0 };
});

test("décisions déjà enregistrées : responsable calculé, aucun « Non renseigné », rien n'est envoyé ni modifié", async ({ page }) => {
  await page.goto(origin);
  await expect(responsibleOf(page, "MBUYI KALALA Sarah")).toHaveText("Responsable : Personnel de l’école : enfant de KALALA MUJINGA Thérèse, Enseignant");
  await expect(responsibleOf(page, "KABONGO MUTOMBO Grâce")).toHaveText("Responsable : Section primaire");
  await expect(responsibleOf(page, "NSIMBA KIALA Merveille")).toHaveText("Responsable : Section secondaire - CTEB");
  // Responsable écrit à la main avant : toujours enregistré, plus affiché.
  await expect(responsibleOf(page, "ILUNGA TSHIBANGU Josué")).toHaveText("Responsable : Section secondaire - Humanité");
  await expect(page.getByText(/Paroisse Saint-Joseph/)).toHaveCount(0);
  await expect(responsibleOf(page, "BOSOLO NGOMA Ruth")).toHaveText("Responsable : Section non déterminée");
  await expect(responsibleOf(page, "MAKIESE LUZOLO David")).toHaveText("Responsable : Personnel de l’école (membre introuvable)");
  await expect(page.getByText("Non renseigné")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Indiquer le responsable" })).toHaveCount(0);
  // Montants : ceux du calcul habituel, au centime.
  const rows = card(page, "MBUYI KALALA Sarah").getByTestId("support-fee-rows");
  expect((await rows.innerText()).replace(/\s/g, " ")).toMatch(/150 000,00 FC[\s\S]*75 000,00 FC[\s\S]*40 000,00 FC[\s\S]*35 000,00 FC/);
  expect(await unchanged(page)).toEqual({ same: true, requests: 0 });
});

test("Historique : une année passée prend la classe de cette année-là ; rien n'est écrit", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("tab", { name: "Historique", exact: true }).click();
  const past = page.locator("article").filter({ hasText: /NSIMBA KIALA Merveille — Prise en charge créée · 2025-2026/ });
  await past.getByRole("button", { name: "Voir le détail" }).click();
  await expect(page.getByText("Responsable : Section primaire", { exact: true })).toBeVisible();
  expect(await unchanged(page)).toEqual({ same: true, requests: 0 });
});

test("Caissier : nom et fonction du personnel lus par le serveur ; Coordination : rien d'inventé", async ({ page }) => {
  await page.goto(`${origin}?role=cashier`);
  await expect(responsibleOf(page, "MBUYI KALALA Sarah")).toHaveText("Responsable : Personnel de l’école : enfant de KALALA MUJINGA Thérèse, Enseignant");
  expect(await page.evaluate(() => (window as unknown as { __personnelApi?: number }).__personnelApi)).toBe(1);
  await page.goto(`${origin}?role=coordination_admin`);
  await expect(responsibleOf(page, "MBUYI KALALA Sarah")).toHaveText("Responsable : Personnel de l’école");
  await expect(responsibleOf(page, "KABONGO MUTOMBO Grâce")).toHaveText("Responsable : Section primaire");
  expect(await unchanged(page)).toEqual({ same: true, requests: 0 });
});

test("Nouveau, 2 élèves : « Le même motif » par défaut, puis un motif par élève ; aucun responsable envoyé", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("tab", { name: "Nouveau" }).click();
  await expect(page.getByLabel("Responsable (personne ou organisme qui prend l’enfant en charge) *")).toHaveCount(0);
  for (const [query, option] of [["MBUYI", /ECP-0142/], ["KABONGO", /ECP-0088/]] as const) {
    await page.getByRole("combobox", { name: "Rechercher un élève" }).fill(query);
    await page.getByRole("option", { name: option }).click();
  }
  await page.getByRole("checkbox", { name: /Frais de fonctionnement/ }).check();
  for (const name of ["MBUYI KALALA Sarah", "KABONGO MUTOMBO Grâce"]) await page.getByLabel(`${name} — Frais de fonctionnement — Montant`).fill("1000");
  const same = page.getByRole("checkbox", { name: "Le même motif pour les 2 élèves" });
  await expect(same).toBeChecked();
  const line = page.getByTestId("support-missing");
  await expect(line).toHaveText("Choisissez le motif.");
  await page.getByLabel("Motif de l’avantage *").selectOption("social");
  await expect(page.getByTestId("support-auto-responsible")).toHaveText([
    "MBUYI KALALA Sarah — Responsable : Section maternelle (automatique, selon la classe)",
    "KABONGO MUTOMBO Grâce — Responsable : Section primaire (automatique, selon la classe)",
  ]);
  await expect(line).toHaveCount(0);
  // Un motif par élève : chacun repart du motif commun.
  await same.uncheck();
  await expect(page.getByLabel("Motif de l’avantage — MBUYI KALALA Sarah")).toHaveValue("social");
  await expect(page.getByLabel("Motif de l’avantage — KABONGO MUTOMBO Grâce")).toHaveValue("social");
  await page.getByLabel("Motif de l’avantage — MBUYI KALALA Sarah").selectOption("personnel");
  await expect(line).toHaveText("Choisissez le personnel concerné (MBUYI KALALA Sarah).");
  await expect(page.getByRole("button", { name: "Confirmer la prise en charge" })).toBeDisabled();
  await expect(page.getByLabel("Personnel concerné — MBUYI KALALA Sarah").locator("option")).toHaveText(["Sélectionner un personnel", "KALALA MUJINGA Thérèse — Enseignant", "MBALA Jean — Sentinelle"]);
  await page.getByLabel("Personnel concerné — MBUYI KALALA Sarah").selectOption("t1");
  await page.getByLabel("Motif de l’avantage — KABONGO MUTOMBO Grâce").selectOption("other");
  await expect(line).toHaveText("Précisez le motif (KABONGO MUTOMBO Grâce).");
  await page.getByLabel("Précisez le motif — KABONGO MUTOMBO Grâce").fill("Enfant orphelin");
  await expect(page.getByTestId("support-pupil-motif").filter({ hasText: "MBUYI KALALA Sarah" }).getByTestId("support-auto-responsible"))
    .toHaveText("Responsable : Personnel de l’école : enfant de KALALA MUJINGA Thérèse, Enseignant");
  await expect(page.getByTestId("support-pupil-motif").filter({ hasText: "KABONGO MUTOMBO Grâce" }).getByTestId("support-auto-responsible"))
    .toHaveText("Responsable : Section primaire (automatique, selon la classe)");
  await expect(line).toHaveCount(0);
  await page.getByRole("button", { name: "Confirmer la prise en charge" }).click();
  await expect(page.getByText("2 décision(s) confirmée(s) par le serveur.")).toBeVisible();
  const sent = await page.evaluate(() => (window as unknown as { __requests: Record<string, unknown>[] }).__requests);
  expect(sent).toHaveLength(2);
  expect(sent[0]).toMatchObject({ studentId: "p1", reason: "personnel", personnelId: "t1" });
  expect(sent[1]).toMatchObject({ studentId: "p2", reason: "other", otherReasonText: "Enfant orphelin", personnelId: "" });
  for (const request of sent) expect(request).not.toHaveProperty("responsibleName");
});

for (const width of [320, 1440]) {
  test(`PDF « Liste des bénéficiaires » à ${width} px : motif, responsable, chaque montant séparé de son voisin`, async ({ page, browser }, testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      // Le vrai fichier PDF, gardé pour en faire une image (le PDF d'Acadéa est une image de la page).
      const original = URL.createObjectURL;
      URL.createObjectURL = function (blob) {
        if (blob instanceof Blob && blob.type === "application/pdf") void blob.arrayBuffer().then((buffer) => {
          let binary = "";
          for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
          (window as unknown as { __pdfBytes: string }).__pdfBytes = btoa(binary);
        });
        return original(blob);
      };
      const w = window as unknown as { __pdf: { text: string; gaps: number[]; glued: string[]; headers: string[] }[] };
      w.__pdf = [];
      new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || !node.classList.contains("acadea-pdf")) continue;
          setTimeout(() => {
            const gaps: number[] = [];
            const glued: string[] = [];
            for (const cell of node.querySelectorAll("td")) {
              const spans = [...cell.querySelectorAll(".support-amount")];
              spans.forEach((span, index) => {
                if (!/^(Officiel|Réduction|Encaissé|Solde) \S/.test(span.textContent ?? "")) glued.push(span.textContent ?? "");
                const next = spans[index + 1];
                if (!next) return;
                const a = span.getBoundingClientRect(), b = next.getBoundingClientRect();
                if (Math.abs(a.top - b.top) < 2) gaps.push(b.left - a.right);
              });
            }
            w.__pdf.push({ text: node.innerText, gaps, glued, headers: [...(node.querySelector("thead")?.querySelectorAll("th") ?? [])].map((th) => th.textContent ?? "") });
          }, 0);
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(origin);
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    await page.waitForFunction(() => (window as unknown as { __pdf: unknown[] }).__pdf.length > 0, null, { timeout: 30000 });
    const pdf = await page.evaluate(() => (window as unknown as { __pdf: { text: string; gaps: number[]; glued: string[]; headers: string[] }[] }).__pdf.at(-1)!);
    expect(pdf.headers.map((h) => h.trim())).toEqual(["Élève / classe", "Motif", "Nature de l’avantage", "Responsable", "Encaissé et soldes"]);
    const text = pdf.text.replace(/\s+/g, " ");
    // 01/12/2026 (accord de Pacifique, 1.52.2) : dans le PDF, le responsable du personnel est « NOM, Fonction ».
    for (const expected of ["KALALA MUJINGA Thérèse, Enseignant", "Section primaire", "Section secondaire - CTEB", "Section secondaire - Humanité",
      "Section non déterminée", "Personnel de l’école (membre introuvable)", "Autre motif : Enfant orphelin", "Officiel 150 000,00 FC", "Réduction 75 000,00 FC", "Encaissé 40 000,00 FC", "Solde 35 000,00 FC"]) {
      expect(text).toContain(expected.replace(/\s+/g, " "));
    }
    expect(text).not.toContain("Non renseigné");
    expect(text).not.toContain("Paroisse Saint-Joseph");
    expect(pdf.glued).toEqual([]);
    expect(pdf.gaps.length).toBeGreaterThan(0);
    expect(Math.min(...pdf.gaps)).toBeGreaterThanOrEqual(8);
    await page.waitForFunction(() => !!(window as unknown as { __pdfBytes?: string }).__pdfBytes, null, { timeout: 30000 });
    const bytes = Buffer.from(await page.evaluate(() => (window as unknown as { __pdfBytes: string }).__pdfBytes), "base64");
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(await renderPdfPages(browser, bytes, testInfo.outputPath(`liste-beneficiaires-${width}.png`))).toBeGreaterThan(0);
    expect(await unchanged(page)).toEqual({ same: true, requests: 0 });
  });
}
