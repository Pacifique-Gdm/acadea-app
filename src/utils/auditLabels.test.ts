// Historiques lisibles (demande de Pacifique du 7/12/2026) : jamais de code ni de numéro technique à l'écran.
import { describe, expect, it } from "vitest";
import type { AppData, AppUser, AuditLog } from "../types";
import { mergeSchoolHistory } from "../modules/platform/schoolDrawerCache";
import { buildActivityHistoryItems, formatActivityDateTime } from "./activityHistory";
import { AUDIT_CODE_LABELS, auditActionLabel, auditActorName, auditDetailsText, historyDay, isTechnicalCode, rawAuditAction, UNKNOWN_ACTIVITY } from "./auditLabels";

const plain = (value: string) => value.replace(/\u00a0/g, " ");
const admin: AppUser = { id: "q7XkP2mN8vRtY4wZ1aBcD3eF5gH6", name: "Marie Kabongo", email: "a@example.invalid", role: "school_admin", schoolId: "ecole", activeSchoolYearId: "annee", status: "active" };
const line = (extra: Partial<AuditLog>): AuditLog => ({ id: "ligne", schoolId: "ecole", schoolYearId: "annee", actorId: admin.id, actorName: admin.name, action: "", createdAt: "2026-11-23T07:09:41", ...extra });
const data: AppData = { users: [admin], schools: [], schoolYears: [], students: [], parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] };
const items = (extra: Partial<AppData>) => buildActivityHistoryItems(admin, data, { students: [], parents: [], users: data.users, feeTypes: [], payments: [], expenses: [], messages: [], disciplineSanctions: [], auditLogs: [], ...extra }, "admin");

describe("codes traduits", () => {
  it("les quatre codes vus par Pacifique", () => {
    expect(["publish-configuration", "activate", "prepare-opening", "approve-opening"].map((code) => auditActionLabel({ action: `fee-allocation.${code}` })))
      .toEqual(["Répartition des frais publiée", "Répartition des frais activée", "Solde de départ proposé", "Solde de départ approuvé"]);
  });

  it("chaque code connu est reconnu comme un code et donne une phrase", () => {
    for (const code of Object.keys(AUDIT_CODE_LABELS)) {
      expect(isTechnicalCode(code), code).toBe(true);
      const label = auditActionLabel({ action: code });
      expect(label, code).not.toBe(UNKNOWN_ACTIVITY);
      expect(isTechnicalCode(label), code).toBe(false);
      expect(auditActionLabel({ eventType: code }), code).toBe(label);
    }
  });

  it("un code inconnu donne une phrase simple, jamais le code", () => {
    for (const code of ["nouveau.code-inconnu", "constructor", "PAYMENT_CREATED", "some_thing", "a:b/c"]) expect(auditActionLabel({ action: code }), code).toBe(UNKNOWN_ACTIVITY);
    expect(auditActionLabel({ action: "fee-allocation.futur" })).toBe("Répartition des frais");
    expect(auditActionLabel({ action: "code.inconnu", eventType: "ai.enabled" })).toBe("Assistant IA activé");
  });

  it("les phrases déjà enregistrées restent telles quelles", () => {
    for (const action of ["Création élève", "Connexion", "Modification", "Action 3", "Suppression type de frais"]) expect(auditActionLabel({ action })).toBe(action);
    expect(auditActionLabel({ action: "Statut terminal biométrique SN-1: offline" })).toBe("Statut terminal biométrique SN-1 : hors ligne");
  });

  it("le texte qui sert aux filtres n'est pas traduit", () => {
    expect(rawAuditAction({ action: "fee-allocation.activate" })).toBe("fee-allocation.activate");
  });
});

describe("détails, noms et dates", () => {
  it("le code répété dans les détails et le numéro de sanction disparaissent ; un vrai texte reste", () => {
    expect(auditDetailsText({ action: "ai.enabled", details: "ai.enabled" })).toBe("");
    expect(auditDetailsText({ action: "Parent introuvable pour signalement disciplinaire", details: "KABILA Jean - sanction-8f2" })).toBe("KABILA Jean");
    expect(auditDetailsText({ action: "Publication valves", details: "réunion" })).toBe("réunion");
  });

  it("le nom vient de la ligne, sinon du compte, sinon du rôle ; jamais un numéro de compte", () => {
    expect(auditActorName({ actorId: admin.id, actorName: "Nom de la ligne" }, [admin])).toBe("Nom de la ligne");
    expect(auditActorName({ actorId: admin.id }, [admin])).toBe("Marie Kabongo");
    expect(auditActorName({ actorId: admin.id, actorName: admin.id }, [admin])).toBe("Marie Kabongo");
    expect(auditActorName({ actorName: admin.id })).toBe("Auteur inconnu");
    expect(auditActorName({ actorId: admin.id, actorRole: "school_admin" })).not.toContain(admin.id);
  });

  it("heure sans secondes et jours en français", () => {
    expect(plain(formatActivityDateTime("2026-11-23T07:09:41"))).toBe("23/11/2026 à 07 h 09");
    expect([historyDay("2026-12-07"), historyDay("2026-12-07T10:00:00Z"), historyDay("07/12/2026"), historyDay(undefined)]).toEqual(["07/12/2026", "07/12/2026", "07/12/2026", ""]);
  });
});

describe("historique général et tiroir d'une école", () => {
  it("l'ancienne ligne de répartition est lisible, avec le nom de la personne", () => {
    const [item] = items({ auditLogs: [line({ action: "fee-allocation.activate", actorName: undefined as unknown as string })] });
    expect(item).toMatchObject({ title: "Répartition des frais activée", actorName: "Marie Kabongo" });
  });

  it("paiement sans reçu, dépense sans référence et sanction : aucun numéro technique", () => {
    const shown = items({
      payments: [{ id: "paiement-tech", schoolId: "ecole", schoolYearId: "annee", studentId: "eleve-tech", feeTypeId: "frais-tech", amount: 40, paidAt: "2026-08-12", createdAt: "2026-08-12T12:00:00Z", createdBy: admin.id, cashierName: "Caissier" }] as AppData["payments"],
      expenses: [{ id: "depense-tech", schoolId: "ecole", schoolYearId: "annee", amount: 15, category: "Fournitures", description: "Craies", spentAt: "2026-08-12", createdAt: "2026-08-12T11:00:00Z", createdBy: admin.id, cashierName: "Caissier" }] as AppData["expenses"],
      disciplineSanctions: [{ id: "sanction-tech", schoolId: "ecole", schoolYearId: "annee", studentId: "eleve-tech", studentName: "Élève", className: "6ème", reason: "Retards", description: "", sanctionType: "Avertissement", duration: 1, startDate: "2026-08-01", expectedEndDate: "2026-08-02", status: "active", recurrenceNumber: 1, createdBy: admin.id, createdByName: admin.name, createdAt: "2026-08-01T08:00:00Z" }] as AppData["disciplineSanctions"],
    });
    expect(shown).toHaveLength(3);
    const text = shown.map((item) => `${item.title} ${item.details} ${item.actorName}`).join("\n");
    expect(text).not.toMatch(/-tech|Identifiant|Référence|2026-08/);
    expect(text).toContain("12/08/2026");
    expect(text).toContain("01/08/2026");
  });

  it("le tiroir traduit sans ajouter ni retirer de ligne", () => {
    const rows = [line({ id: "a", action: "fee-allocation.prepare-opening" }), line({ id: "b", action: "code.inconnu", actorName: admin.id }), line({ id: "c", action: "Connexion de l'administrateur" })];
    const merged = mergeSchoolHistory(rows, [], "ecole", "annee");
    expect(merged.map((row) => row.id).sort()).toEqual(["a", "b"]);
    expect(merged.map((row) => row.action).sort()).toEqual([UNKNOWN_ACTIVITY, "Solde de départ proposé"].sort());
    expect(merged.map((row) => row.actorName)).not.toContain(admin.id);
  });
});
