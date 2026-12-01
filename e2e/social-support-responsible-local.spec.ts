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
 // 01/12 : identifiants réels du site d'essai (« support_ » + 32 caractères sans espace).
 if(new URL(location.href).searchParams.has('longid'))window.__rows=window.__rows.map(r=>({...r,id:'support_5b8c9c1a8b866eb50ac48a9a'+r.id}));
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

// 01/12/2026 (accord de Pacifique, avant le changement) : case Responsable, « Indiquer le responsable » et motif unique retirés.
test("Bénéficiaires : année active seulement, ancienne décision avec la section comme responsable, chiffres écrits une fois", async ({ page }) => {
  await page.goto(origin);
  await expect(page.getByTestId("support-active-year")).toContainText("2026-2027");
  await expect(page.getByText("LUKUSA MBUYI Ruth")).toHaveCount(0);
  await expect(page.getByLabel("Filtres", { exact: true }).locator('option[value="year"]')).toHaveCount(0);
  await expect(page.getByLabel("Année scolaire", { exact: true })).toHaveCount(0);
  const card = legacyCard(page);
  await expect(card.getByTestId("support-responsible")).toHaveText("Responsable : Section primaire");
  await expect(card).toContainText("Exonération partielle (50 %)");
  const rows = card.getByTestId("support-fee-rows");
  for (const amount of ["150 000,00 FC", "75 000,00 FC", "40 000,00 FC", "35 000,00 FC"]) {
    expect((await rows.innerText()).replace(/\s/g, " ").split(amount.replace(/\s/g, " ")).length - 1).toBeLessThanOrEqual(1);
  }
  expect((await card.innerText()).replace(/\s/g, " ")).toMatch(/150 000,00 FC[\s\S]*75 000,00 FC[\s\S]*40 000,00 FC[\s\S]*35 000,00 FC/);
});

// 01/12/2026 (accord de Pacifique, avant le changement) : case Responsable, « Indiquer le responsable » et motif unique retirés.
test("plus de bouton « Indiquer le responsable » ; rien n'est envoyé et les montants affichés restent identiques", async ({ page }) => {
  await page.goto(origin);
  const card = legacyCard(page);
  await expect(card.getByTestId("support-fee-rows")).toBeVisible();
  const before = await card.getByTestId("support-fee-rows").innerText();
  await expect(card.getByRole("button", { name: "Indiquer le responsable" })).toHaveCount(0);
  await expect(card.getByTestId("support-responsible")).toHaveText("Responsable : Section primaire");
  expect(await card.getByTestId("support-fee-rows").innerText()).toBe(before);
  expect(await page.evaluate(() => (window as unknown as { __requests?: unknown[] }).__requests)).toBeUndefined();
});

test("Historique : toutes les années, filtre « Année scolaire » à cet endroit seulement", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("tab", { name: "Historique", exact: true }).click();
  await expect(page.getByText(/LUKUSA MBUYI Ruth — Prise en charge créée · 2025-2026/)).toBeVisible();
  await expect(page.getByText(/MATATA LUMUMU Daddy — Prise en charge créée · 2026-2027/)).toBeVisible();
  await page.getByLabel("Filtres", { exact: true }).selectOption("year");
  await page.getByLabel("Année scolaire", { exact: true }).selectOption("y0");
  await expect(page.getByText(/MATATA LUMUMU Daddy — Prise en charge créée/)).toHaveCount(0);
  await page.getByRole("tab", { name: "Bénéficiaires", exact: true }).click();
  await expect(page.getByText("LUKUSA MBUYI Ruth")).toHaveCount(0);
  await expect(legacyCard(page)).toBeVisible();
});

// 01/12/2026 (accord de Pacifique, avant le changement) : case Responsable, « Indiquer le responsable » et motif unique retirés.
test("coupure réseau : rien n'est confirmé, le nouvel essai garde la même clé", async ({ page }) => {
  await page.goto(`${origin}?offline=1`);
  await page.getByRole("tab", { name: "Nouveau" }).click();
  await page.getByRole("combobox", { name: "Rechercher un élève" }).fill("KABONGO");
  await page.getByRole("option", { name: /ECP-0142/ }).click();
  await page.getByRole("checkbox", { name: /Frais de fonctionnement/ }).check();
  await page.getByLabel("Nature de l’avantage — KABONGO MUTOMBO Grâce-Divine Merveille").selectOption({ label: "Exonération totale" });
  await page.getByLabel("Motif de l’avantage *").selectOption("scholarship");
  await page.getByRole("button", { name: "Confirmer la prise en charge" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByText("0 décision(s) confirmée(s) par le serveur.")).toBeVisible();
  await page.getByRole("button", { name: "Confirmer la prise en charge" }).click();
  await expect(page.getByText("Prise en charge confirmée par le serveur.")).toBeVisible();
  const sent = await page.evaluate(() => (window as unknown as { __requests: { clientRequestId: string; nature: string; reason: string }[] }).__requests);
  expect(sent).toHaveLength(2);
  expect(sent[0].clientRequestId).toBe(sent[1].clientRequestId);
  expect(sent[1]).toMatchObject({ reason: "scholarship", nature: "full" });
  expect(sent[1]).not.toHaveProperty("responsibleName");
});

// 01/12/2026 (accord de Pacifique, avant le changement) : case Responsable, « Indiquer le responsable » et motif unique retirés.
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
    // 30/11 : nature dans la liste déroulante de la 1.46.4 (« Réduction en montant fixe » par défaut).
    await expect(page.getByLabel("Nature de l’avantage — MATATA LUMUMU Daddy")).toHaveValue("fixed");
    await page.getByLabel("Nature de l’avantage — KABONGO MUTOMBO Grâce-Divine Merveille").selectOption({ label: "Réduction en pourcentage" });
    await page.getByLabel("Motif de l’avantage *").selectOption("other");
    await page.getByRole("checkbox", { name: /Le même motif pour les 2 élèves/ }).uncheck();
    await expect(page.getByLabel("Motif de l’avantage — MATATA LUMUMU Daddy")).toHaveValue("other");
    // 30/11 : bouton grisé tant qu'il manque quelque chose, ligne « quoi compléter » visible sans cliquer.
    await expect(page.getByRole("button", { name: "Confirmer la prise en charge" })).toBeDisabled();
    await expect(page.getByTestId("support-missing")).toBeVisible();
    await noOverflow(page, width);
    await page.screenshot({ path: testInfo.outputPath(`nouveau-${width}.png`), fullPage: true });
    await page.getByRole("tab", { name: "Historique", exact: true }).click();
    await noOverflow(page, width);
    await page.screenshot({ path: testInfo.outputPath(`historique-${width}.png`), fullPage: true });
  });
}

// 30/11/2026 (maquette validée par Pacifique) : nature au format 1.46.4, bouton grisé + ligne « quoi compléter »,
// actif tout seul dès que tout est rempli ; le texte du motif et du responsable passe à la ligne.
// 01/12/2026 (accord de Pacifique, avant le changement) : case Responsable, « Indiquer le responsable » et motif unique retirés.
test("bouton « Confirmer » grisé tant qu'il manque quelque chose, ligne qui dit quoi compléter, actif tout seul à la fin", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("tab", { name: "Nouveau" }).click();
  const confirm = page.getByRole("button", { name: "Confirmer la prise en charge" });
  const line = page.getByTestId("support-missing");
  await expect(confirm).toBeDisabled();
  await expect(line).toHaveText("Choisissez au moins un élève.");
  await page.getByRole("combobox", { name: "Rechercher un élève" }).fill("KABONGO");
  await page.getByRole("option", { name: /ECP-0142/ }).click();
  await expect(line).toHaveText("Cochez au moins un frais.");
  await page.getByRole("checkbox", { name: /Minerval annuel/ }).check();
  const nature = page.getByLabel("Nature de l’avantage — KABONGO MUTOMBO Grâce-Divine Merveille");
  await expect(nature.locator("option")).toHaveText(["Réduction en montant fixe", "Réduction en pourcentage", "Exonération totale"]);
  await expect(nature).toHaveValue("fixed");
  await expect(line).toHaveText("Saisissez le montant (1 élève).");
  await expect(confirm).toBeDisabled();
  await page.getByLabel("KABONGO MUTOMBO Grâce-Divine Merveille — Minerval annuel — Montant").fill("60000");
  await expect(line).toHaveText("Choisissez le motif.");
  await page.getByLabel("Motif de l’avantage *").selectOption("other");
  await expect(line).toHaveText("Précisez le motif.");
  await page.getByLabel("Précisez le motif *").fill("Enfant orphelin pris en charge par la paroisse");
  await expect(page.getByTestId("support-auto-responsible")).toHaveText("Responsable : Section primaire (automatique, selon la classe)");
  await expect(line).toHaveCount(0);
  await expect(confirm).toBeEnabled();
  // Un changement qui rend le formulaire incomplet regrise le bouton tout seul.
  await nature.selectOption({ label: "Réduction en pourcentage" });
  await expect(line).toHaveText("Saisissez le pourcentage (1 élève).");
  await expect(confirm).toBeDisabled();
  await nature.selectOption({ label: "Exonération totale" });
  await expect(line).toHaveCount(0);
  await confirm.click();
  const sent = await page.evaluate(() => (window as unknown as { __requests: { nature: string; reason: string; otherReasonText: string }[] }).__requests);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ nature: "full", reason: "other", otherReasonText: "Enfant orphelin pris en charge par la paroisse" });
  expect(sent[0]).not.toHaveProperty("responsibleName");
});

// 01/12/2026 (accord de Pacifique, 1.52.2) : mots affichés « Exonération partielle (x %) », « Montant unique » ; la liste déroulante garde les siens.
test("Bénéficiaires : mots de nature affichés décidés le 01/12", async ({ page }) => {
  await page.goto(origin);
  await expect(legacyCard(page)).toContainText("Exonération partielle (50 %)");
  await expect(page.locator("article").getByText(/Réduction en pourcentage/)).toHaveCount(0);
});

// 01/12/2026 (accord de Pacifique, avant le changement) : case Responsable, « Indiquer le responsable » et motif unique retirés.
test("à 320 px, un long motif passe à la ligne : rien de caché, rien qui déborde", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(origin);
  await page.getByRole("tab", { name: "Nouveau" }).click();
  await page.getByRole("combobox", { name: "Rechercher un élève" }).fill("KABONGO");
  await page.getByRole("option", { name: /ECP-0142/ }).click();
  await page.getByLabel("Motif de l’avantage *").selectOption("other");
  const long = "Enfant orphelin pris en charge par la paroisse Saint-Joseph de Limete et par une organisation d'entraide";
  for (const label of ["Précisez le motif *"]) {
    const field = page.getByLabel(label);
    await field.fill(long + "\nsuite");
    await expect(field).toHaveValue(long + " suite");
    const hidden = await field.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(hidden).toBeLessThanOrEqual(2);
    expect(await field.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  }
  await noOverflow(page, 320);
});

// 01/12/2026 (essai sur le site d'essai) : l'onglet « Nouveau » est construit caché ; la case « Responsable »
// était écrasée (8 px) en arrivant sur l'onglet. Elle doit avoir au moins la hauteur de la liste « Motif ».
// 01/12/2026 (accord de Pacifique, avant le changement) : case Responsable, « Indiquer le responsable » et motif unique retirés.
// La case « Responsable » n'existe plus : le même contrôle porte sur la case « Précisez le motif ».
for (const width of [320, 1440]) {
  test(`à ${width} px, la case « Précisez le motif » n'est pas écrasée dans l'onglet Nouveau`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin);
    await page.getByRole("tab", { name: "Nouveau" }).click();
    await page.getByRole("combobox", { name: "Rechercher un élève" }).fill("KABONGO");
    await page.getByRole("option", { name: /ECP-0142/ }).click();
    await page.getByLabel("Motif de l’avantage *").selectOption("other");
    const field = page.getByLabel("Précisez le motif *");
    await expect(field).toBeVisible();
    const fieldHeight = await field.evaluate((el) => el.getBoundingClientRect().height);
    const selectHeight = await page.getByLabel("Motif de l’avantage *").evaluate((el) => el.getBoundingClientRect().height);
    expect(fieldHeight).toBeGreaterThanOrEqual(selectHeight - 2);
  });
}

// 01/12/2026 (essai sur le site d'essai) : à 320, un identifiant réel (long mot sans espace) élargissait
// l'Historique : onglet « Historique », titres et filtres coupés à droite.
test("à 320 px, l'Historique avec de vrais identifiants longs ne coupe rien", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(`${origin}?longid`);
  await page.getByRole("tab", { name: "Historique", exact: true }).click();
  // 01/12/2026 (accord de Pacifique, avant le changement) : le numéro technique support_… n'est plus affiché.
  await expect(page.getByTestId("support-history-event").first()).toBeVisible();
  await expect(page.getByText("support_5b8c9c1a8b866eb50ac48a9a")).toHaveCount(0);
  await noOverflow(page, 320);
});
