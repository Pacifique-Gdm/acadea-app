// Petit lot 4 (11/12/2026) : bandeau « Des opérations nécessitent votre intervention (N) » seulement si N ≥ 1.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { offlineInterventionNeeded } from "./offlineIntervention";

const op = (status: "LOCAL_PENDING" | "SYNCING" | "SERVER_CONFIRMED" | "CONFLICT" | "REJECTED" | "RETRYABLE_ERROR") => ({ status });
const base = { loading: false, operations: [] as ReturnType<typeof op>[], unreadableCount: 0, authRequired: false };

describe("bandeau d'intervention des opérations hors connexion", () => {
  it("0 opération : pas de bandeau, même avec une session à rétablir ou un échec de synchronisation", () => {
    expect(offlineInterventionNeeded(base)).toBe(false);
    expect(offlineInterventionNeeded({ ...base, authRequired: true })).toBe(false);
    expect(offlineInterventionNeeded({ ...base, syncError: "Synchronisation indisponible." })).toBe(false);
    expect(offlineInterventionNeeded({ ...base, operations: [op("SERVER_CONFIRMED")], authRequired: true })).toBe(false);
  });

  it("1 opération en conflit (ou refusée) : bandeau", () => {
    expect(offlineInterventionNeeded({ ...base, operations: [op("CONFLICT")] })).toBe(true);
    expect(offlineInterventionNeeded({ ...base, operations: [op("REJECTED"), op("SERVER_CONFIRMED")] })).toBe(true);
  });

  it("passage de 1 à 0 : le bandeau disparaît tout seul", () => {
    const before = { ...base, operations: [op("CONFLICT")] };
    expect(offlineInterventionNeeded(before)).toBe(true);
    expect(offlineInterventionNeeded({ ...before, operations: [] })).toBe(false);
    expect(offlineInterventionNeeded({ ...before, operations: [op("SERVER_CONFIRMED")] })).toBe(false);
  });

  it("ne cache jamais une vraie opération : paiement en attente avec session à rétablir, échec de synchronisation, opération illisible", () => {
    expect(offlineInterventionNeeded({ ...base, operations: [op("LOCAL_PENDING")], authRequired: true })).toBe(true);
    expect(offlineInterventionNeeded({ ...base, operations: [op("RETRYABLE_ERROR")], syncError: "Échec" })).toBe(true);
    expect(offlineInterventionNeeded({ ...base, unreadableCount: 1 })).toBe(true);
    // Stockage local illisible : on ne sait pas s'il y a des opérations, l'erreur reste affichée.
    expect(offlineInterventionNeeded({ ...base, readError: "Lecture du stockage local indisponible." })).toBe(true);
    // Une opération simplement en attente, sans problème, ne demande pas d'intervention.
    expect(offlineInterventionNeeded({ ...base, operations: [op("LOCAL_PENDING")] })).toBe(false);
  });

  it("pendant la lecture, rien ne s'affiche ; le bandeau compte les opérations restantes", () => {
    expect(offlineInterventionNeeded({ ...base, loading: true, operations: [op("CONFLICT")] })).toBe(false);
    const source = readFileSync(new URL("./OfflineQueuePanel.tsx", import.meta.url), "utf8");
    expect(source).toContain("const needsIntervention = offlineInterventionNeeded({ loading, operations, unreadableCount, authRequired, readError: error, syncError: action.error });");
    expect(source).toContain("`Des opérations nécessitent votre intervention (${outstanding}).`");
    expect(source).toContain("if (!loading && outstanding === 0 && OPERATION_NOTICES.includes(notice)) setNotice(\"\");");
  });
});
