import { beforeEach, describe, expect, it } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { forgetSchoolHistory, isFinancialAuditRow, readSchoolHistoryPage } from "./schoolDrawerSummary.js";

// Super admin sans finances (oui de Pacifique du 7/12/2026) : l'historique du tiroir n'a ni ligne d'argent ni montant.
const school = "ecole-a", year = "annee-1";
const at = (index) => Date.UTC(2026, 10, 1, 0, index);
const isTime = (value) => value instanceof Timestamp;
const compare = (a, b) => (isTime(a) ? a.toMillis() - b.toMillis() : a < b ? -1 : a > b ? 1 : 0);

/** Petite base en mémoire : mêmes requêtes que l'historique (filtres, tri décroissant, repère, limite, champs choisis). */
function fakeDb(rows, { indexed = true } = {}) {
  const stats = { queries: 0 };
  const query = (state) => ({
    where: (field, operator, value) => query({ ...state, filters: [...state.filters, [field, operator, value]] }),
    orderBy: () => query({ ...state, ordered: true }),
    select: (...fields) => query({ ...state, fields }),
    startAfter: (...after) => query({ ...state, after }),
    limit: (limit) => query({ ...state, limit }),
    get: async () => {
      if (state.ordered && !indexed) throw Object.assign(new Error("requires an index"), { code: 9 });
      stats.queries += 1;
      let found = rows.filter((row) => state.filters.every(([field, operator, value]) => (operator === "==" ? row[field] === value
        : isTime(row[field]) === isTime(value) && compare(row[field], value) >= 0)));
      if (state.ordered) found.sort((a, b) => compare(b.createdAt, a.createdAt) || (b.id < a.id ? -1 : 1));
      if (state.after) found = found.filter((row) => (compare(row.createdAt, state.after[0]) || (row.id < state.after[1] ? -1 : 1)) < 0 && row.id !== state.after[1]);
      if (state.limit) found = found.slice(0, state.limit);
      return { docs: found.map(({ id, ...row }) => ({ id, get: (field) => row[field], data: () => Object.fromEntries(state.fields.filter((field) => field in row).map((field) => [field, row[field]])) })) };
    },
  });
  return { stats, collection: () => query({ filters: [], fields: [] }) };
}

const line = (index, data, serverDate = index % 2 === 1) => ({ id: `l${String(index).padStart(5, "0")}`, schoolId: school, schoolYearId: year, actorName: "Auteur",
  createdAt: serverDate ? Timestamp.fromMillis(at(index)) : new Date(at(index)).toISOString(), ...data });
const payment = { action: "Création paiement", details: "Création paiement", eventType: "finance.payment.created", resourceType: "payment", metadata: { amount: 98765 } };

async function allPages(db) {
  const pages = [];
  let cursor = null;
  do { const page = await readSchoolHistoryPage(db, school, year, cursor); pages.push(page); cursor = page.cursor; } while (cursor && pages.length < 50);
  return pages;
}

describe("Super admin sans finances : lignes d'argent reconnues", () => {
  it("tous les événements financiers du serveur sont écartés, tous les autres restent", () => {
    for (const eventType of Object.values(AUDIT_EVENT_TYPES)) {
      const row = buildServerAudit({ eventType, actor: { uid: "u", role: "school_admin", name: "Auteur" }, schoolId: school, schoolYearId: year, resourceType: "school", resourceId: "x" });
      expect(isFinancialAuditRow(row), eventType).toBe(eventType.startsWith("finance."));
    }
  });

  it("les anciennes lignes sans type sont reconnues par leur texte", () => {
    for (const action of ["Création paiement", "Correction paiement", "Suppression paiement", "Création dépense", "Modification dépense", "Suppression dépense", "Suppression type de frais",
      "Avertissement paiement", "Solde de départ validé", "Répartition des frais publiée", "Autre entrée de caisse enregistrée", "Versement 50000", "Bourse de 50 000 FC", "Don $25", "Aide 12,5 USD"]) {
      expect(isFinancialAuditRow({ action }), action).toBe(true);
    }
    for (const action of ["Création élève", "Modification élève", "Archivage élève", "Création Caissier", "Publication valves", "Création sanction disciplinaire", "Liaison parent élève",
      "Présence locale synchronisée", "Mise à jour des informations école", "Ajout terminal biométrique SN-2045", "Import élèves année archivée"]) {
      expect(isFinancialAuditRow({ action }), action).toBe(false);
    }
  });

  it("une ligne typée est écartée aussi par son objet, son code, ou un montant dans son texte", () => {
    expect(isFinancialAuditRow({ action: "Activité", resourceType: "expense" })).toBe(true);
    expect(isFinancialAuditRow({ action: "Activité", actionCode: "fee-allocation.activate" })).toBe(true);
    expect(isFinancialAuditRow({ action: "Modification 45 000 CDF", eventType: "student.updated" })).toBe(true);
  });
});

describe("Super admin sans finances : pages de l'historique", () => {
  beforeEach(() => forgetSchoolHistory());
  // Une ligne visible toutes les 4 lignes ; les autres sont des opérations d'argent.
  const mixed = () => Array.from({ length: 100 }, (_, index) => line(index, index % 4 === 0 ? { action: `Action ${index}` } : payment, index % 3 === 0));
  const expected = Array.from({ length: 25 }, (_, index) => `Action ${96 - index * 4}`);

  for (const indexed of [true, false]) {
    it(`${indexed ? "avec" : "sans"} l'index : pages pleines, aucune ligne sautée ni doublée, aucun montant`, async () => {
      const pages = await allPages(fakeDb(mixed(), { indexed }));
      expect(pages.map((page) => page.logs.length)).toEqual([10, 10, 5]);
      expect(pages.flatMap((page) => page.logs.map((log) => log.action))).toEqual(expected);
      expect(pages.at(-1)).toMatchObject({ hasMore: false, cursor: null });
      expect(JSON.stringify(pages)).not.toMatch(/paiement|98765|finance|metadata|resourceType|eventType/);
      expect(pages[0].logs[0]).toEqual({ id: "l00096", action: "Action 96", actorName: "Auteur", createdAt: new Date(at(96)).toISOString(), schoolYearId: year });
    });

    it(`${indexed ? "avec" : "sans"} l'index : exactement 10 lignes visibles suivies de paiements, pas de page vide`, async () => {
      const rows = [...Array.from({ length: 40 }, (_, index) => line(index, payment)), ...Array.from({ length: 10 }, (_, index) => line(100 + index, { action: `Action ${index}` }))];
      const page = await readSchoolHistoryPage(fakeDb(rows, { indexed }), school, year);
      expect(page.logs).toHaveLength(10);
      expect(page).toMatchObject({ hasMore: false, cursor: null });
    });
  }

  it("une longue série de paiements est traversée en peu de demandes", async () => {
    const db = fakeDb([line(0, { action: "Création élève" }, true), ...Array.from({ length: 3000 }, (_, index) => line(index + 1, payment, true))]);
    const page = await readSchoolHistoryPage(db, school, year);
    expect(page.logs.map((log) => log.action)).toEqual(["Création élève"]);
    expect(db.stats.queries).toBeLessThanOrEqual(12);
  });

  it("sans action : le texte libre avec un nombre n'est jamais envoyé, la ligne garde son auteur et sa date", async () => {
    const page = await readSchoolHistoryPage(fakeDb([line(2, { details: "Remis 75000 à la direction" }), line(4, { details: "Ouverture du bureau" }), line(6, { details: "Paiement de 75000" })]), school, year);
    expect(page.logs.map((log) => log.action)).toEqual(["Ouverture du bureau", "Activité enregistrée"]);
    expect(page.logs[1]).toMatchObject({ actorName: "Auteur", createdAt: new Date(at(2)).toISOString() });
    expect(JSON.stringify(page)).not.toContain("75000");
  });
});
