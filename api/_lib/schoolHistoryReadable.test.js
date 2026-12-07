// Historiques lisibles (7/12/2026) : le tiroir du Super admin retrouve les noms, sans montrer une ligne de plus.
import { beforeEach, describe, expect, it } from "vitest";
import { FEE_ALLOCATION_AUDIT_LABELS, SERVER_AUDIT_LABELS } from "./auditLabels.js";
import { forgetSchoolHistory, isFinancialAuditRow, readSchoolHistoryPage } from "./schoolDrawerSummary.js";
import { AUDIT_EVENT_TYPES } from "./serverAudit.js";

const row = (id, extra) => ({ id, schoolId: "ecole", schoolYearId: "annee", createdAt: `2026-11-23T07:0${id}:00.000Z`, ...extra });
const rows = [
  row(1, { action: "fee-allocation.activate", actorId: "compte-1" }),
  row(2, { action: "ai.enabled", actorId: "compte-1", actorName: "compte-1" }),
  row(3, { action: "Création élève", actorId: "compte-2", actorName: "Nom enregistré" }),
  row(4, { action: "Modification élève", actorId: "compte-supprime" }),
  row(5, { action: "Modification élève", actorId: "compte-en-panne" }),
  row(6, { action: "Répartition des frais activée", actionCode: "fee-allocation.activate", actorId: "compte-3" }),
  row(7, { action: "Création paiement", eventType: "finance.payment.created", actorId: "compte-3" }),
].map((item) => ({ ...item, id: `l${item.id}` }));

function fakeDb(indexed) {
  const asked = [];
  const query = (texts, ordered = false) => {
    const self = { get: async () => {
      if (ordered && !indexed) throw Object.assign(new Error("requires an index"), { code: 9 });
      return { docs: texts ? rows.map((item) => ({ id: item.id, get: (field) => item[field], data: () => item })) : [] };
    } };
    for (const step of ["select", "limit", "startAfter"]) self[step] = () => self;
    self.orderBy = () => query(texts, true);
    self.where = (field, _operator, value) => query(field === "createdAt" ? typeof value === "string" : texts, ordered);
    return self;
  };
  const users = { doc: (id) => ({ get: async () => {
    asked.push(id);
    if (id === "compte-en-panne") throw new Error("panne");
    return { data: () => (id === "compte-1" ? { name: "Marie Kabongo", email: "secret@example.invalid" } : undefined) };
  } }) };
  return { asked, collection: (name) => (name === "users" ? users : query(true)) };
}

describe("historique du tiroir : noms retrouvés", () => {
  beforeEach(() => forgetSchoolHistory());
  for (const indexed of [true, false]) it(`${indexed ? "avec" : "sans"} l'index : mêmes lignes, noms lus une seule fois, aucun numéro de compte envoyé`, async () => {
    const db = fakeDb(indexed);
    const page = await readSchoolHistoryPage(db, "ecole", "annee");
    expect(Object.fromEntries(page.logs.map((log) => [log.id, log.actorName]))).toEqual({ l1: "Marie Kabongo", l2: "Marie Kabongo", l3: "Nom enregistré", l4: "", l5: "" });
    expect(db.asked.sort()).toEqual(["compte-1", "compte-en-panne", "compte-supprime"]);
    expect(JSON.stringify(page.logs)).not.toMatch(/compte-|secret|actorId|paiement/);
  });

  it("le tri des lignes d'argent se fait sur la ligne d'origine : ancien code visible comme avant, ligne nouvelle cachée comme avant", () => {
    for (const [code, label] of Object.entries(FEE_ALLOCATION_AUDIT_LABELS)) {
      expect(isFinancialAuditRow({ action: `fee-allocation.${code}` }), code).toBe(false);
      expect(isFinancialAuditRow({ action: label, actionCode: `fee-allocation.${code}` }), code).toBe(true);
      expect(label).not.toMatch(/\d/);
    }
  });

  it("chaque événement du serveur a sa phrase", () => {
    expect(Object.keys(SERVER_AUDIT_LABELS).sort()).toEqual(Object.values(AUDIT_EVENT_TYPES).sort());
  });
});
