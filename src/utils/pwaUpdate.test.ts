import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La mise à jour : télécharger d'abord, recharger ensuite, ne jamais vider la copie gardée d'avance.
type Reply = { ok: boolean; version?: string; error?: string };
let steps: string[];
let reply: (version: string) => Reply;
let siteVersion: string | null;
let waiting: boolean;

function worker(name: string) {
  return { postMessage: (message: { type: string; version?: string }, ports?: MessagePort[]) => {
    steps.push(`${name}:${message.type}`);
    if (message.type === "PREPARE_OFFLINE_SHELL") ports![0].postMessage(reply(message.version!));
  } };
}

beforeEach(() => {
  vi.resetModules();
  steps = []; siteVersion = "v2"; waiting = false;
  reply = (version) => ({ ok: true, version });
  vi.stubGlobal("__ACADEA_BUILD_ID__", "v1");
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("location", { reload: () => steps.push("reload") });
  vi.stubGlobal("caches", { keys: async () => ["acadea-pwa-v6-shell"], delete: async () => { steps.push("caches.delete"); return true; } });
  vi.stubGlobal("fetch", async () => {
    if (siteVersion === null) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ version: siteVersion }));
  });
  vi.stubEnv("DEV", false);
  const registration = () => ({ active: worker("active"), waiting: waiting ? worker("waiting") : null });
  vi.stubGlobal("navigator", { onLine: true, serviceWorker: {
    getRegistration: async () => registration(),
    addEventListener: (_name: string, listener: () => void) => { steps.push("écoute"); queueMicrotask(listener); },
  } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("passage à la nouvelle version", () => {
  it("télécharge, puis attend l'ordre de recharger", async () => {
    const { preparePwaUpdate } = await import("../pwa");
    const reload = await preparePwaUpdate();
    expect(steps).toEqual(["active:PREPARE_OFFLINE_SHELL"]);
    reload();
    expect(steps).toEqual(["active:PREPARE_OFFLINE_SHELL", "active:DROP_OLD_ASSETS", "reload"]);
  });

  it("site injoignable : ni rechargement, ni effacement", async () => {
    siteVersion = null;
    const { preparePwaUpdate } = await import("../pwa");
    await expect(preparePwaUpdate()).rejects.toThrow();
    expect(steps).toEqual([]);
  });

  it("téléchargement incomplet : ni rechargement, ni effacement", async () => {
    reply = () => ({ ok: false, error: "Fichier indisponible" });
    const { preparePwaUpdate } = await import("../pwa");
    await expect(preparePwaUpdate()).rejects.toThrow("Fichier indisponible");
    expect(steps).toEqual(["active:PREPARE_OFFLINE_SHELL"]);
  });

  it("nouveau service worker en attente : il reçoit la version avant de prendre la main", async () => {
    waiting = true;
    const { preparePwaUpdate } = await import("../pwa");
    (await preparePwaUpdate())();
    await Promise.resolve();
    expect(steps).toEqual(["waiting:PREPARE_OFFLINE_SHELL", "waiting:DROP_OLD_ASSETS", "écoute", "waiting:SKIP_WAITING", "reload"]);
  });
});
