// Alertes des présences sur le téléphone (26/12/2026) : affichées une fois, elles ouvrent l'Accueil.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

function serviceWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn(async () => undefined), openWindow = vi.fn(async () => undefined);
  const self = { addEventListener: (name: string, run: (event: unknown) => void) => { listeners[name] = run; }, registration: { showNotification }, navigator: {}, location: new URL("https://ecole.test/sw.js"), clients: { matchAll: async () => [], openWindow } };
  runInNewContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), { self, URL, clients: self.clients, caches: {}, fetch: vi.fn(), console });
  const fire = async (name: string, event: Record<string, unknown>) => { const waits: unknown[] = []; listeners[name]!({ ...event, waitUntil: (wait: unknown) => waits.push(wait) }); await Promise.all(waits); };
  return { fire, showNotification, openWindow };
}
const data = { module: "personal", event: "presence", destination: "/dashboard", notificationId: "n1" };

describe("alerte des présences", () => {
  it("montre le texte reçu, sous une seule étiquette par message", async () => {
    const worker = serviceWorker(), body = "Mireille : présente · Jonathan : absent";
    await worker.fire("push", { data: { json: () => ({ data, notification: { title: "C.S Fictif — Présence", body } }) } });
    expect(worker.showNotification).toHaveBeenCalledTimes(1);
    expect(worker.showNotification).toHaveBeenCalledWith("C.S Fictif — Présence", expect.objectContaining({ body, tag: "personal-n1" }));
  });
  it("ouvre l'Accueil, jamais un paiement", async () => {
    const worker = serviceWorker();
    await worker.fire("notificationclick", { notification: { data, close: vi.fn() } });
    expect(worker.openWindow).toHaveBeenCalledWith("https://ecole.test/dashboard");
  });
});
