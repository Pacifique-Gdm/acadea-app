import { describe, expect, it } from "vitest";
import { allFeesCriterionLabel, matchesAllFeesPaidFilter } from "./controlFilters";
import { toMoneyMinor } from "./money";

// Correction A, point 2 (16/12/2026) : « Tous les frais ≥ / < » compare le TOTAL payé sur tous les frais.
const fees = (...paid: number[]) => paid.map((value) => ({ paid: value }));
const match = (summaries: { paid: number }[], comparator: "all-fees-gte" | "all-fees-lt", threshold: number) =>
  matchesAllFeesPaidFilter(summaries, comparator, toMoneyMinor(threshold));

/** L'ancienne règle (chaque frais comparé seul), recopiée pour montrer l'écart. */
const oldRule = (summaries: { paid: number }[], comparator: "all-fees-gte" | "all-fees-lt", threshold: number) =>
  comparator === "all-fees-gte"
    ? summaries.length > 0 && summaries.every((summary) => toMoneyMinor(summary.paid) >= toMoneyMinor(threshold))
    : summaries.some((summary) => toMoneyMinor(summary.paid) < toMoneyMinor(threshold));

describe("« Tous les frais ≥ / < » du Contrôle", () => {
  it("AVANT / APRÈS : un élève qui a tout payé (50 + 200) pour un seuil de 100", () => {
    expect(oldRule(fees(50, 200), "all-fees-gte", 100)).toBe(false); // avant : jamais trouvé
    expect(oldRule(fees(50, 200), "all-fees-lt", 100)).toBe(true); // avant : toujours « < 100 »
    expect(match(fees(50, 200), "all-fees-gte", 100)).toBe(true); // après : 250 ≥ 100
    expect(match(fees(50, 200), "all-fees-lt", 100)).toBe(false);
  });

  it("au centime, avec plusieurs frais et des paiements partiels", () => {
    const partial = fees(35.35, 20.2, 10.05); // total 65,60
    expect(match(partial, "all-fees-gte", 65.6)).toBe(true);
    expect(match(partial, "all-fees-gte", 65.61)).toBe(false);
    expect(match(partial, "all-fees-lt", 65.6)).toBe(false);
    expect(match(partial, "all-fees-lt", 65.61)).toBe(true);
    expect(match(fees(0.1, 0.2), "all-fees-gte", 0.3)).toBe(true); // pas d'erreur de virgule flottante
  });

  it("« ≥ » et « < » se partagent exactement les élèves qui ont des frais", () => {
    for (const summaries of [fees(0), fees(12.5), fees(100, 0.01), fees(99.99), fees(40, 60)]) {
      for (const threshold of [0, 0.01, 12.5, 100, 100.01]) {
        expect(match(summaries, "all-fees-gte", threshold)).toBe(!match(summaries, "all-fees-lt", threshold));
      }
    }
  });

  it("un élève sans frais de l'année n'entre dans aucun côté (comme avant)", () => {
    expect(match([], "all-fees-gte", 0)).toBe(false);
    expect(match([], "all-fees-lt", 100)).toBe(false);
  });

  it("libellé du PDF", () => {
    expect(allFeesCriterionLabel("all-fees-gte")).toBe("Tous les frais ≥");
    expect(allFeesCriterionLabel("all-fees-lt")).toBe("Tous les frais <");
  });
});
