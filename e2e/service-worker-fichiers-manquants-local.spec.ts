import { test, expect, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Gain 1 (22/12/2026, demande de Pacifique) : vrai service worker dans Chromium. À l'ouverture, seuls les fichiers
// manquants sont téléchargés ; une nouvelle version remplace bien l'ancienne (mise à jour forcée comprise) ;
// l'ouverture sans réseau marche toujours.
let server: Server;
let origin: string;
let swVersion = "a";
const worker = readFileSync(fileURLToPath(new URL("../public/sw.js", import.meta.url)), "utf8");
const releases: Record<string, Record<string, string>> = {
  v1: { "/assets/index-Aa11Bb22.js": "document.body.dataset.version = 'v1';", "/assets/index-Ee55Ff66.css": "main { color: navy; }" },
  // La v2 change le code ; la feuille de style est la même (même nom, même empreinte).
  v2: { "/assets/index-Gg77Hh88.js": "document.body.dataset.version = 'v2';", "/assets/index-Ee55Ff66.css": "main { color: navy; }" },
};
let current = "v1";
let assetRequests: string[] = [];

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const files = releases[current];
    const [script] = Object.keys(files).filter((file) => file.endsWith(".js"));
    const routes: Record<string, { type: string; body: string }> = {
      "/": { type: "text/html", body: `<!doctype html><title>Acadéa test</title><link rel='stylesheet' href='/assets/index-Ee55Ff66.css'><main>Acadéa ${current}</main><script src='${script}'></script>` },
      "/sw.js": { type: "text/javascript", body: `${worker}\n// essai ${swVersion}\n` },
      "/version.json": { type: "application/json", body: JSON.stringify({ version: current }) },
      "/offline-assets.json": { type: "application/json", body: JSON.stringify({ version: current, assets: Object.keys(files) }) },
      ...Object.fromEntries(Object.entries(files).map(([file, body]) => [file, { type: file.endsWith(".css") ? "text/css" : "text/javascript", body }])),
    };
    const item = routes[path];
    if (path.startsWith("/assets/")) assetRequests.push(path);
    if (!item) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { "Content-Type": `${item.type}; charset=utf-8`, "Cache-Control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-store" });
    response.end(item.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Serveur local indisponible.");
  origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(() => { current = "v1"; swVersion = "a"; assetRequests = []; });

/** Même message que l'application (src/services/offlineShell.ts et src/pwa.ts). */
async function prepare(page: Page, target: "active" | "waiting" = "active") {
  await page.evaluate(async (which) => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const sw = which === "waiting" ? registration?.waiting : (await navigator.serviceWorker.ready).active;
    if (!sw) throw new Error("Service worker absent.");
    const version = (await (await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" })).json()).version;
    await new Promise<void>((resolve, reject) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = (event) => { if (event.data?.ok && event.data.version === version) resolve(); else reject(new Error(event.data?.error || "Préparation refusée.")); };
      sw.postMessage({ type: "PREPARE_OFFLINE_SHELL", version }, [channel.port2]);
    });
  }, target);
}

async function firstVisit(page: Page) {
  await page.goto(origin);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
  });
  await prepare(page);
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-version", "v1");
}

async function keptFiles(page: Page) {
  return page.evaluate(async () => (await (await caches.open("acadea-pwa-v6-assets")).keys()).map((request) => new URL(request.url).pathname).sort());
}

test("cache plein : une nouvelle ouverture ne retélécharge aucun fichier, et s'ouvre sans réseau", async ({ page, context }) => {
  await firstVisit(page);
  assetRequests = [];
  await page.reload();
  await prepare(page);
  expect(assetRequests).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("main")).toHaveText("Acadéa v1");
  await expect(page.locator("body")).toHaveAttribute("data-version", "v1");
});

test("nouvelle version (mise à jour forcée) : seul le fichier changé est reçu, puis la v2 s'ouvre, même sans réseau", async ({ page, context }) => {
  await firstVisit(page);
  current = "v2";
  assetRequests = [];
  // Même ordre que preparePwaUpdate (src/pwa.ts) : tout recevoir, puis effacer l'ancien, puis recharger.
  await prepare(page);
  expect(assetRequests).toEqual(["/assets/index-Gg77Hh88.js"]);
  await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.postMessage({ type: "DROP_OLD_ASSETS" }));
  await expect.poll(() => keptFiles(page)).toEqual(["/assets/index-Ee55Ff66.css", "/assets/index-Gg77Hh88.js"]);
  await page.reload();
  await expect(page.locator("main")).toHaveText("Acadéa v2");
  await expect(page.locator("body")).toHaveAttribute("data-version", "v2");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-version", "v2");
});

test("nouveau service worker en attente : il reçoit la version, prend la main, et la v2 s'ouvre sans écran blanc", async ({ page, context }) => {
  await firstVisit(page);
  current = "v2";
  swVersion = "b";
  assetRequests = [];
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    await registration?.update();
    for (let i = 0; i < 100 && !registration?.waiting; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    if (!registration?.waiting) throw new Error("Pas de nouveau service worker en attente.");
  });
  await prepare(page, "waiting");
  expect(assetRequests).toEqual(["/assets/index-Gg77Hh88.js"]);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const waiting = registration?.waiting;
    waiting?.postMessage({ type: "DROP_OLD_ASSETS" });
    await new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
      waiting?.postMessage({ type: "SKIP_WAITING" });
    });
  });
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-version", "v2");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("main")).toHaveText("Acadéa v2");
  await expect(page.locator("body")).toHaveAttribute("data-version", "v2");
});
