// Passage d'année 1.74.0, étape 6 : consultation en lecture seule (recherche, filtres, libellés).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { filterOutcomes, OUTCOME_LABELS, yearPassageLabel } from "./YearPassageConsultation";
import type { YearPassageOutcome, YearPassageRecord } from "../../services/provisioning";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const outcome = (id: string, from: string, kind: YearPassageOutcome["outcome"], name = `Élève ${id}`): YearPassageOutcome => ({ id, matricule: `M-${id}`, name, className: from, from, outcome: kind });
const outcomes = [outcome("a", "6ème Primaire - B", "promoted", "Kabila Éric"), outcome("b", "6ème Primaire - B", "repeated"), outcome("c", "4ème Humanité Sciences", "pending"), outcome("d", "3ème Humanité Sciences - A", "left")];

describe("passage d'année : consultation", () => {
  it("cherche sans accents, filtre par sort et par classe", () => {
    expect(filterOutcomes(outcomes, "eric", "all", "").map((item) => item.id)).toEqual(["a"]);
    expect(filterOutcomes(outcomes, "", "repeated", "").map((item) => item.id)).toEqual(["b"]);
    expect(filterOutcomes(outcomes, "", "all", "6ème Primaire - B").map((item) => item.id)).toEqual(["a", "b"]);
    expect(filterOutcomes(outcomes, "M-c", "pending", "").map((item) => item.id)).toEqual(["c"]);
    expect(filterOutcomes(outcomes, "", "left", "6ème Primaire - B")).toEqual([]);
  });

  it("nomme les années et les sorts en français", () => {
    const passage = { sourceYearId: "y1", schoolYearId: "y2" } as YearPassageRecord;
    expect(yearPassageLabel(passage, [{ id: "y1", name: "2026-2027" }, { id: "y2", name: "2027-2028" }] as never)).toBe("2026-2027 → 2027-2028");
    expect(OUTCOME_LABELS.pending).toBe("En attente de l'Examen d'État");
  });

  it("reste en lecture seule et propose recherche, filtres et PDF", () => {
    const source = readFileSync(new URL("./YearPassageConsultation.tsx", import.meta.url), "utf8");
    expect(source).toContain("Consultation, sans modification possible.");
    expect(source).toMatch(/<PdfButton [^\n]*busy=\{printing\} \/>/);
    expect(source).toContain("requestYearPassages");
    expect(source).not.toMatch(/mode: "(import|save)"/);
  });
});
