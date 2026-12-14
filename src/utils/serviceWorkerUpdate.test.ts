import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

// Exécute le vrai public/sw.js avec une fausse mémoire de navigateur et un faux site.
const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://acadea.test";
type Site = Record<string, { type: string; body: string }> | null;
const release = (version: string): Site => ({
  "/": { type: "text/html", body: `page ${version}` },
  "/offline-assets.json": { type: "application/json", body: JSON.stringify({ version, assets: [`/assets/${version}.js`, `/assets/${version}.css`] }) },
  [`/assets/${version}.js`]: { type: "text/javascript", body: version },
  [`/assets/${version}.css`]: { type: "text/css", body: version },
  ...Object.fromEntries(["/manifest.webmanifest", "/favicon.png", "/acadea-icon.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"]
    .map((path) => [path, { type: "image/png", body: "x" }])),
});

function startWorker() {
  const state = { site: release("v1") as Site };
  const pathOf = (target: string | { url: string }) => new URL(typeof target === "string" ? target : target.url, ORIGIN).pathname;
  const load = async (target: string | { url: string }) => {
    // Comme sur le vrai site, toute adresse d'écran (« /dashboard ») rend la page d'accueil.
    const path = pathOf(target) === "/dashboard" ? "/" : pathOf(target);
    const file = state.site?.[path];
    if (!state.site) throw new TypeError("Failed to fetch");
    return file ? new Response(file.body, { headers: { "content-type": file.type } }) : new Response("", { status: 404 });
  };
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    const cache = {
      match: async (key: string | { url: string }) => store.get(pathOf(key))?.clone(),
      put: async (key: string | { url: string }, value: Response) => { store.set(pathOf(key), value); },
      add: async (key: string) => { const value = await load(key); if (!value.ok) throw new TypeError("Bad response"); store.set(key, value); },
      addAll: async (keys: string[]) => { await Promise.all(keys.map((key) => cache.add(key))); },
      keys: async () => [...store.keys()].map((path) => ({ url: ORIGIN + path })),
      delete: async (key: { url: string }) => store.delete(pathOf(key)),
    };
    return cache;
  };
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (key: string | { url: string }) => {
      for (const store of stores.values()) { const found = store.get(pathOf(key)); if (found) return found.clone(); }
      return undefined;
    },
  };
  const handlers: Record<string, (event: unknown) => void> = {};
  const self = { location: { origin: ORIGIN }, navigator: {}, skipWaiting: vi.fn(), clients: { claim: vi.fn() },
    addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler; } };
  runInNewContext(source, { self, caches, fetch: load, Response, URL, Promise, Set });
  async function fire(name: string, event: Record<string, unknown> = {}) {
    const work: Promise<unknown>[] = [];
    handlers[name]({ ...event, waitUntil: (job: Promise<unknown>) => work.push(job), respondWith: (job: Promise<unknown>) => work.push(job) });
    return (await Promise.all(work))[0];
  }
  return {
    state, stores,
    install: () => fire("install"),
    async prepare(version: string) {
      const replies: { ok: boolean }[] = [];
      await fire("message", { data: { type: "PREPARE_OFFLINE_SHELL", version }, ports: [{ postMessage: (value: { ok: boolean }) => replies.push(value) }] });
      return replies[0].ok;
    },
    dropOld: () => fire("message", { data: { type: "DROP_OLD_ASSETS" } }),
    openPage: async () => (await fire("fetch", { request: { method: "GET", mode: "navigate", url: `${ORIGIN}/dashboard` } }) as Response).text(),
    files: () => [...stores.get("acadea-pwa-v6-assets")?.keys() ?? []].sort(),
  };
}

describe("copie gardée sur l'appareil pendant une mise à jour", () => {
  it("site injoignable pendant la mise à jour : l'ancienne copie reste entière et s'ouvre encore", async () => {
    const worker = startWorker();
    expect(await worker.prepare("v1")).toBe(true);
    worker.state.site = null;
    expect(await worker.prepare("v2")).toBe(false);
    expect(worker.files()).toEqual(["/assets/v1.css", "/assets/v1.js"]);
    expect(await worker.openPage()).toBe("page v1");
  });

  it("un seul fichier manquant : rien n'est remplacé", async () => {
    const worker = startWorker();
    await worker.prepare("v1");
    const broken = release("v2")!;
    delete broken["/assets/v2.css"];
    worker.state.site = broken;
    expect(await worker.prepare("v2")).toBe(false);
    worker.state.site = null;
    expect(worker.files()).toEqual(["/assets/v1.css", "/assets/v1.js"]);
    expect(await worker.openPage()).toBe("page v1");
  });

  it("nouvelle version reçue : les anciens fichiers restent jusqu'au rechargement, puis partent", async () => {
    const worker = startWorker();
    await worker.prepare("v1");
    worker.state.site = release("v2");
    expect(await worker.prepare("v2")).toBe(true);
    expect(worker.files()).toHaveLength(4);
    await worker.dropOld();
    expect(worker.files()).toEqual(["/assets/v2.css", "/assets/v2.js"]);
    worker.state.site = null;
    expect(await worker.openPage()).toBe("page v2");
  });

  it("page neuve reçue sans ses fichiers, puis site injoignable : la dernière copie complète s'ouvre", async () => {
    const worker = startWorker();
    await worker.prepare("v1");
    worker.state.site = release("v2");
    expect(await worker.openPage()).toBe("page v2");
    worker.state.site = null;
    expect(await worker.openPage()).toBe("page v1");
  });

  it("installation sans page d'accueil reçue : refusée, l'ancien service worker reste", async () => {
    const worker = startWorker();
    worker.state.site = null;
    await expect(worker.install()).rejects.toThrow();
    worker.state.site = release("v1");
    await worker.install();
    worker.state.site = release("v2");
    await worker.install();
    worker.state.site = null;
    expect(await worker.openPage()).toBe("page v1");
  });
});
