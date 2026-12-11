import { describe, expect, it } from "vitest";
import { searchSchoolEntries } from "./schoolSearchIndex.js";

// 11/12/2026 : deux écoles du même nom → la plus récente d'abord (plus d'ordre au hasard des identifiants).
describe("recherche des écoles : même nom, la plus récente d'abord", () => {
  it("tri A → Z", () => {
    const entry = (id, createdAt) => ({ id, name: "École recette locale", acronym: "", status: "active", schoolType: "", createdAt, logoVersion: "", k: "ecole recette locale", o: "ecole recette locale" });
    const result = searchSchoolEntries([entry("zz-ancienne", "2026-12-11T09:00:00.000Z"), entry("aa-nouvelle", "2026-12-11T09:05:00.000Z"), entry("mm-milieu", "2026-12-11T09:02:00.000Z")], { query: "", status: "all", schoolType: "all", sort: "az", page: 0 });
    expect(result.schools.map((row) => row.id)).toEqual(["aa-nouvelle", "mm-milieu", "zz-ancienne"]);
  });
});
