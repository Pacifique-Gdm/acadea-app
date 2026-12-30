// F2 : alerte d'une réunion sur le téléphone : affichée une fois, elle ouvre l'Accueil, jamais un paiement.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

function serviceWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn(async () => undefined), openWindow = vi.fn(async () => undefined);
  const self = { addEventListener: (name: string, run: (event: unknown) => void) => { listeners[name] = run; }, registration: { showNotification }, navigator: {}, location: new URL("https://ecole.test/sw.js"), clients: { matchAll: async () => [], openWindow } };
  runInNewContext(readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8"), { self, URL, clients: self.clients, caches: {}, fetch: vi.fn(), console });
  const fire = async (name: string, event: Record<string, unknown>) => { const waits: unknown[] = []; listeners[name]!({ ...event, waitUntil: (wait: unknown) => waits.push(wait) }); await Promise.all(waits); };
  return { fire, showNotification, openWindow };
}
const data = { module: "personal", event: "staff_meeting", destination: "/dashboard", notificationId: "n1" };

describe("alerte d'une réunion", () => {
  it("montre le texte reçu, sous une seule étiquette par rappel", async () => {
    const worker = serviceWorker(), body = "Une réunion est prévue pour vous : Jeudi 17/12/2026, 13 h 00 – 14 h 30.";
    await worker.fire("push", { data: { json: () => ({ data, notification: { title: "Nouvelle réunion", body } }) } });
    expect(worker.showNotification).toHaveBeenCalledTimes(1);
    expect(worker.showNotification).toHaveBeenCalledWith("Nouvelle réunion", expect.objectContaining({ body, tag: "personal-n1" }));
  });
  it("ouvre l'Accueil, jamais un paiement", async () => {
    const worker = serviceWorker();
    await worker.fire("notificationclick", { notification: { data, close: vi.fn() } });
    expect(worker.openWindow).toHaveBeenCalledWith("https://ecole.test/dashboard");
  });
});
