// 7/12/2026 (oui de Pacifique) : une ligne d'historique sans action ne laisse passer ni montant ni ligne d'argent.
import { beforeEach, describe, expect, it } from "vitest";
import { forgetSchoolHistory, readSchoolHistoryPage, sortSchoolHistory } from "./schoolDrawerSummary.js";

const broken = [["absente", undefined], ["nulle", null], ["vide", ""], ["faite d'espaces", "   "], ["nombre", 75000], ["objet", { montant: 75000 }], ["liste", ["Paiement"]]];
const row = (action, extra = {}) => ({ id: "ligne", schoolId: "ecole", schoolYearId: "annee", actorName: "Auteur", createdAt: "2026-12-01T10:00:00.000Z", ...(action === undefined ? {} : { action }), ...extra });

describe("Super admin : une ligne sans action ne laisse passer aucun argent (serveur)", () => {
  beforeEach(() => forgetSchoolHistory());
  const free = ["Remis 75000 à la direction", "Remis soixante-quinze mille à la direction", "75000"];
  const money = ["Paiement de 75000", "Aide de 75000 FC", "Versement en espèces"];

  for (const [name, action] of broken) it(`action ${name} : texte libre jamais envoyé, lignes d'argent écartées`, () => {
    const visible = sortSchoolHistory([
      ...free.map((details, index) => row(action, { id: `libre${index}`, details })),
      ...money.map((details, index) => row(action, { id: `argent${index}`, details })),
      row(action, { id: "type", eventType: "finance.payment.created", details: "Ligne typée" }),
      row(action, { id: "ressource", resourceType: "expense", details: "Ligne typée" }),
      row(action, { id: "connexion", details: "Connexion de l'administrateur" }),
    ]);
    expect(visible.map((item) => item.id).sort()).toEqual(["libre0", "libre1", "libre2"]);
    expect(new Set(visible.map((item) => item.action))).toEqual(new Set(["Activité enregistrée"]));
    expect(JSON.stringify(visible)).not.toMatch(/75000|soixante|direction/);
  });

  it("même résultat par la lecture page par page, avec l'index", async () => {
    const rows = [row(undefined, { id: "a", details: free[1] }), row({ montant: 75000 }, { id: "b", details: free[0] }), row("", { id: "c", details: money[0] }), row(undefined, { id: "d", details: "Connexion" }), row("Création élève", { id: "e" })];
    const query = (texts) => {
      const self = { get: async () => ({ docs: texts ? rows.map((item) => ({ id: item.id, get: (field) => item[field], data: () => item })) : [] }) };
      for (const step of ["orderBy", "select", "limit", "startAfter"]) self[step] = () => self;
      self.where = (field, _operator, value) => query(field === "createdAt" ? typeof value === "string" : texts);
      return self;
    };
    const page = await readSchoolHistoryPage({ collection: () => query(true) }, "ecole", "annee");
    expect(page.mode).toBe("index");
    expect(page.logs.map((item) => `${item.id} ${item.action}`).sort()).toEqual(["a Activité enregistrée", "b Activité enregistrée", "e Création élève"]);
    expect(JSON.stringify(page.logs)).not.toMatch(/75000|soixante|direction/);
  });
});
