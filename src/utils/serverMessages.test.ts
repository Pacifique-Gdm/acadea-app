import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorNotice } from "../components/ui/ErrorNotice";
import { classifyError, ERROR_MESSAGES, isTechnicalText, SERVER_MESSAGES, userFacingError } from "./userFacingError";

const html = (error: unknown) => renderToStaticMarkup(createElement(ErrorNotice, { error, onRetry: () => undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("le serveur d'Acadéa ne répond pas, mais Internet marche", () => {
  it("un appel au site en échec ne dit plus « Connexion Internet instable »", () => {
    vi.stubGlobal("navigator", { onLine: true });
    for (const text of ["Failed to fetch", "Failed to fetch (acadea-app.vercel.app)", "Load failed", "NetworkError when attempting to fetch resource.",
      "Failed to fetch dynamically imported module: https://acadea-app.vercel.app/assets/a.js"]) {
      expect(userFacingError(new TypeError(text), "Repli"), text).toBe(SERVER_MESSAGES.unreachable);
      expect(SERVER_MESSAGES.unreachable).not.toMatch(/enregistré/);
    }
  });

  it("appareil hors ligne, ou panne de la base chez Google : le message de connexion reste", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(userFacingError(new TypeError("Failed to fetch"), "Repli")).toBe(ERROR_MESSAGES.network);
    vi.stubGlobal("navigator", { onLine: true });
    for (const error of [new Error("Firebase: Error (auth/network-request-failed)."), { code: "firestore/unavailable" },
      new TypeError("Failed to fetch (firebasestorage.googleapis.com)"), new Error("Chargement Firestore impossible pour schools : Failed to fetch")]) {
      expect(userFacingError(error, "Repli")).toBe(ERROR_MESSAGES.network);
    }
  });

  it("les nouveaux messages passent tels quels d'un écran à l'autre", () => {
    for (const text of Object.values(SERVER_MESSAGES)) {
      expect(isTechnicalText(text)).toBe(false);
      expect(userFacingError(text, "Repli")).toBe(text);
      expect(html(text)).toContain(text.slice(-30).replace(/'/g, "&#x27;"));
    }
    expect(classifyError(SERVER_MESSAGES.notSaved)).toBe("server");
  });

  it("« Réessayer » quand rien n'est enregistré ; pas de bouton quand il faut d'abord vérifier l'historique", () => {
    expect(html(SERVER_MESSAGES.notSaved)).toContain("Réessayer</button>");
    expect(html(SERVER_MESSAGES.unconfirmed)).not.toContain("<button");
  });
});
