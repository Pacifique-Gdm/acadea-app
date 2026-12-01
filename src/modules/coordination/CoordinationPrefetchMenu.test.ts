// Lot « lectures du Dashboard », solution 5 : « Répartition des frais » n'est plus préparée
// à l'ouverture du Dashboard, seulement après l'ouverture du Menu (même préparation ensuite).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("solution 5 : préparation de la Répartition des frais", () => {
  const portal = readFileSync("src/modules/coordination/CoordinationPortal.tsx", "utf8");

  it("le portail ne prépare rien tant que le Menu n'a pas été ouvert", () => {
    expect(portal).toContain('const menuOpened = visitedTabs.includes("menu");');
    expect(portal).toContain("usePrefetchAllocation(user, menuOpened ? activeSchools");
    expect(portal.match(/usePrefetchAllocation\(/g)).toHaveLength(1);
  });

  it("une liste d'écoles vide ne lance aucune préparation", () => {
    const store = readFileSync("src/services/feeAllocationStore.ts", "utf8");
    expect(store).toContain("if (!schoolIds.length || !allocationUsedOnThisDevice(userId)) return;");
  });
});
