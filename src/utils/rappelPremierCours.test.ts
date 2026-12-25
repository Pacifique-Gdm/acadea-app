// Rappel du premier cours sur le téléphone : affiché une fois, il ouvre l'Accueil.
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
const data = { module: "personal", event: "first_course", destination: "/dashboard", notificationId: "n1" };

describe("rappel du premier cours", () => {
  it("montre le texte reçu, sous une seule étiquette par rappel", async () => {
    const worker = serviceWorker(), body = "Votre premier cours commence à 07:30 : 6e A, Mathématiques.";
    await worker.fire("push", { data: { json: () => ({ data, notification: { title: "Votre premier cours", body } }) } });
    expect(worker.showNotification).toHaveBeenCalledTimes(1);
    expect(worker.showNotification).toHaveBeenCalledWith("Votre premier cours", expect.objectContaining({ body, tag: "personal-n1" }));
  });
  it("ouvre l'Accueil, jamais un paiement", async () => {
    const worker = serviceWorker();
    await worker.fire("notificationclick", { notification: { data, close: vi.fn() } });
    expect(worker.openWindow).toHaveBeenCalledWith("https://ecole.test/dashboard");
  });
});
