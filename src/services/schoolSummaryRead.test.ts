import { describe, expect, it } from "vitest";
import { key } from "../../functions/src/summaries/summaryMath";
import { MAX_SUMMARY_DAYS, summaryDays, summaryUsable, viewFromSummaries } from "./schoolSummaryRead";

const scope = { schoolId: "s", schoolYearId: "y", currency: "USD" as const };
const good = { schoolId: "s", schoolYearId: "y", calcVersion: 1, complete: true, c: { [key("fe", "3ème Primaire", "", "minerval")]: 10000, [key("fp", "3ème Primaire", "", "minerval", "USD")]: 2500 }, names: { minerval: "Minerval" } };

describe("Lot A — garde-fou des écrans : résumé utilisé seulement s'il est sûr", () => {
  it("résumé complet, de la bonne version, de la bonne école et de la bonne année : utilisé", () => {
    expect(summaryUsable(scope, good)).toBe(true);
    const view = viewFromSummaries([scope], [good], undefined, {});
    expect(view?.financialGroups[0]).toMatchObject({ currency: "USD", expected: 100, paid: 25, remaining: 75, recoveryRate: 25 });
  });

  it("absent, pas encore rempli, d'une autre version, d'une autre école ou année : calcul actuel", () => {
    for (const bad of [undefined, { ...good, complete: false }, { ...good, complete: undefined }, { ...good, calcVersion: 2 }, { ...good, schoolId: "x" }, { ...good, schoolYearId: "z" }]) {
      expect(viewFromSummaries([scope], [bad], undefined, {})).toBeNull();
    }
    // Une seule école sans résumé sûr suffit : toute la Coordination garde le calcul actuel.
    expect(viewFromSummaries([scope, { ...scope, schoolId: "t" }], [good, undefined], undefined, {})).toBeNull();
  });

  it("ligne en erreur ou dépense sans monnaie : calcul actuel", () => {
    expect(viewFromSummaries([scope], [{ ...good, c: { ...good.c, [key("err")]: 1 } }], undefined, {})).toBeNull();
    expect(viewFromSummaries([scope], [{ ...good, c: { ...good.c, [key("exq")]: 1 } }], undefined, {})).toBeNull();
  });

  it("filtre de dates : jours d'une autre version refusés ; jour absent = aucune opération", () => {
    const day = { calcVersion: 1, c: { [key("fp", "3ème Primaire", "", "minerval", "USD")]: 500 } };
    expect(viewFromSummaries([scope], [good], [[day, undefined]], { dateFilterActive: true })?.financialGroups[0]?.paid).toBe(5);
    expect(viewFromSummaries([scope], [good], [[{ ...day, calcVersion: 9 }]], { dateFilterActive: true })).toBeNull();
  });

  it("jours de la période : inclus, dans l'ordre ; période invalide ou trop longue refusée", () => {
    expect(summaryDays("2026-02-27", "2026-03-02")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
    expect(summaryDays("2026-03-02", "2026-03-01")).toEqual([]);
    expect(summaryDays("2026-01-01", "2026-12-31")).toEqual([]);
    expect(summaryDays("2026-01-01", "2026-03-03").length).toBeLessThanOrEqual(MAX_SUMMARY_DAYS);
  });
});
