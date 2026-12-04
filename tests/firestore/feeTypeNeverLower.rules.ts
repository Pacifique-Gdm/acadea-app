import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Lot « Frais jamais baissés » (oui de Pacifique, 1/12/2026) : pas de baisse directe,
// suppression seulement par le serveur, hausse toujours possible.
let environment: RulesTestEnvironment;
const school = "school-never-lower";
const year = "year-never-lower";
const admin = () => environment.authenticatedContext("never-lower-admin", { role: "school_admin", schoolId: school }).firestore();
const fee = { id: "fee-nl", schoolId: school, schoolYearId: year, name: "Minerval", className: "6ème Primaire", amount: 100 };

beforeAll(async () => {
  environment = await initializeTestEnvironment({ projectId: "demo-fee-never-lower", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "schools", school), { id: school, status: "active", activeSchoolYearId: year });
    await setDoc(doc(db, "schoolYears", year), { id: year, schoolId: school, status: "active" });
    await setDoc(doc(db, "users", "never-lower-admin"), { id: "never-lower-admin", schoolId: school, role: "school_admin", status: "active" });
  });
}, 30000);
beforeEach(async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "feeTypes", fee.id), fee);
    await setDoc(doc(context.firestore(), "feeTypes", "fee-no-amount"), { ...fee, id: "fee-no-amount", amount: null });
  });
});
afterAll(async () => environment?.cleanup(), 30000);

describe("frais jamais baissés : règles de la base", () => {
  it("refuse une baisse directe, même d'un centime, et la suppression du montant", async () => {
    const ref = doc(admin(), "feeTypes", fee.id);
    await assertFails(updateDoc(ref, { amount: 50 }));
    await assertFails(updateDoc(ref, { amount: 99.99 }));
    await assertFails(updateDoc(ref, { amount: "200" }));
    await assertFails(setDoc(ref, { ...fee, amount: 10 }));
    expect((await getDoc(ref)).data()?.amount).toBe(100);
  });

  it("accepte une hausse directe, le même montant et le changement de nom", async () => {
    const ref = doc(admin(), "feeTypes", fee.id);
    await assertSucceeds(updateDoc(ref, { amount: 150 }));
    await assertSucceeds(updateDoc(ref, { amount: 150, name: "Minerval annuel" }));
    await assertSucceeds(updateDoc(doc(admin(), "feeTypes", "fee-no-amount"), { amount: 80 }));
  });

  it("refuse la suppression directe et le changement de classe direct (passage par le serveur)", async () => {
    const ref = doc(admin(), "feeTypes", fee.id);
    await assertFails(deleteDoc(ref));
    await assertFails(updateDoc(ref, { className: "5ème Primaire" }));
    await assertFails(updateDoc(ref, { classOptionKey: "6ème Primaire::option::Sciences" }));
    expect((await getDoc(ref)).exists()).toBe(true);
  });

  it("garde la création d'un nouveau frais au montant voulu", async () => {
    await assertSucceeds(setDoc(doc(admin(), "feeTypes", "fee-new-nl"), { ...fee, id: "fee-new-nl", amount: 50 }));
  });
});
