import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";

// 30/11/2026 (accord de l'utilisateur) : Nouveau à plusieurs élèves, responsable, « Indiquer le responsable »
// (montants identiques au centime), Historique de toutes les années, coupure réseau, rien de coupé à 320.
let server: Server;
let origin = "";
test.beforeAll(async () => {
  test.setTimeout(120000);
  const fixture = `const year={id:'y',schoolId:'s',name:'2026-2027',status:'active',endsAt:'2099-06-30',currency:'CDF'};
 const oldYear={id:'y0',schoolId:'s',name:'2025-2026',status:'archived',endsAt:'2026-07-01',currency:'CDF'};
 const school={id:'s',name:'Complexe scolaire La Vigne',activeSchoolYearId:'y',currency:'CDF',address:'Kinshasa',phone:'',email:'',logoUrl:''};
 const lines={min:{feeName:'Minerval annuel',officialMinor:15000000,value:50,reductionMinor:7500000,commitmentMinor:0}};
 const matata={id:'p',schoolId:'s',schoolYearId:'y',nom:'MATATA',postnom:'LUMUMU',prenom:'Daddy',matricule:'ECP-0088',className:'5ème Primaire B',status:'ACTIVE',financialSupport:{legacy:{id:'legacy',schoolYearId:'y',lines}}};
 const kabongo={id:'p2',schoolId:'s',schoolYearId:'y',nom:'KABONGO',postnom:'MUTOMBO',prenom:'Grâce-Divine Merveille',matricule:'ECP-0142',className:'5ème Primaire B',status:'ACTIVE'};
 const fees=[{id:'min',schoolId:'s',schoolYearId:'y',className:'5ème Primaire B',name:'Minerval annuel',amount:150000},{id:'fon',schoolId:'s',schoolYearId:'y',className:'5ème Primaire B',name:'Frais de fonctionnement',amount:45000}];
 const legacy={id:'legacy',schoolId:'s',schoolYearId:'y',studentId:'p',studentName:'MATATA LUMUMU Daddy',matricule:'ECP-0088',className:'5ème Primaire B',reason:'social',nature:'percent',personnelId:null,thirdPartyName:'',observation:'',lines,status:'active',version:2,validUntil:'2099-06-30',createdAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-01T00:00:00Z',currency:'CDF',history:[{id:'ev-legacy',action:'create',at:'2026-10-01T00:00:00Z',actorName:'Admin',before:null,after:{}}]};
 const past={...legacy,id:'past',studentId:'old',studentName:'LUKUSA MBUYI Ruth',schoolYearId:'y0',status:'expired',version:1,history:[{id:'ev-past',action:'create',at:'2025-10-14T10:22:00Z',actorName:'Admin',before:null,after:{}}]};
 window.__rows=[legacy,past];
 const data={students:[matata,kabongo],feeTypes:fees,payments:[{id:'pay',schoolId:'s',schoolYearId:'y',studentId:'p',feeTypeId:'min',amount:40000}]};`;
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
export async function saveSupport(input){(window.__requests??=[]).push(input);
 if(new URL(location.href).searchParams.has('offline')&&!window.__cut){window.__cut=true;throw new TypeError('Failed to fetch');}
 if(input.action==='set-social-support-responsible'){const old=window.__rows.find(r=>r.id===input.decisionId);return {...old,responsibleName:input.responsibleName,version:old.version+1};}
 return {...window.__rows[0],id:'new-'+input.studentId,studentId:input.studentId,reason:input.reason,nature:input.nature,responsibleName:input.responsibleName,version:1,history:[]};}`,
          loader: "js",
        }));
        builder.onLoad({ filter: /[\\/]services[\\/]personnel\.ts$/ }, () => ({
          contents: `export const personnelRoleLabels={teacher:'Enseignant'};export function subscribeToSchoolPersonnel({onData}){onData([]);return()=>{};}export function subscribeToServicePersonnel({onData}){onData([]);return()=>{};}`,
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
});

async function noOverflow(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const cut = await page.evaluate(() => [...document.querySelectorAll("#root *")].filter((element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && (box.right > document.documentElement.clientWidth + 0.5 || box.left < -0.5);
  }).length);
  expect(cut).toBe(0);
}
const legacyCard = (page: Page) => page.locator("article").filter({ hasText: "MATATA LUMUMU Daddy" });

test("Bénéficiaires : année active seulement, ancienne décision « Non renseigné », chiffres écrits une fois", async ({ page }) => {
  await page.goto(origin);
  await expect(page.getByTestId("support-active-year")).toContainText("2026-2027");
  await expect(page.getByText("LUKUSA MBUYI Ruth")).toHaveCount(0);
  await expect(page.getByLabel("Filtres", { exact: true }).locator('option[value="year"]')).toHaveCount(0);
  await expect(page.getByLabel("Année scolaire", { exact: true })).toHaveCount(0);
  const card = legacyCard(page);
  await expect(card.getByTestId("support-responsible")).toHaveText("Responsable : Non renseigné");
  await expect(card).toContainText("Exonération partielle (50 %)");
  const rows = card.getByTestId("support-fee-rows");
  for (const amount of ["150 000,00 FC", "75 000,00 FC", "40 000,00 FC", "35 000,00 FC"]) {
    expect((await rows.innerText()).replace(/\s/g, " ").split(amount.replace(/\s/g, " ")).length - 1).toBeLessThanOrEqual(1);
  }
  expect((await card.innerText()).replace(/\s/g, " ")).toMatch(/150 000,00 FC[\s\S]*75 000,00 FC[\s\S]*40 000,00 FC[\s\S]*35 000,00 FC/);
});

test("« Indiquer le responsable » n'envoie que le nom ; les montants affichés restent identiques", async ({ page }) => {
  await page.goto(origin);
  const card = legacyCard(page);
  const before = await card.getByTestId("support-fee-rows").innerText();
  await card.getByRole("button", { name: "Indiquer le responsable" }).click();
  await card.getByLabel("Responsable (personne ou organisme qui prend l’enfant en charge) *").fill("Paroisse Saint-Joseph");
  await card.getByRole("button", { name: "Enregistrer" }).click();
  await expect(card.getByTestId("support-responsible")).toHaveText("Responsable : Paroisse Saint-Joseph");
  await expect(page.getByRole("status")).toHaveText("Responsable enregistré. Les montants n'ont pas changé.");
  expect(await card.getByTestId("support-fee-rows").innerText()).toBe(before);
  const sent = await page.evaluate(() => (window as unknown as { __requests: Record<string, unknown>[] }).__requests);
  expect(sent).toHaveLength(1);
  expect(Object.keys(sent[0]).sort()).toEqual(["action", "clientRequestId", "decisionId", "expectedVersion", "responsibleName"]);
  expect(sent[0]).toMatchObject({ action: "set-social-support-responsible", decisionId: "legacy", expectedVersion: 2 });
  await expect(card.getByRole("button", { name: "Indiquer le responsable" })).toHaveCount(0);
});

test("Historique : toutes les années, filtre « Année scolaire » à cet endroit seulement", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("tab", { name: "Historique", exact: true }).click();
  await expect(page.getByText(/LUKUSA MBUYI Ruth — create · 2025-2026/)).toBeVisible();
  await expect(page.getByText(/MATATA LUMUMU Daddy — create · 2026-2027/)).toBeVisible();
  await page.getByLabel("Filtres", { exact: true }).selectOption("year");
  await page.getByLabel("Année scolaire", { exact: true }).selectOption("y0");
  await expect(page.getByText(/MATATA LUMUMU Daddy — create/)).toHaveCount(0);
  await page.getByRole("tab", { name: "Bénéficiaires", exact: true }).click();
  await expect(page.getByText("LUKUSA MBUYI Ruth")).toHaveCount(0);
  await expect(legacyCard(page)).toBeVisible();
});

test("coupure réseau : rien n'est confirmé, le nouvel essai garde la même clé", async ({ page }) => {
  await page.goto(`${origin}?offline=1`);
  await page.getByRole("tab", { name: "Nouveau" }).click();
  await page.getByRole("combobox", { name: "Rechercher un élève" }).fill("KABONGO");
  await page.getByRole("option", { name: /ECP-0142/ }).click();
  await page.getByRole("checkbox", { name: /Frais de fonctionnement/ }).check();
  await page.getByRole("radio", { name: "Exonération totale" }).click();
  await page.getByLabel("Motif de l’avantage *").selectOption("scholarship");
  await page.getByLabel("Responsable (personne ou organisme qui prend l’enfant en charge) *").fill("ONG Espoir");
  await page.getByRole("button", { name: "Confirmer la prise en charge" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByText("0 décision(s) confirmée(s) par le serveur.")).toBeVisible();
  await page.getByRole("button", { name: "Confirmer la prise en charge" }).click();
  await expect(page.getByText("Prise en charge confirmée par le serveur.")).toBeVisible();
  const sent = await page.evaluate(() => (window as unknown as { __requests: { clientRequestId: string; responsibleName: string; nature: string }[] }).__requests);
  expect(sent).toHaveLength(2);
  expect(sent[0].clientRequestId).toBe(sent[1].clientRequestId);
  expect(sent[1]).toMatchObject({ responsibleName: "ONG Espoir", nature: "full" });
});

for (const width of [320, 1440]) {
  test(`rien de coupé ni de débordement à ${width}px (Nouveau, Bénéficiaires, Historique)`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin);
    await noOverflow(page, width);
    await page.screenshot({ path: testInfo.outputPath(`beneficiaires-${width}.png`), fullPage: true });
    await page.getByRole("tab", { name: "Nouveau" }).click();
    for (const [query, option] of [["MATATA", /ECP-0088/], ["KABONGO", /ECP-0142/]] as const) {
      await page.getByRole("combobox", { name: "Rechercher un élève" }).fill(query);
      await page.getByRole("option", { name: option }).click();
    }
    await page.getByRole("checkbox", { name: /Minerval annuel/ }).check();
    await page.getByRole("checkbox", { name: /Frais de fonctionnement/ }).check();
    await page.getByRole("radiogroup", { name: "Nature de l’avantage — MATATA LUMUMU Daddy" }).getByRole("radio", { name: "Montant unique" }).click();
    await page.getByRole("radiogroup", { name: "Nature de l’avantage — KABONGO MUTOMBO Grâce-Divine Merveille" }).getByRole("radio", { name: "Exonération partielle" }).click();
    await page.getByLabel("Motif de l’avantage *").selectOption("other");
    await page.getByRole("checkbox", { name: /Le même responsable/ }).uncheck();
    await page.getByRole("button", { name: "Confirmer la prise en charge" }).click();
    await expect(page.getByTestId("support-missing")).toBeVisible();
    await noOverflow(page, width);
    await page.screenshot({ path: testInfo.outputPath(`nouveau-${width}.png`), fullPage: true });
    await page.getByRole("tab", { name: "Historique", exact: true }).click();
    await noOverflow(page, width);
    await page.screenshot({ path: testInfo.outputPath(`historique-${width}.png`), fullPage: true });
  });
}
