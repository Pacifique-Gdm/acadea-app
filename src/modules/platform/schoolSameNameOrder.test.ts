import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 11/12/2026 : deux écoles du même nom dans la liste du Super admin → la plus récente d'abord (plus d'ordre au hasard).
// La partie « recherche du serveur » est vérifiée dans api/_lib/schoolSameNameOrder.test.js.
describe("liste des écoles : même nom, la plus récente d'abord", () => {
  it("liste de l'écran (sans liste du serveur), tri A → Z", () => {
    expect(readFileSync("src/modules/platform/PlatformModule.tsx", "utf8")).toContain("return a.name.localeCompare(b.name) || activityTimestamp(b.createdAt) - activityTimestamp(a.createdAt) || a.id.localeCompare(b.id);");
  });
});
