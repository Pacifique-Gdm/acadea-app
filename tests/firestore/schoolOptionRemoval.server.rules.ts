// Décision du 13/12/2026 : une option ne disparaît jamais par écriture directe ; le retrait passe par le serveur,
// qui refuse tant que des élèves actifs la suivent. L'ajout et les autres réglages de l'école restent permis.
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { deleteField, doc, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OPTION_IN_USE_MESSAGE, removeSchoolOption } from "../../api/_lib/schoolOptionRemoval.js";

const projectId = `demo-option-removal-${randomUUID().slice(0, 8)}`;
const schoolId = "school-a";
let environment: RulesTestEnvironment;
const app = initializeApp({ projectId }, "school-option-removal-emulator-tests");
const adminDb = getFirestore(app);

const client = (uid: string, role: string) => environment.authenticatedContext(uid, { role, schoolId }).firestore();
const schoolRef = (uid: string, role: string) => doc(client(uid, role), "schools", schoolId);
const seed = (path: string, data: Record<string, unknown>) => environment.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
const options = async () => (await adminDb.doc(`schools/${schoolId}`).get()).data()?.schoolOptions;
const confirmation = "SUPPRIMER CETTE OPTION";

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST?.match(/^(127\.0\.0\.1|localhost):\d+$/)) throw new Error("Émulateur Firestore local requis.");
  environment = await initializeTestEnvironment({ projectId, firestore: { rules: readFileSync("firestore.rules", "utf8") } });
}, 30000);

beforeEach(async () => {
  await environment.clearFirestore();
  await seed("users/admin-a", { id: "admin-a", role: "school_admin", schoolId, status: "active" });
  await seed("users/secretary-a", { id: "secretary-a", role: "secretary", schoolId, status: "active" });
  await seed(`schools/${schoolId}`, { id: schoolId, schoolId, name: "École A", motto: "", address: "", phone: "", email: "", status: "active", activeSchoolYearId: "year-a", logoUrl: "ancien-logo", schoolOptions: ["Sciences", "Commerciale et Gestion", "Coupe et Couture"] });
  await seed("students/actif", { schoolId, schoolYearId: "year-a", option: "Commerciale et Gestion", status: "ACTIVE" });
  await seed("students/archive", { schoolId, schoolYearId: "year-a", option: "Coupe et Couture", status: "ARCHIVED", archivedAt: "2026-07-01" });
});

afterAll(async () => {
  await environment?.cleanup();
  await deleteApp(app);
}, 30000);

describe("retrait d'une option : seulement par le serveur", () => {
  it("permet toujours l'ajout d'une option (Administrateur et Secrétaire)", async () => {
    await assertSucceeds(updateDoc(schoolRef("admin-a", "school_admin"), { schoolOptions: ["Sciences", "Commerciale et Gestion", "Coupe et Couture", "Pédagogie"] }));
    await assertSucceeds(updateDoc(schoolRef("secretary-a", "secretary"), { schoolOptions: ["Sciences", "Commerciale et Gestion", "Coupe et Couture", "Pédagogie", "Électricité"] }));
  });

  it("refuse le retrait direct, même d'une option non utilisée", async () => {
    await assertFails(updateDoc(schoolRef("admin-a", "school_admin"), { schoolOptions: ["Sciences", "Commerciale et Gestion"] }));
    await assertFails(updateDoc(schoolRef("secretary-a", "secretary"), { schoolOptions: ["Sciences", "Commerciale et Gestion"] }));
    // Un retrait caché dans une sauvegarde des paramètres est refusé aussi.
    await assertFails(updateDoc(schoolRef("admin-a", "school_admin"), { name: "École A", schoolOptions: ["Sciences"] }));
    expect(await options()).toEqual(["Sciences", "Commerciale et Gestion", "Coupe et Couture"]);
  });

  it("ne bloque aucun autre réglage de l'école (nom, devise, adresse, logo…)", async () => {
    const ref = schoolRef("admin-a", "school_admin");
    await assertSucceeds(updateDoc(ref, { name: "École A bis", motto: "Savoir", address: "Kinshasa", phone: "000", email: "ecole@example.invalid", acronym: "EA" }));
    await assertSucceeds(updateDoc(ref, { logoUrl: deleteField(), logoVersion: "v2" }));
    // Même écriture que la sauvegarde de l'écran : la liste des options est réécrite à l'identique.
    await assertSucceeds(updateDoc(ref, { name: "École A ter", schoolOptions: ["Sciences", "Commerciale et Gestion", "Coupe et Couture"], logoVersion: "v3" }));
  });

  it("le serveur retire une option que plus aucun élève actif ne suit (un élève archivé ne bloque pas)", async () => {
    const result = await removeSchoolOption({ db: adminDb, caller: { uid: "admin-a", role: "school_admin", schoolId }, body: { schoolId, option: "Coupe et Couture", confirmation } });
    expect(result).toMatchObject({ status: "removed", schoolOptions: ["Sciences", "Commerciale et Gestion"] });
    expect(await options()).toEqual(["Sciences", "Commerciale et Gestion"]);
  });

  it("le serveur refuse une option encore utilisée, avec le message, sans rien écrire", async () => {
    await expect(removeSchoolOption({ db: adminDb, caller: { uid: "secretary-a", role: "secretary", schoolId }, body: { schoolId, option: "commerciale  et gestion", confirmation } }))
      .rejects.toMatchObject({ code: "option-in-use", message: OPTION_IN_USE_MESSAGE });
    expect(OPTION_IN_USE_MESSAGE).toBe("Cette option est encore utilisée par des élèves. Placez d'abord ses élèves dans une autre classe.");
    expect(await options()).toEqual(["Sciences", "Commerciale et Gestion", "Coupe et Couture"]);
  });
});
