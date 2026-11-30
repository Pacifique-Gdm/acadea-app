// « Modèle ECP » (30/11/2026) — nombre d'écoles par section pour l'écran du Coordinateur (« Maternelle 1 (6) », « vos 19 écoles »).
import { describe, expect, it } from "vitest";
import { coordinationSchoolFacts, readAllocationEditorState } from "./coordinationAllocationTemplate.js";

const caller = { uid: "coord-1", role: "coordination_admin", coordinationId: "coord-a", profile: { name: "Coordinateur fictif" } };

function fakeDb(records) {
  let reads = 0;
  return {
    reads: () => reads,
    doc: (path) => ({ path, get: async () => { reads += 1; return { exists: path in records, data: () => structuredClone(records[path]) }; } }),
    collection: (name) => ({ where: (field, _, value) => ({ get: async () => ({
      docs: Object.entries(records).filter(([path, data]) => path.startsWith(`${name}/`) && data[field] === value).map(([, data]) => ({ data: () => data })) }) }) }),
  };
}
const link = (id) => ({ [`coordinationSchools/coord-a__${id}`]: { coordinationId: "coord-a", schoolId: id, active: true } });
const records = {
  ...link("s1"), ...link("s2"), ...link("s3"), ...link("s4"),
  "schools/s1": { status: "active", currency: "CDF", schoolType: "Mixte" },
  "schools/s2": { status: "active", currency: "CDF", educationLevels: ["Maternelle", "Primaire"] },
  "schools/s3": { status: "active", currency: "CDF", educationLevels: ["CTEB", "Humanités"] },
  // Une école en cours de suppression n'est pas comptée.
  "schools/s4": { status: "deleting", currency: "CDF", educationLevels: ["Maternelle"] },
};

describe("modèle ECP : nombre d'écoles par section", () => {
  it("compte les écoles et les écoles de chaque section, sans lecture en plus", async () => {
    const db = fakeDb(records);
    const facts = await coordinationSchoolFacts(db, "coord-a", { counts: true });
    expect(facts.schoolCount).toBe(3);
    expect(facts.sectionSchools).toEqual({ Maternelle: 2, Primaire: 2, CTEB: 2, Secondaire: 2 });
    // Une lecture par école, comme pour les monnaies.
    expect(db.reads()).toBe(4);
  });
  it("sans la demande, la réponse garde exactement sa forme d'avant", async () => {
    const facts = await coordinationSchoolFacts(fakeDb(records), "coord-a");
    expect("schoolCount" in facts || "sectionSchools" in facts).toBe(false);
  });
  it("l'écran reçoit les nombres ; les anciens appels ne les reçoivent pas", async () => {
    const screen = await readAllocationEditorState({ db: fakeDb(records), caller, withSchools: true });
    expect(screen.schools.schoolCount).toBe(3);
    expect(screen.schools.sectionSchools.CTEB).toBe(2);
    expect("schools" in await readAllocationEditorState({ db: fakeDb(records), caller })).toBe(false);
  });
});
