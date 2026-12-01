import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FeeType, Payment, School, Student } from "../../types";
import { groupCoordinationFinancialsByCurrency } from "../../utils/coordinationFinancialsByCurrency";
import { coordinationMenuFinancialInputs } from "./coordinationMenuFinancials";

const menu = readFileSync(new URL("./CoordinationMenu.tsx", import.meta.url), "utf8");

const HIER = "2026-11-30";
const AUJOURDHUI = "2026-12-01";
const school: School = { id: "ecole-a", name: "École A", address: "", phone: "", email: "", currency: "USD", activeSchoolYearId: "annee-a", status: "active", subscriptionPlan: "Standard", subscriptionAmount: 0 };
const student: Student = { id: "eleve-a", schoolId: "ecole-a", schoolYearId: "annee-a", matricule: "A1", nom: "A", postnom: "", prenom: "", sexe: "F", birthDate: "2015-01-01", address: "", phone: "", className: "2ème Primaire", status: "ACTIVE" };
const fee: FeeType = { id: "frais-a", schoolId: "ecole-a", schoolYearId: "annee-a", name: "Minerval", amount: 100 };
const payment = (id: string, amount: number, paidAt: string): Payment => ({ id, schoolId: "ecole-a", schoolYearId: "annee-a", studentId: "eleve-a", feeTypeId: "frais-a", amount, currency: "USD", paidAt, cashierName: "Caissier" });
const payments = [payment("hier", 30.25, HIER), payment("aujourdhui", 20.5, AUJOURDHUI)];
const base = { schools: [school], students: [student], feeTypes: [fee], payments, expenses: [], cashInflows: [] };

describe("Types de frais de la Coordination : le Payé compte toute l'année active", () => {
  it("compte le paiement d'hier ET celui d'aujourd'hui dans Types de frais", () => {
    const [group] = groupCoordinationFinancialsByCurrency(coordinationMenuFinancialInputs(base).input);
    expect(group.feeProgressRows).toEqual([{ name: "Minerval", official: 100, reduction: 0, expected: 100, paid: 50.75, remaining: 49.25, rate: 51 }]);
  });

  it("le Rapport financier réglé sur aujourd'hui ne compte que le paiement du jour", () => {
    const [group] = groupCoordinationFinancialsByCurrency(coordinationMenuFinancialInputs({ ...base, from: AUJOURDHUI, to: AUJOURDHUI }).input);
    expect(group.paid).toBe(20.5);
    expect(group.payments.map((item) => item.id)).toEqual(["aujourdhui"]);
  });

  it("le menu calcule Types de frais sans les dates du Rapport financier", () => {
    const feeCall = menu.match(/const feeYearInputs = coordinationMenuFinancialInputs\(\{[^}]*\}\);/)?.[0] ?? "";
    expect(feeCall).not.toBe("");
    expect(feeCall).not.toContain("from");
    expect(feeCall).not.toContain(" to");
    expect(menu).toContain("const feeGroups = groupCoordinationFinancialsByCurrency(feeYearInputs.input);");
    expect(menu).toMatch(/const financeInputs = coordinationMenuFinancialInputs\(\{[^}]*from, to \}\);/);
  });

  it("le PDF « fees » reprend exactement les chiffres de l'écran", () => {
    expect(menu).toContain('if (drawer === "fees") return <>{feeGroups.map(');
    expect(menu).toContain('const sections = kind === "fees" ? feeGroups.map(');
    expect(menu).not.toContain('drawer === "fees") return <>{financialGroups.map(');
    expect(menu).not.toContain('kind === "fees" ? financialGroups.map(');
  });
});
