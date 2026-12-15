import { describe, expect, it } from "vitest";
import type { AppData, AppUser, AuditLog } from "../types";
import { buildActivityHistoryItems, filterActivityHistoryItems } from "./activityHistory";

// Décision de Pacifique (15/12/2026, PR 333) : « Quand une note de suivi est supprimée, l'Historique ne garde PAS le nom
// de l'élève, seulement la classe et l'auteur. »
const admin: AppUser = { id: "admin-a", name: "Marie Kanku", email: "admin@example.invalid", role: "school_admin", schoolId: "school-a", activeSchoolYearId: "year-a", status: "active" };
const data: AppData = { users: [admin], schools: [], schoolYears: [], students: [], parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] };
const yearData = (auditLogs: AuditLog[]) => ({ students: [], parents: [], users: data.users, feeTypes: [], payments: [], expenses: [], messages: [], disciplineSanctions: [], auditLogs });

describe("Historique : note de suivi supprimée", () => {
  it("affiche la classe et l'auteur, jamais le nom de l'élève (même si une ligne l'avait gardé)", () => {
    const items = buildActivityHistoryItems(admin, data, yearData([{
      id: "n1", schoolId: "school-a", schoolYearId: "year-a", actorId: "admin-a", actorName: "Marie Kanku", actorRole: "school_admin",
      eventType: "pedagogy.orientation_note.deleted", action: "Suppression note de suivi", createdAt: "2026-12-15T09:00:00.000Z",
      details: "Note de suivi : Entretien · Élève : BANZA Exemple Aline",
      metadata: { className: "3ème Scientifique", authorName: "M. Tshala", studentName: "BANZA Exemple Aline" },
    } as AuditLog]), "admin");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Suppression note de suivi", actorName: "Marie Kanku", details: "Note de suivi supprimée · Classe : 3ème Scientifique · Auteur : M. Tshala" });
    expect(JSON.stringify(items)).not.toMatch(/BANZA|Aline/);
    // La recherche ne retrouve pas la ligne par le nom de l'élève.
    expect(filterActivityHistoryItems(items, { query: "banza", type: "all", actorId: "", fromDate: "", toDate: "" } as never)).toHaveLength(0);
  });
});
