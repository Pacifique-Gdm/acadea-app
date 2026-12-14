import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorNotice } from "../components/ui/ErrorNotice";
import { forgetInternetWitness, noteInternetWorks } from "./internetWitness";
import { classifyError, ERROR_MESSAGES, isTechnicalText, SERVER_MESSAGES, userFacingError } from "./userFacingError";

const html = (error: unknown) => renderToStaticMarkup(createElement(ErrorNotice, { error, onRetry: () => undefined }));
afterEach(() => { vi.unstubAllGlobals(); forgetInternetWitness(); });

describe("le serveur d'Acadéa ne répond pas, mais Internet marche", () => {
  it("un appel au site en échec dit « Impossible de joindre Acadéa »", () => {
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

  it("témoin : Google ou notre site vient de répondre, donc ce n'est jamais « Pas d'Internet »", () => {
    vi.stubGlobal("navigator", { onLine: true });
    const failures = [new TypeError("Failed to fetch"), { code: "firestore/unavailable" }];
    noteInternetWorks();
    // Google ne répond plus : Internet vient de tomber, même si le témoin est encore récent.
    expect(userFacingError(new Error("Firebase: Error (auth/network-request-failed)."), "Repli")).toBe(ERROR_MESSAGES.network);
    for (const error of failures) expect(userFacingError(error, "Repli")).toBe(SERVER_MESSAGES.unreachable);
    // Témoin trop vieux : il ne prouve plus rien.
    noteInternetWorks(Date.now() - 3 * 60_000);
    expect(userFacingError(failures[1], "Repli")).toBe(ERROR_MESSAGES.network);
    // Appareil qui se sait hors ligne : le témoin ne compte plus.
    noteInternetWorks();
    vi.stubGlobal("navigator", { onLine: false });
    expect(userFacingError(failures[0], "Repli")).toBe(ERROR_MESSAGES.network);
  });

  it("trois messages distincts, chacun avec quoi faire", () => {
    expect(ERROR_MESSAGES.network).toMatch(/^Pas d'Internet\. Vérifiez/);
    expect(SERVER_MESSAGES.unreachable).toMatch(/^Impossible de joindre Acadéa.*Essayez un autre réseau/);
    expect(ERROR_MESSAGES.permission).toMatch(/^Accès refusé\..*Contactez/);
    vi.stubGlobal("navigator", { onLine: true });
    noteInternetWorks();
    expect(userFacingError({ code: "permission-denied" }, "Repli")).toBe(ERROR_MESSAGES.permission);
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
