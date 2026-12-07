// 7/12/2026 (oui de Pacifique) : une ligne d'historique sans action ne bloque plus jamais la page.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AuditTimeline } from "../components/platform/AuditTimeline";
import { mergeSchoolHistory } from "../modules/platform/schoolDrawerCache";
import type { AppData, AppUser, AuditLog } from "../types";
import { auditActionLabel, buildActivityHistoryItems } from "./activityHistory";
import { isSessionAuditAction } from "./audit";

const broken: [string, unknown][] = [["absente", undefined], ["nulle", null], ["vide", ""], ["faite d'espaces", "   "], ["nombre", 75000], ["objet", { montant: 75000 }], ["liste", ["Paiement"]]];
const row = (action: unknown, extra: Record<string, unknown> = {}) => ({ id: "ligne", schoolId: "ecole", schoolYearId: "annee", actorId: "admin", actorName: "Auteur", createdAt: "2026-12-01T10:00:00.000Z", ...(action === undefined ? {} : { action }), ...extra }) as unknown as AuditLog;
const admin = { id: "admin", role: "school_admin", name: "Admin", schoolId: "ecole" } as AppUser;
const data = { users: [admin], schools: [], schoolYears: [], students: [], parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [] } as unknown as AppData;

describe("ligne d'historique sans action : la page s'ouvre", () => {
  for (const [name, action] of broken) it(`action ${name}`, () => {
    expect(isSessionAuditAction(action)).toBe(false);
    expect(auditActionLabel(row(action))).toBe("Activité enregistrée");
    // Historique de l'école (administrateur).
    expect(buildActivityHistoryItems(admin, data, { ...data, auditLogs: [row(action)] }, "admin").map((item) => item.title)).toEqual(["Activité enregistrée"]);
    // Historique du tiroir (Super admin) : ligne de la session, puis affichage.
    const logs = mergeSchoolHistory([row(action)], [], "ecole", "annee");
    expect(logs).toHaveLength(1);
    const html = renderToStaticMarkup(createElement(AuditTimeline, { logs }));
    expect(html).toContain("Activité enregistrée");
    expect(html).not.toContain("75000");
  });

  it("les connexions restent cachées et les actions normales ne changent pas", () => {
    for (const action of ["Connexion de l'administrateur", "Déconnexion", "LOGIN"]) expect(isSessionAuditAction(action)).toBe(true);
    expect(isSessionAuditAction("Création élève")).toBe(false);
    expect(auditActionLabel(row("Création élève"))).toBe("Création élève");
  });
});
