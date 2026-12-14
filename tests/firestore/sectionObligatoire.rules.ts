import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

// 13/12/2026 (décision de Pacifique) : « aucune section » ne veut plus dire « toute l'école ».
// Sans section : aucun élève, aucune demande d'indisponibilité. Avec ses sections : accès exactement inchangé.
let env: RulesTestEnvironment;
const school = "school-a", year = "year-a";
const context = (uid: string, role: string) => env.authenticatedContext(uid, { role, schoolId: school }).firestore();
const seed = (path: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), path), data));
const account = (uid: string, role: string, extra: Record<string, unknown> = {}) => seed(`users/${uid}`, {
  id: uid, role, schoolId: school, status: "active", active: true, ...extra,
});
const read = (uid: string, role: string, path: string) => getDoc(doc(context(uid, role), path));

describe("Section obligatoire — règles", () => {
  beforeAll(async () => {
    env = await initializeTestEnvironment({ projectId: "demo-section-obligatoire", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
  }, 30000);
  beforeEach(async () => {
    await env.clearFirestore();
    await seed(`schools/${school}`, { id: school, status: "active", schoolType: "CTEB et Secondaire", activeSchoolYearId: year });
    await seed("students/cteb", { id: "cteb", schoolId: school, schoolYearId: year, section: "CTEB", nom: "Fictif" });
    await seed("students/secondaire", { id: "secondaire", schoolId: school, schoolYearId: year, section: "Secondaire", nom: "Fictif" });
    await seed("students/sans-section", { id: "sans-section", schoolId: school, schoolYearId: year, nom: "Fictif" });
    await seed("teacherAvailabilityRequests/r", { id: "r", schoolId: school, schoolYearId: year, teacherId: "t", userId: "u", status: "PENDING" });
  });
  afterAll(async () => { await env?.cleanup(); });

  for (const role of ["study_director", "discipline_director"]) {
    describe(role, () => {
      for (const [label, extra] of [["sans sectionIds ni section", {}], ["liste de sections vide", { sectionIds: [] }], ["ancienne section nulle", { section: null }]] as const) {
        it(`sans section (${label}) : ne lit aucun élève`, async () => {
          await account("vide", role, extra);
          for (const student of ["cteb", "secondaire", "sans-section"]) await assertFails(read("vide", role, `students/${student}`));
        });
      }
      it("avec une partie des sections : lit seulement ses sections (inchangé)", async () => {
        await account("partiel", role, { sectionIds: ["Secondaire"] });
        await assertSucceeds(read("partiel", role, "students/secondaire"));
        await assertFails(read("partiel", role, "students/cteb"));
        await assertFails(read("partiel", role, "students/sans-section"));
      });
      it("ancienne section seule : lit sa section (inchangé)", async () => {
        await account("ancien", role, { section: "CTEB" });
        await assertSucceeds(read("ancien", role, "students/cteb"));
        await assertFails(read("ancien", role, "students/secondaire"));
      });
      it("avec toutes les sections de l'école : lit tous les élèves, même sans section (inchangé)", async () => {
        await account("couvre", role, { sectionIds: ["CTEB", "Secondaire"] });
        for (const student of ["cteb", "secondaire", "sans-section"]) await assertSucceeds(read("couvre", role, `students/${student}`));
      });
    });
  }

  describe("demandes d'indisponibilité (Directeur des études)", () => {
    it("sans section : ne lit plus la demande", async () => {
      await account("vide", "study_director");
      await assertFails(read("vide", "study_director", "teacherAvailabilityRequests/r"));
    });
    it("avec ses sections : passe par le serveur, comme avant", async () => {
      await account("couvre", "study_director", { sectionIds: ["CTEB", "Secondaire"] });
      await assertFails(read("couvre", "study_director", "teacherAvailabilityRequests/r"));
    });
  });
});
