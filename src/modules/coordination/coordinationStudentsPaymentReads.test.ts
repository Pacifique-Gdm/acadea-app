import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Lot lectures 2, étape 4 : l'onglet Élèves de la Coordination ne relit plus tout à chaque paiement.
const portal = readFileSync(new URL("./CoordinationPortal.tsx", import.meta.url), "utf8");
const students = readFileSync(new URL("./CoordinationStudents.tsx", import.meta.url), "utf8");

describe("lot lectures 2 — Coordination, onglet Élèves : pas de relecture à chaque paiement", () => {
  it("le portail transmet une clé qui suit seulement la flèche de l'en-tête (sans la version des données)", () => {
    expect(portal).toContain('const studentsManualToken = useFrozenWhileHidden(tab === "students", refreshToken);');
    expect(portal).toMatch(/<CoordinationStudents [^>]*manualRefreshToken=\{studentsManualToken\} refreshToken=\{studentsToken\} active=\{tab === "students"\}/);
  });

  it("années, classes, pages et comptages dépendent de la flèche, plus de chaque paiement", () => {
    expect(students).toContain("const classContextKey = `${schoolIdsKey}:${activeYearKey}:${manualRefreshToken}`;");
    expect(students).toContain("}, [schoolIdsKey, activeYearKey, manualRefreshToken, user.role, yearsToken]);");
    expect(students).toContain("allowedSections, refreshToken: manualRefreshToken, pastYearReturn });");
    // Aucune clé de lecture ne dépend encore de `refreshToken` (qui augmente à chaque paiement).
    expect(students).not.toContain("${activeYearKey}:${refreshToken}");
    expect(students).not.toContain("activeYearKey, refreshToken, user.role");
    expect(students).not.toContain("allowedSections, refreshToken, pastYearReturn");
  });

  it("la fiche d'élève ouverte (qui affiche des montants) se referme toujours après un paiement, comme avant", () => {
    expect(students).toContain("const recordScope = `${filterKey}|${refreshToken}`;");
    expect(students).toContain("selectedStudentScope === recordScope");
    expect(students).toContain("setSelectedStudentScope(recordScope);");
  });
});
