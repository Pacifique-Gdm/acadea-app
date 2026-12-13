import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { allocationIsActive, allocationStatusLabel } from "./AllocationStatusBadge";

const drawer = readFileSync("src/modules/menu/FeeAllocationDrawer.tsx", "utf8");
const activation = readFileSync("src/modules/menu/FeeAllocationActivation.tsx", "utf8");
const badge = readFileSync("src/modules/menu/AllocationStatusBadge.tsx", "utf8");

describe("1.73.2 : état de la Répartition en étiquette verte ou grise, pour tous les rôles", () => {
  it("nomme chaque état clairement", () => {
    expect(allocationIsActive("ACTIVE")).toBe(true);
    expect(allocationIsActive("PAUSED")).toBe(true);
    expect(allocationIsActive("EN_PREPARATION")).toBe(false);
    expect(allocationIsActive(undefined)).toBe(false);
    expect(allocationStatusLabel(true)).toBe("Répartition active");
    expect(allocationStatusLabel(false)).toBe("Répartition inactive");
    expect(badge).toContain("bg-emerald-100 text-emerald-800");
    expect(badge).toContain("bg-slate-100 text-slate-600");
  });
  it("même étiquette dans le drawer partagé et chez l'Administrateur, sans l'année ni « Active » seul", () => {
    expect(drawer).toContain("<AllocationStatusBadge key={w.school.id} active={allocationIsActive(w.ledger?.status)}");
    expect(activation).toContain("<AllocationStatusBadge active={allocationIsActive(view.status)} />");
    expect(drawer).not.toContain("Année ${");
    expect(activation).not.toContain("'Active' : view.status === 'PAUSED' ? 'Active' : 'En préparation'");
  });
});
