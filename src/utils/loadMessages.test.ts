import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const reportClientFailure = vi.fn();
vi.mock("../services/clientFailureTelemetry", () => ({ reportClientFailure: (...args: unknown[]) => reportClientFailure(...args) }));
import { validateClientFailure } from "../../api/_lib/clientFailureTelemetry.js";
import { LOAD_MESSAGES, loadErrorMessage, refreshErrorMessage } from "./refreshErrors";
import { SERVER_MESSAGES } from "./userFacingError";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); reportClientFailure.mockClear(); });

describe("messages de chargement", () => {
  it("écrit exactement les trois messages demandés", () => {
    expect(LOAD_MESSAGES).toEqual({
      offline: "Pas de connexion Internet. Les montants s'afficheront dès le retour de la connexion.",
      slow: "Connexion Internet trop lente. Réessayez ou rapprochez-vous d'un meilleur réseau.",
      acadea: "Problème de chargement chez Acadéa. Réessayez dans un instant ; si cela continue, prévenez l'Administrateur.",
    });
  });

  it("dit « pas de connexion » quand l'appareil est hors ligne, même après un délai dépassé", () => {
    vi.stubGlobal("navigator", { onLine: false });
    for (const code of ["client-timeout", "unavailable", "network-request-failed", "permission-denied"]) {
      expect(refreshErrorMessage({ code })).toBe(LOAD_MESSAGES.offline);
    }
  });

  it("en ligne : un réseau lent et une erreur d'Acadéa ne sont pas confondus", () => {
    vi.stubGlobal("navigator", { onLine: true });
    for (const code of ["client-timeout", "deadline-exceeded", "unavailable", "functions/deadline-exceeded"]) {
      expect(refreshErrorMessage({ code })).toBe(LOAD_MESSAGES.slow);
    }
    for (const error of [{ code: "permission-denied" }, { code: "internal" }, new TypeError("Cannot read properties of undefined")]) {
      expect(refreshErrorMessage(error)).toBe(LOAD_MESSAGES.acadea);
    }
  });

  it("garde « Impossible de joindre Acadéa » quand seul notre site ne répond pas", () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(refreshErrorMessage(new TypeError("Failed to fetch"))).toBe(SERVER_MESSAGES.unreachable);
  });

  it("garde une explication déjà écrite en clair par Acadéa", () => {
    expect(refreshErrorMessage(new Error("Cette année scolaire n'est pas active."))).toBe("Cette année scolaire n'est pas active.");
  });

  it("note seulement les erreurs d'Acadéa, avec une forme acceptée par le serveur", () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    loadErrorMessage({ code: "client-timeout" });
    expect(reportClientFailure).not.toHaveBeenCalled();
    loadErrorMessage({ code: "permission-denied" });
    expect(reportClientFailure).toHaveBeenCalledWith("data.load", { code: "permission-denied" }, expect.any(Number));
    expect(validateClientFailure({ operation: "data.load", service: "firestore", code: "permission-denied", status: null,
      correlationId: "12345678-1234-4234-8234-123456789012", durationMs: 0, attempts: 1 })).not.toBeNull();
  });

  it("n'écrit pas le message deux fois : l'en-tête se tait quand la carte est à l'écran", () => {
    expect(readFileSync("src/components/layout/Header.tsx", "utf8")).toContain("{refreshMessage && !alreadyShown && (");
    expect(readFileSync("src/components/finance/FinancialReadiness.tsx", "utf8")).not.toContain("Paiements non chargés");
  });
});
