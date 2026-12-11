import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { searchSchoolEntries } from "../../../api/_lib/schoolSearchIndex.js";

// 11/12/2026 : deux écoles du même nom dans la liste du Super admin → la plus récente d'abord (plus d'ordre au hasard).
describe("liste des écoles : même nom, la plus récente d'abord", () => {
  it("recherche du serveur, tri A → Z", () => {
    const entry = (id: string, createdAt: string) => ({ id, name: "École recette locale", acronym: "", status: "active", schoolType: "", createdAt, logoVersion: "", k: "ecole recette locale", o: "ecole recette locale" });
    const result = searchSchoolEntries([entry("zz-ancienne", "2026-12-11T09:00:00.000Z"), entry("aa-nouvelle", "2026-12-11T09:05:00.000Z"), entry("mm-milieu", "2026-12-11T09:02:00.000Z")], { query: "", status: "all", schoolType: "all", sort: "az", page: 0 });
    expect(result.schools.map((row: { id: string }) => row.id)).toEqual(["aa-nouvelle", "mm-milieu", "zz-ancienne"]);
  });
  it("liste de l'écran (sans liste du serveur), tri A → Z", () => {
    expect(readFileSync("src/modules/platform/PlatformModule.tsx", "utf8")).toContain("return a.name.localeCompare(b.name) || activityTimestamp(b.createdAt) - activityTimestamp(a.createdAt) || a.id.localeCompare(b.id);");
  });
});
