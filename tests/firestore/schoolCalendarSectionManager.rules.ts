import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc, Timestamp, writeBatch } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Calendrier par section (R4). 17/12/2026 (décision de Pacifique) : plus de « responsable désigné » (R6).
// SEULE la Direction des études de la section règle le calendrier de la section : le Directeur des études
// ET le Préfet d'études, même si un ancien responsable est encore enregistré dans sectionSettingsManagers.
let environment: RulesTestEnvironment;
const roles: Record<string, { role: string; schoolId: string }> = {
  secretary: { role: "secretary", schoolId: "school-a" }, cashier: { role: "cashier", schoolId: "school-a" },
  teacher: { role: "teacher", schoolId: "school-a" }, parent: { role: "parent", schoolId: "school-a" },
  admin: { role: "school_admin", schoolId: "school-a" }, discipline: { role: "discipline_director", schoolId: "school-a" },
  otherSchool: { role: "study_director", schoolId: "school-b" },
};
const database = (uid: string) => environment.authenticatedContext(uid, roles[uid] ?? { role: "study_director", schoolId: "school-a" }).firestore();
const day = (value: string) => Timestamp.fromDate(new Date(`${value}T00:00:00Z`));
const event = (id: string, extra: Record<string, unknown> = {}) => ({
  id, schoolId: "school-a", schoolYearId: "year-a", title: "Congé", kind: "holiday", startsAt: day("2026-10-14"), endsAt: day("2026-10-14"), origin: "local", ...extra,
});
const baseMetadata = { schoolId: "school-a", schoolYearId: "year-a", status: "validated", updatedAt: "v1", updatedBy: "seed" };
const seed = (path: string, data: Record<string, unknown>) => environment.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

function save(uid: string, metadata: Record<string, unknown>, events: Record<string, unknown>[] = [], deletes: string[] = []) {
  const db = database(uid);
  const batch = writeBatch(db);
  batch.set(doc(db, "schoolCalendars/year-a"), { ...metadata, updatedBy: uid });
  for (const item of events) batch.set(doc(db, "schoolCalendars/year-a/events", String(item.id)), item);
  for (const id of deletes) batch.delete(doc(db, "schoolCalendars/year-a/events", id));
  return batch.commit();
}

beforeAll(async () => { environment = await initializeTestEnvironment({ projectId: "demo-school-calendar-manager", firestore: { rules: readFileSync("firestore.rules", "utf8") } }); }, 60000);
beforeEach(async () => {
  await environment.clearFirestore();
  await seed("schools/school-a", { status: "active", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  await seed("schoolYears/year-a", { schoolId: "school-a", status: "active" });
  const director = { schoolId: "school-a", role: "study_director", status: "active", active: true };
  await seed("users/all", director);
  await seed("users/everything", { ...director, sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  await seed("users/prefect", { ...director, studyFunction: "prefect_of_studies", sectionIds: ["Secondaire"] });
  await seed("users/director", { ...director, sectionIds: ["Secondaire"] });
  await seed("users/both", { ...director, sectionIds: ["CTEB", "Secondaire"] });
  await seed("users/invalid", { ...director, sectionIds: ["Lycée"] });
  await seed("users/invalidLegacy", { ...director, section: "Lycée" });
  await seed("users/primary", { ...director, studyFunction: "primary_director", sectionIds: ["Primaire"] });
  await seed("users/ctebDirector", { ...director, sectionIds: ["CTEB"] });
  await seed("users/secretary", { schoolId: "school-a", role: "secretary", status: "active", active: true });
  await seed("users/cashier", { schoolId: "school-a", role: "cashier", status: "active", active: true });
  await seed("users/teacher", { schoolId: "school-a", role: "teacher", status: "active", active: true, sectionIds: ["Secondaire"] });
  await seed("users/parent", { schoolId: "school-a", role: "parent", status: "active", active: true });
  await seed("users/admin", { schoolId: "school-a", role: "school_admin", status: "active", active: true });
  await seed("users/discipline", { schoolId: "school-a", role: "discipline_director", status: "active", active: true, sectionIds: ["Secondaire"] });
  await seed("users/otherSchool", { ...director, schoolId: "school-b", sectionIds: ["Secondaire"] });
  await seed("schoolCalendars/year-a", baseMetadata);
  await seed("schoolCalendars/year-a/events/ecole", event("ecole"));
  await seed("schoolCalendars/year-a/events/secondaire", event("secondaire", { sectionIds: ["Secondaire"] }));
  await seed("schoolCalendars/year-a/events/cteb", event("cteb", { sectionIds: ["CTEB"] }));
  await seed("sectionSettingsManagers/school-a", { schoolId: "school-a", managers: { Secondaire: { userId: "prefect", updatedAt: "t", updatedBy: "admin" } } });
});
afterAll(async () => environment?.cleanup(), 30000);

describe("calendrier : seule la Direction des études de la section le règle (plus de responsable désigné)", () => {
  it("le Préfet d'études ET le Directeur des études règlent tous les deux le calendrier de la section, malgré un ancien responsable enregistré", async () => {
    // Ancien responsable enregistré : le Préfet. Le Directeur n'est plus bloqué.
    await assertSucceeds(save("director", { ...baseMetadata, updatedAt: "v2", sectionStatus: { Secondaire: "draft" } }, [event("secondaire", { title: "Corrigé", sectionIds: ["Secondaire"] }), event("nouveau", { sectionIds: ["Secondaire"] })]));
    await assertSucceeds(save("prefect", { ...baseMetadata, updatedAt: "v3", sectionStatus: { Secondaire: "validated" } }, [event("nouveau2", { sectionIds: ["Secondaire"] })], ["nouveau"]));
    await assertSucceeds(save("director", { ...baseMetadata, updatedAt: "v4" }, [], ["secondaire"]));
    // Ancien responsable = le Directeur : le Préfet n'est pas bloqué non plus.
    await seed("sectionSettingsManagers/school-a", { schoolId: "school-a", managers: { Secondaire: { userId: "director" }, CTEB: { userId: "ctebDirector" } } });
    await assertSucceeds(save("prefect", { ...baseMetadata, updatedAt: "v5", sectionStatus: { Secondaire: "draft" } }, [event("nouveau3", { sectionIds: ["Secondaire"] })]));
    await assertSucceeds(save("both", { ...baseMetadata, updatedAt: "v6", sectionStatus: { CTEB: "draft", Secondaire: "draft" } }, [event("mixte", { sectionIds: ["CTEB", "Secondaire"] })]));
  });

  it("seul dans la section : il règle tout, avec ou sans ancienne fiche", async () => {
    await assertSucceeds(save("ctebDirector", { ...baseMetadata, updatedAt: "v2", sectionStatus: { CTEB: "validated" } }, [event("cteb", { title: "x", sectionIds: ["CTEB"] })]));
    await environment.withSecurityRulesDisabled(async (context) => {
      const batch = writeBatch(context.firestore());
      batch.delete(doc(context.firestore(), "sectionSettingsManagers/school-a"));
      await batch.commit();
    });
    await assertSucceeds(save("ctebDirector", { ...baseMetadata, updatedAt: "v3", sectionStatus: { CTEB: "draft" } }, [], ["cteb"]));
  });

  it("jamais une autre section : ni événement, ni suppression, ni statut", async () => {
    await assertFails(save("prefect", { ...baseMetadata, updatedAt: "v2" }, [event("cteb", { title: "x", sectionIds: ["CTEB"] })]));
    await assertFails(save("prefect", { ...baseMetadata, updatedAt: "v2" }, [event("mixte", { sectionIds: ["CTEB", "Secondaire"] })]));
    await assertFails(save("prefect", { ...baseMetadata, updatedAt: "v2" }, [], ["cteb"]));
    await assertFails(save("prefect", { ...baseMetadata, updatedAt: "v2", sectionStatus: { CTEB: "validated" } }));
    await assertFails(save("primary", { ...baseMetadata, updatedAt: "v2" }, [event("secondaire", { title: "x", sectionIds: ["Secondaire"] })]));
    await assertFails(save("primary", { ...baseMetadata, updatedAt: "v2", sectionStatus: { Secondaire: "draft" } }));
    // Ni un événement de toute l'école.
    await assertFails(save("director", { ...baseMetadata, updatedAt: "v2" }, [event("ecole", { title: "x" })]));
    await assertFails(save("director", { ...baseMetadata, status: "draft", updatedAt: "v2" }));
  });

  it("Secrétaire, Caissier, enseignant, parent, administrateur, discipline et autre école : refusés", async () => {
    for (const uid of ["secretary", "cashier", "teacher", "parent", "admin", "discipline", "otherSchool"]) {
      await assertFails(save(uid, { ...baseMetadata, updatedAt: "v2", sectionStatus: { Secondaire: "draft" } }, [event("secondaire", { title: "x", sectionIds: ["Secondaire"] })]));
      await assertFails(save(uid, { ...baseMetadata, updatedAt: "v2" }, [event("nouveau", { sectionIds: ["Secondaire"] })]));
      await assertFails(save(uid, { ...baseMetadata, updatedAt: "v2" }, [], ["secondaire"]));
      await assertFails(save(uid, { ...baseMetadata, status: "draft", updatedAt: "v2", updatedScope: "school" }));
    }
  });

  it("les comptes « toute l'école » gardent leurs droits", async () => {
    await assertSucceeds(save("all", { ...baseMetadata, status: "draft", updatedAt: "v2" }, [event("secondaire", { title: "x", sectionIds: ["Secondaire"] })], ["ecole"]));
    await assertSucceeds(save("everything", { ...baseMetadata, updatedAt: "v3", updatedScope: "school" }, [event("secondaire", { title: "y", sectionIds: ["Secondaire"] }), event("ecole2")]));
  });

  it("un compte aux sections invalides est refusé", async () => {
    for (const uid of ["invalid", "invalidLegacy"]) {
      await assertFails(save(uid, { ...baseMetadata, status: "draft", updatedAt: "v2" }));
      await assertFails(save(uid, { ...baseMetadata, updatedAt: "v2" }, [event("ecole", { title: "x" })]));
      await assertFails(save(uid, { ...baseMetadata, updatedAt: "v2", updatedScope: "school" }, [event("ecole", { title: "x" })]));
      await assertFails(save(uid, { ...baseMetadata, updatedAt: "v2" }, [event("nouveau", { sectionIds: ["Secondaire"] })]));
    }
  });

  it("rien n'est effacé ni réécrit dans sectionSettingsManagers par l'application", async () => {
    const before = await environment.withSecurityRulesDisabled(async (context) => (await getDoc(doc(context.firestore(), "sectionSettingsManagers/school-a"))).data());
    await assertSucceeds(save("director", { ...baseMetadata, updatedAt: "v2", sectionStatus: { Secondaire: "draft" } }, [event("nouveau", { sectionIds: ["Secondaire"] })]));
    for (const uid of ["director", "prefect", "admin", "all"]) {
      await assertFails(deleteDoc(doc(database(uid), "sectionSettingsManagers/school-a")));
      await assertFails(setDoc(doc(database(uid), "sectionSettingsManagers/school-a"), { schoolId: "school-a", managers: {} }));
    }
    const after = await environment.withSecurityRulesDisabled(async (context) => (await getDoc(doc(context.firestore(), "sectionSettingsManagers/school-a"))).data());
    expect(after).toEqual(before);
  });
});
