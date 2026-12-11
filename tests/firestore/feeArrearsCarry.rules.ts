import { readFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { cert, deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listScopedStudentArrearsBatch } from "../../api/_lib/financialTransactions.js";
import { setFeeArrearsCarry } from "../../api/_lib/feeTypeMutations.js";

// Lot « Arriérés par type de frais » (Pacifique, 10/12/2026) : règles de la base + essai au centime
// avec le vrai serveur et un vrai passage d'année, sur l'émulateur.
let environment: RulesTestEnvironment;
const school = "school-arrears-carry";
const year = "year-arrears-carry";
const admin = () => environment.authenticatedContext("arrears-admin", { role: "school_admin", schoolId: school }).firestore();
const fee = { id: "fee-carry", schoolId: school, schoolYearId: year, name: "Minerval", className: "1ère Primaire", amount: 50000 };

beforeAll(async () => {
  environment = await initializeTestEnvironment({ projectId: "demo-arrears-carry-rules", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "schools", school), { id: school, status: "active", activeSchoolYearId: year });
    await setDoc(doc(db, "schoolYears", year), { id: year, schoolId: school, status: "active" });
    await setDoc(doc(db, "users", "arrears-admin"), { id: "arrears-admin", schoolId: school, role: "school_admin", status: "active" });
    await setDoc(doc(db, "feeTypes", fee.id), fee);
    await setDoc(doc(db, "feeTypeArrearsHistory", "h1"), { schoolId: school, feeTypeId: fee.id, previous: true, carryArrears: false });
  });
}, 30000);
afterAll(async () => environment?.cleanup(), 30000);

describe("interrupteur des arriérés : règles de la base", () => {
  it("l'Administrateur ne change jamais l'interrupteur en écriture directe", async () => {
    const ref = doc(admin(), "feeTypes", fee.id);
    await assertFails(updateDoc(ref, { carryArrears: false }));
    await assertFails(updateDoc(ref, { carryArrears: true }));
    await assertFails(setDoc(ref, { ...fee, carryArrears: false }));
    await assertSucceeds(updateDoc(ref, { amount: 60000 }));
    expect((await getDoc(ref)).data()?.carryArrears).toBeUndefined();
  }, 30000);

  it("un nouveau frais est à Oui (absent ou vrai), jamais créé à Non", async () => {
    await assertSucceeds(setDoc(doc(admin(), "feeTypes", "fee-new-a"), { ...fee, id: "fee-new-a", name: "Frais A" }));
    await assertSucceeds(setDoc(doc(admin(), "feeTypes", "fee-new-b"), { ...fee, id: "fee-new-b", name: "Frais B", carryArrears: true }));
    await assertFails(setDoc(doc(admin(), "feeTypes", "fee-new-c"), { ...fee, id: "fee-new-c", name: "Frais C", carryArrears: false }));
  }, 30000);

  it("l'historique est fermé à tous les comptes (serveur seul)", async () => {
    await assertFails(getDoc(doc(admin(), "feeTypeArrearsHistory", "h1")));
    await assertFails(setDoc(doc(admin(), "feeTypeArrearsHistory", "h2"), { schoolId: school, feeTypeId: fee.id }));
    const superAdmin = environment.authenticatedContext("super", { role: "super_admin" }).firestore();
    await assertFails(getDoc(doc(superAdmin, "feeTypeArrearsHistory", "h1")));
  }, 30000);
});

const projectId = "demo-arrears-carry-money";
const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const app = initializeApp({ projectId, credential: cert({ projectId, clientEmail: `emulator@${projectId}.iam.gserviceaccount.com`, privateKey: key }) }, "arrears-carry-money");
const db = getFirestore(app);
afterAll(async () => { await db.terminate(); await deleteApp(app); });

describe("essai au centime avec le vrai serveur et un passage d'année", () => {
  it("Oui : 50 000 payé 30 000 → 20 000 ; Non : 10 000 payé 0 → 0 ; 20 000 dus sur Non → 0, sur Oui → 20 000", async () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Cet essai exige l'émulateur Firestore local.");
    // Identifiants uniques à chaque exécution : l'émulateur peut garder les données d'un essai précédent.
    const run = Date.now().toString(36);
    const s = `money-school-${run}`, old = `money-2025-${run}`, now = `money-2026-${run}`, caller = { uid: "money-admin", role: "school_admin", schoolId: s, name: "Admin Essai" };
    const batch = db.batch();
    batch.set(db.doc(`schools/${s}`), { status: "active", currency: "CDF", activeSchoolYearId: old });
    batch.set(db.doc(`schoolYears/${old}`), { schoolId: s, status: "active", startsAt: "2025-09-01", name: "2025-2026", currency: "CDF" });
    batch.set(db.doc(`users/money-admin`), { schoolId: s, role: "school_admin", status: "active", name: "Admin Essai" });
    const fees = { "fee-minerval": 50000, "fee-fournitures": 10000, "fee-non-20k": 20000, "fee-oui-20k": 20000 };
    for (const [id, amount] of Object.entries(fees)) batch.set(db.doc(`feeTypes/${id}`), { schoolId: s, schoolYearId: old, name: id, className: "1ère Primaire", amount });
    for (const pupil of ["a", "b"]) batch.set(db.doc(`students/${pupil}-old`), { schoolId: s, schoolYearId: old, matricule: `M-${pupil}`, nom: pupil, className: "1ère Primaire" });
    // Élève a : 30 000 payés sur le minerval, rien sur les fournitures. Élève b : rien payé sur les deux frais de 20 000.
    batch.set(db.doc(`payments/pay-a`), { schoolId: s, schoolYearId: old, studentId: "a-old", feeTypeId: "fee-minerval", amount: 30000 });
    await batch.commit();
    // Pendant l'année active, l'Administrateur tape la phrase pour deux frais.
    for (const feeTypeId of ["fee-fournitures", "fee-non-20k"]) {
      await setFeeArrearsCarry({ db, caller, body: { schoolYearId: old, requestId: `money-${feeTypeId}-${run}`, feeTypeId, carryArrears: false, confirmation: "NE PLUS REPORTER CE FRAIS" } });
    }
    expect((await db.doc("feeTypes/fee-fournitures").get()).data()?.carryArrears).toBe(false);
    // Passage d'année : l'ancienne année est archivée, la nouvelle devient active, les élèves sont repris.
    const pass = db.batch();
    pass.update(db.doc(`schoolYears/${old}`), { status: "archived" });
    pass.set(db.doc(`schoolYears/${now}`), { schoolId: s, status: "active", startsAt: "2026-09-01", name: "2026-2027", currency: "CDF" });
    pass.update(db.doc(`schools/${s}`), { activeSchoolYearId: now });
    for (const pupil of ["a", "b"]) pass.set(db.doc(`students/${pupil}-now`), { schoolId: s, schoolYearId: now, importedFromStudentId: `${pupil}-old`, matricule: `M-${pupil}`, nom: pupil, className: "2ème Primaire", status: "ACTIVE" });
    await pass.commit();
    const result = await listScopedStudentArrearsBatch({ db, studentIds: ["a-now", "b-now"], schoolIds: [s], includeDetails: true });
    expect(result.totals["a-now"]).toEqual({ USD: 0, CDF: 40000 });
    expect(result.details["a-now"].map((d: { feeTypeId: string; remaining: number }) => [d.feeTypeId, d.remaining]).sort())
      .toEqual([["fee-minerval", 20000], ["fee-oui-20k", 20000]]);
    expect(result.totals["b-now"]).toEqual({ USD: 0, CDF: 70000 });
    expect(result.details["b-now"].some((d: { feeTypeId: string }) => ["fee-fournitures", "fee-non-20k"].includes(d.feeTypeId))).toBe(false);
    // L'année archivée est verrouillée : l'interrupteur ne bouge plus, les arriérés non plus.
    await expect(setFeeArrearsCarry({ db, caller, body: { schoolYearId: old, requestId: `money-after-archive-${run}`, feeTypeId: "fee-minerval", carryArrears: false, confirmation: "NE PLUS REPORTER CE FRAIS" } }))
      .rejects.toMatchObject({ status: 409 });
    expect((await listScopedStudentArrearsBatch({ db, studentIds: ["a-now"], schoolIds: [s] })).totals["a-now"]).toEqual({ USD: 0, CDF: 40000 });
  }, 60000);
});
