import { describe, expect, it } from "vitest";
import { executeFinancialOperation } from "./financialTransactions.js";
import { manageSocialSupport } from "./socialSupport.js";
import { supportAmount, supportBalance, supportReductionCeiling, supportCeilingMessage } from "./socialSupportMath.js";
import type { FeeType, Payment, Student } from "../../src/types";

describe("montants exacts des prises en charge", () => {
  for (const value of [0, 100, 300])
    it(`accepte le fixe ${value}`, () =>
      expect(supportAmount("fixed", value, 30000)).toBe(value * 100));
  for (const value of [-1, 301, NaN, 1.001, "10"])
    it(`refuse le fixe ${value}`, () =>
      expect(() => supportAmount("fixed", value as number, 30000)).toThrow());
  for (const value of [0, 25, 50, 100])
    it(`accepte ${value}%`, () =>
      expect(supportAmount("percent", value, 30000)).toBe(value * 300));
  for (const value of [-1, 101, 12.5, 33.3, NaN])
    it(`refuse le pourcentage ${value}`, () =>
      expect(() => supportAmount("percent", value, 30000)).toThrow());
  it("arrondit les centimes et applique le pourcentage au reliquat", () => {
    expect(supportAmount("percent", 25, 20000)).toBe(5000);
    expect(supportAmount("percent", 50, 1)).toBe(1);
  });
  it("exonère seulement le plafond restant", () =>
    expect(supportAmount("full", 0, 20000)).toBe(20000));
});

function fixture() {
  const values = new Map<string, Record<string, unknown>>([
    [
      "schools/s",
      { activeSchoolYearId: "y", status: "active", currency: "USD" },
    ],
    [
      "schoolYears/y",
      {
        schoolId: "s",
        status: "active",
        endsAt: "2099-06-30",
        currency: "USD",
      },
    ],
    ["users/a", { schoolId: "s", role: "school_admin", name: "Admin" }],
    ["users/c", { schoolId: "s", role: "cashier", name: "Caissier" }],
    ["users/sec", { schoolId: "s", role: "secretary", name: "Secrétaire" }],
    [
      "students/p",
      {
        id: "p",
        schoolId: "s",
        schoolYearId: "y",
        className: "1",
        status: "ACTIVE",
        nom: "Test",
        matricule: "A",
      },
    ],
    [
      "feeTypes/f",
      {
        id: "f",
        schoolId: "s",
        schoolYearId: "y",
        className: "1",
        name: "Minerval",
        amount: 300,
      },
    ],
    [
      "feeTypes/g",
      {
        id: "g",
        schoolId: "s",
        schoolYearId: "y",
        className: "1",
        name: "Examen",
        amount: 80,
      },
    ],
  ]);
  type Ref = { path?: string; name?: string; filters?: [string, unknown][] };
  const snapshot = (path: string) => ({
    id: path.split("/")[1],
    exists: values.has(path),
    data: () => values.get(path),
  });
  const query = (
    name: string,
    filters: [string, unknown][] = [],
  ): Ref & {
    get: () => Promise<{docs: ReturnType<typeof snapshot>[]}>;
    where: (
      key: string,
      op: string,
      value: unknown,
    ) => ReturnType<typeof query>;
  } => ({
    name,
    filters,
    get: async()=>({docs:[...values].filter(([path,value])=>path.startsWith(`${name}/`)&&filters.every(([key,wanted])=>value[key]===wanted)).map(([path])=>snapshot(path))}),
    where: (key, _op, value) => query(name, [...filters, [key, value]]),
  });
  const db = {
    doc: (path: string) => ({ path }),
    collection: (name: string) => query(name),
    runTransaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      const writes: Array<() => void> = [];
      let writing = false;
      const result = await callback({
        get: async (ref: Ref) => {
          if (writing) throw Error("Read after write");
          return ref.path
            ? snapshot(ref.path)
            : {
                docs: [...values]
                  .filter(
                    ([path, value]) =>
                      path.startsWith(`${ref.name}/`) &&
                      ref.filters!.every(
                        ([key, wanted]) => value[key] === wanted,
                      ),
                  )
                  .map(([path]) => snapshot(path)),
              };
        },
        create: (ref: Ref, value: Record<string, unknown>) => {
          writing = true;
          if (values.has(ref.path!)) throw Error("Already exists");
          writes.push(() => {
            values.set(ref.path!, value);
          });
        },
        set: (ref: Ref, value: Record<string, unknown>) => {
          writing = true;
          writes.push(() => {
            values.set(ref.path!, value);
          });
        },
        update: (ref: Ref, value: Record<string, unknown>) => {
          writing = true;
          writes.push(() => {
            values.set(ref.path!, { ...values.get(ref.path!), ...value });
          });
        },
      });
      writes.forEach((write) => write());
      return result;
    },
  };
  const caller = { uid: "a", schoolId: "s", role: "school_admin" };
  const body = {
    action: "save-social-support",
    clientRequestId: "request-0000001",
    studentId: "p",
    schoolYearId: "y",
    nature: "fixed",
    reason: "social",
    observation: "",
    lines: [{ feeTypeId: "f", value: 100 }],
  };
  return { values, db, caller, body };
}
async function save(
  f: ReturnType<typeof fixture>,
  overrides: Record<string, unknown> = {},
) {
  return (await manageSocialSupport({
    db: f.db,
    caller: f.caller,
    body: { ...f.body, ...overrides },
  })) as {
    decision: {
      id: string;
      version: number;
      history: unknown[];
      lines: Record<
        string,
        { reductionMinor: number; commitmentMinor: number }
      >;
    };
  };
}

function seedLegacyThirdParty(f: ReturnType<typeof fixture>, name = "Organisme local") {
  const decision = { id: "legacy-support", schoolId: "s", schoolYearId: "y", studentId: "p", status: "active", version: 1,
    reason: "third-party", thirdPartyName: name, history: [], lines: { f: { feeName: "Minerval", officialMinor: 30000, value: 100, reductionMinor: 0, commitmentMinor: 10000 } } };
  f.values.set(`socialSupportDecisions/${decision.id}`, decision);
  f.values.set("students/p", { ...f.values.get("students/p"), financialSupport: { [decision.id]: { id: decision.id, schoolYearId: "y", lines: decision.lines } } });
  return decision;
}

describe("décisions financières atomiques", () => {
  it("réduit le net partagé sans créer de paiement ni changer le catalogue", async () => {
    const f = fixture();
    await save(f);
    const student = f.values.get("students/p") as unknown as Student,
      fee = f.values.get("feeTypes/f") as unknown as FeeType;
    expect(supportBalance(student, fee)).toMatchObject({
      official: 300,
      reduction: 100,
      net: 200,
      paid: 0,
      remaining: 200,
    });
    expect(
      supportBalance(student, f.values.get("feeTypes/g") as unknown as FeeType)
        .net,
    ).toBe(80);
    expect(
      [...f.values.keys()].filter((k) => k.startsWith("payments/")),
    ).toHaveLength(0);
    expect(f.values.get("feeTypes/f")?.amount).toBe(300);
  });
  it("applique des montants distincts par frais et conserve les encaissements", async () => {
    const f = fixture();
    f.values.set("payments/pay", {
      id: "pay",
      studentId: "p",
      schoolId: "s",
      schoolYearId: "y",
      feeTypeId: "f",
      amount: 50,
    });
    const original = JSON.stringify(f.values.get("payments/pay"));
    await save(f, {
      lines: [
        { feeTypeId: "f", value: 100 },
        { feeTypeId: "g", value: 40 },
      ],
    });
    const student = f.values.get("students/p") as unknown as Student;
    expect(
      supportBalance(
        student,
        f.values.get("feeTypes/f") as unknown as FeeType,
        [f.values.get("payments/pay") as unknown as Payment],
      ).remaining,
    ).toBe(150);
    expect(
      supportBalance(student, f.values.get("feeTypes/g") as unknown as FeeType)
        .net,
    ).toBe(40);
    expect(JSON.stringify(f.values.get("payments/pay"))).toBe(original);
  });
  it("distingue promesse, recette et débiteurs sans doubler la créance", async () => {
    const f = fixture(), decision = seedLegacyThirdParty(f, "Association");
    const student = f.values.get("students/p") as unknown as Student,
      fee = f.values.get("feeTypes/f") as unknown as FeeType;
    expect(supportBalance(student, fee)).toMatchObject({
      net: 300,
      paid: 0,
      commitment: 100,
      studentRemaining: 200,
      thirdRemaining: 100,
    });
    const payment = {
      studentId: "p",
      schoolYearId: "y",
      feeTypeId: "f",
      amount: 30,
      supportDecisionId: decision.id,
    } as Payment;
    expect(supportBalance(student, fee, [payment])).toMatchObject({
      remaining: 270,
      studentRemaining: 200,
      thirdRemaining: 70,
      thirdPaid: 30,
    });
  });
  it("refuse les doubles réductions excessives et les requêtes divergentes", async () => {
    const f = fixture();
    await save(f);
    await expect(
      save(f, {
        clientRequestId: "request-0000002",
        lines: [{ feeTypeId: "f", value: 250 }],
      }),
    ).rejects.toThrow();
    await expect(
      save(f, { lines: [{ feeTypeId: "f", value: 90 }] }),
    ).rejects.toThrow();
  });
  it("rejoue une requête sans doubler la décision et conserve les versions", async () => {
    const f = fixture();
    const first = await save(f),
      again = await save(f);
    expect(again).toEqual(first);
    const updated = await save(f, {
      clientRequestId: "request-0000002",
      decisionId: first.decision.id,
      expectedVersion: 1,
      confirmation: "JE CONFIRME LA MODIFICATION",
      lines: [{ feeTypeId: "f", value: 150 }],
    });
    expect(updated.decision.version).toBe(2);
    expect(updated.decision.history).toHaveLength(2);
    await expect(
      save(f, {
        clientRequestId: "request-0000003",
        decisionId: first.decision.id,
        expectedVersion: 1,
        confirmation: "JE CONFIRME LA MODIFICATION",
      }),
    ).rejects.toThrow("changé");
  });
  it.each([undefined, "", "JE CONFIRME", "je confirme la modification"])("refuse une modification sans confirmation exacte (%s), sans écriture", async (confirmation) => {
    const f = fixture();
    const first = await save(f);
    const before = JSON.stringify([...f.values.entries()]);
    await expect(save(f, {
      clientRequestId: "request-confirmation-002",
      decisionId: first.decision.id,
      expectedVersion: 1,
      confirmation,
      lines: [{ feeTypeId: "f", value: 150 }],
    })).rejects.toThrow("JE CONFIRME LA MODIFICATION");
    expect(JSON.stringify([...f.values.entries()])).toBe(before);
  });
  it("refuse explicitement le changement de bénéficiaire d'une décision existante sans aucune écriture", async () => {
    const f = fixture();
    const first = await save(f);
    const before = JSON.stringify([...f.values.entries()]);
    await expect(save(f, {
      clientRequestId: "request-beneficiary-002",
      decisionId: first.decision.id,
      expectedVersion: 1,
      confirmation: "JE CONFIRME LA MODIFICATION",
      studentId: "another-student",
      lines: [{ feeTypeId: "f", value: 150 }],
    })).rejects.toThrow("Le bénéficiaire d'une décision sociale ne peut pas être modifié.");
    expect(JSON.stringify([...f.values.entries()])).toBe(before);
  });
  it("annule sans effacer et restaure le net", async () => {
    const f = fixture(),
      first = await save(f);
    await save(f, {
      action: "cancel-social-support",
      clientRequestId: "request-0000002",
      decisionId: first.decision.id,
      expectedVersion: 1,
    });
    expect(
      f.values.get(`socialSupportDecisions/${first.decision.id}`)?.status,
    ).toBe("cancelled");
    expect(
      supportBalance(
        f.values.get("students/p") as unknown as Student,
        f.values.get("feeTypes/f") as unknown as FeeType,
      ).net,
    ).toBe(300);
  });
  for (const changes of [
    { reason: "" },
    { reason: "personnel" },
    { reason: "third-party" },
    { lines: [] },
    {
      lines: [
        { feeTypeId: "f", value: 1 },
        { feeTypeId: "f", value: 2 },
      ],
    },
  ])
    it(`refuse un formulaire incomplet ${JSON.stringify(changes)}`, async () => {
      const f = fixture();
      await expect(save(f, changes)).rejects.toThrow();
      expect(f.values.get("students/p")?.financialSupport).toBeUndefined();
    });
  for (const [path, patch] of [
    ["students/p", { schoolId: "other" }],
    ["feeTypes/f", { schoolId: "other" }],
    ["feeTypes/f", { className: "other" }],
    ["schoolYears/y", { endsAt: "" }],
    ["schoolYears/y", { status: "archived" }],
    ["schoolYears/y", { endsAt: "2000-01-01" }],
  ] as const)
    it(`bloque le contexte invalide ${path} ${JSON.stringify(patch)}`, async () => {
      const f = fixture();
      f.values.set(path, { ...f.values.get(path), ...patch });
      await expect(save(f)).rejects.toThrow();
    });
  it("refuse le coordinateur en écriture avant toute lecture", async () => {
    const f = fixture();
    await expect(
      manageSocialSupport({
        db: {},
        caller: { ...f.caller, role: "coordination_admin" },
        body: f.body,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("lot 26c : le Caissier et la Secrétaire consultent seulement ; le serveur refuse qu'ils accordent une réduction", async () => {
    for (const [uid, role] of [["c", "cashier"], ["sec", "secretary"]] as const) {
      const f = fixture();
      await expect(manageSocialSupport({ db: f.db, caller: { uid, role, schoolId: "s" }, body: f.body })).rejects.toMatchObject({ status: 403 });
      expect(f.values.get("students/p")?.financialSupport).toBeFalsy();
      expect([...f.values.keys()].some((key) => key.startsWith("socialSupportDecisions/"))).toBe(false);
      await expect(manageSocialSupport({ db: f.db, caller: { uid, role, schoolId: "s" }, body: { action: "list-social-support" } })).resolves.toMatchObject({ decisions: [] });
    }
  });
  it("fournit aux rôles de gestion uniquement les noms de personnel nécessaires", async () => {
    const f = fixture();
    f.values.set("users/a", { ...f.values.get("users/a"), email: "prive@example.invalid" });
    f.values.set("users/foreign", { role: "teacher", schoolId: "other", name: "Hors école" });
    f.values.set("personnelProfiles/service", { schoolId: "s", kind: "service", name: "Service", jobTitle: "Entretien", phone: "private-phone-value" });
    const result = await manageSocialSupport({ db: f.db, caller: { uid: "c", role: "cashier", schoolId: "s" }, body: { action: "list-social-support-personnel" } });
    expect(result.personnel).toContainEqual({ id: "a", name: "Admin", role: "school_admin" });
    expect(result.personnel).toContainEqual({ id: "service", name: "Service", kind: "service", jobTitle: "Entretien" });
    expect(JSON.stringify(result)).not.toContain("prive@example.invalid");
    expect(JSON.stringify(result)).not.toContain("private-phone-value");
    expect(JSON.stringify(result)).not.toContain("Hors école");
  });
  it("lot 26c : le motif « tiers » n'existe plus ; un paiement passe par la caisse normale sans dossier social", async () => {
    const f = fixture();
    await expect(save(f, { reason: "third-party", thirdPartyName: "Association" })).rejects.toThrow("Sélectionner un motif");
    const receipt = await executeFinancialOperation({ db: f.db, caller: { uid: "c", role: "cashier", schoolId: "s" }, body: {
      action: "create-payment", schoolYearId: "y", studentId: "p", feeTypeId: "f", amount: 30,
      note: "Payé par Association", clientRequestId: "ordinary-third-payment-001",
    } });
    expect(receipt.payment).toMatchObject({ amount: 30, note: "Payé par Association" });
    expect(receipt.payment.receiptNumber).toMatch(/^REC-/);
    expect(supportBalance(f.values.get("students/p") as unknown as Student, f.values.get("feeTypes/f") as unknown as FeeType,
      [receipt.payment as Payment])).toMatchObject({ paid: 30, remaining: 270, commitment: 0 });
    expect([...f.values.keys()].some((key) => key.startsWith("socialSupportDecisions/"))).toBe(false);
  });
  it("bloque le trop-perçu sans altérer le reçu", async () => {
    const f = fixture();
    f.values.set("payments/pay", {
      studentId: "p",
      schoolYearId: "y",
      schoolId: "s",
      feeTypeId: "f",
      amount: 250,
    });
    await expect(save(f)).rejects.toThrow("Réduction non autorisée");
    expect(f.values.get("payments/pay")?.amount).toBe(250);
  });
});

describe("encaissement par le service financier existant", () => {
  it("lot 26c : un paiement « par un tiers » est refusé ; un paiement ordinaire va jusqu'au reste dû, même avec un ancien engagement", async () => {
    const f = fixture();
    const decision = seedLegacyThirdParty(f);
    const cashier = { uid: "c", schoolId: "s", role: "cashier" as const };
    const body = { action: "create-payment", schoolYearId: "y", studentId: "p", feeTypeId: "f", amount: 30, clientRequestId: "payment-request-001" };
    await expect(executeFinancialOperation({ db: f.db, caller: cashier, body: { ...body, supportDecisionId: decision.id } })).rejects.toThrow("n'existe plus");
    const result = (await executeFinancialOperation({ db: f.db, caller: cashier, body })) as { payment: Payment & { receiptNumber: string } };
    expect(result.payment).toMatchObject({ amount: 30 });
    expect(result.payment).not.toHaveProperty("supportDecisionId");
    expect(result.payment.receiptNumber).toMatch(/^REC-/);
    const payments = [...f.values].filter(([key]) => key.startsWith("payments/")).map(([, value]) => value as unknown as Payment);
    // Le total dû ne change pas (tarif − réduction) ; le reste dû = dû − payé.
    expect(supportBalance(f.values.get("students/p") as unknown as Student, f.values.get("feeTypes/f") as unknown as FeeType, payments)).toMatchObject({ paid: 30, remaining: 270 });
    await expect(executeFinancialOperation({ db: f.db, caller: cashier, body: { ...body, amount: 271, clientRequestId: "payment-request-002" } })).rejects.toThrow("dépasse");
    expect(await executeFinancialOperation({ db: f.db, caller: cashier, body: { ...body, amount: 270, clientRequestId: "payment-request-003" } })).toMatchObject({ payment: { amount: 270 } });
  });
  it("applique la réduction dans le contrôle serveur des paiements", async () => {
    const f = fixture();
    await save(f);
    await expect(
      executeFinancialOperation({
        db: f.db,
        caller: { uid: "c", schoolId: "s", role: "cashier" },
        body: {
          action: "create-payment",
          schoolYearId: "y",
          studentId: "p",
          feeTypeId: "f",
          amount: 201,
          clientRequestId: "payment-request-001",
        },
      }),
    ).rejects.toThrow("dépasse");
  });
});

describe('cycle de vie annuel',()=>{
 it('trace l’expiration sans supprimer les réductions historiques ni les reconduire',async()=>{
  const f=fixture();const {decision}=await save(f);
  f.values.set('schoolYears/y',{...f.values.get('schoolYears/y'),status:'archived'});
  await manageSocialSupport({db:f.db,caller:f.caller,body:{action:'list-social-support'}});
  const stored=f.values.get(`socialSupportDecisions/${decision.id}`)!;
  expect(stored.status).toBe('expired');expect((stored.history as {action:string}[]).at(-1)?.action).toBe('expire');
  const pupil=f.values.get('students/p') as unknown as Student,fee=f.values.get('feeTypes/f') as unknown as FeeType;
  expect(supportBalance(pupil,fee).net).toBe(200);
  expect(supportBalance({...pupil,schoolYearId:'new-year'},{...fee,schoolYearId:'new-year'}).net).toBe(300);
 });
 it('trace un changement officiel de clôture',async()=>{
  const f=fixture();const {decision}=await save(f);f.values.set('schoolYears/y',{...f.values.get('schoolYears/y'),endsAt:'2099-07-01'});
  await manageSocialSupport({db:f.db,caller:f.caller,body:{action:'list-social-support'}});
  const stored=f.values.get(`socialSupportDecisions/${decision.id}`)!;expect(stored.validUntil).toBe('2099-07-01');expect((stored.history as {action:string}[]).at(-1)?.action).toBe('validity-update');
 });
 it('vérifie le personnel dans le même établissement',async()=>{
  const f=fixture();f.values.set('users/staff',{schoolId:'other',role:'teacher'});
  await expect(save(f,{reason:'personnel',personnelId:'staff'})).rejects.toThrow('Personnel invalide');
  f.values.set('users/staff',{schoolId:'s',role:'teacher'});
  await expect(save(f,{reason:'personnel',personnelId:'staff'})).resolves.toHaveProperty('decision');
 });
});

describe('plafond automatique précis',()=>{
 it('montre le plafond après réductions et paiements',async()=>{
  const f=fixture();f.values.set('payments/pay',{schoolId:'s',schoolYearId:'y',studentId:'p',feeTypeId:'f',amount:50});await save(f);
  const b=supportBalance(f.values.get('students/p') as unknown as Student,f.values.get('feeTypes/f') as unknown as FeeType,[f.values.get('payments/pay') as unknown as Payment]);
  expect(b).toMatchObject({official:300,reduction:100,net:200,paid:50,remaining:150});
  expect(supportReductionCeiling(b)).toBe(15000);
  expect(supportCeilingMessage(15000,'USD')).toBe('Réduction non autorisée. Le montant demandé dépasse le plafond applicable à ce frais. Le montant maximal pouvant être accordé est de 150.00 USD, compte tenu des réductions et des paiements déjà enregistrés. Veuillez ajuster le montant pour poursuivre.');
  await expect(save(f,{clientRequestId:'request-0000002',lines:[{feeTypeId:'f',value:151}]})).rejects.toThrow('150.00 USD');
  await expect(save(f,{clientRequestId:'request-0000003',nature:'percent',lines:[{feeTypeId:'f',value:100}]})).rejects.toThrow('150.00 USD');
  await expect(save(f,{clientRequestId:'request-0000004',nature:'full',lines:[{feeTypeId:'f',value:100}]})).rejects.toThrow('150.00 USD');
  await expect(save(f,{clientRequestId:'request-0000005',lines:[{feeTypeId:'f',value:150}]})).resolves.toHaveProperty('decision');
 });
});

describe("répercussion automatique dans le calcul financier commun", () => {
  it("recalcule la créance affichée après chaque décision et chaque encaissement", async () => {
    const f = fixture();
    const fee = f.values.get("feeTypes/f") as unknown as FeeType;
    const original = () => supportBalance(f.values.get("students/p") as unknown as Student, fee,
      [...f.values].filter(([key]) => key.startsWith("payments/")).map(([,value]) => value as unknown as Payment));
    expect(original()).toMatchObject({official:300,reduction:0,paid:0,net:300,remaining:300});
    await save(f, {lines:[{feeTypeId:'f',value:100}]});
    expect(original()).toMatchObject({official:300,reduction:100,paid:0,net:200,remaining:200});
    f.values.set('payments/receipt',{id:'receipt',schoolId:'s',schoolYearId:'y',studentId:'p',feeTypeId:'f',amount:75,receiptNumber:'REC-2098-0001'});
    expect(original()).toMatchObject({official:300,reduction:100,paid:75,net:200,remaining:125});
    expect(supportReductionCeiling(original())).toBe(12500);
    await save(f,{clientRequestId:'request-0000006',lines:[{feeTypeId:'f',value:125}]});
    expect(original()).toMatchObject({official:300,reduction:225,paid:75,net:75,remaining:0,credit:0});
    expect(f.values.get('feeTypes/f')?.amount).toBe(300);
    expect(f.values.get('payments/receipt')?.amount).toBe(75);
  });
});

it('ne place aucun motif, observation ou nom du tiers dans la projection financière visible au Caissier',async()=>{
 const f=fixture();seedLegacyThirdParty(f,'Organisme privé');
 const projection=JSON.stringify(f.values.get('students/p')?.financialSupport);
 expect(projection).not.toContain('Situation sociale confidentielle');
 expect(projection).not.toContain('Organisme privé');
 expect(projection).not.toContain('third-party');
});

// 30/11/2026 (accord de l'utilisateur) : responsable, motif écrit, « Indiquer le responsable ».
describe("responsable et motif écrit des prises en charge", () => {
  const responsible = (f: ReturnType<typeof fixture>, overrides: Record<string, unknown>) =>
    manageSocialSupport({ db: f.db, caller: f.caller, body: { action: "set-social-support-responsible", clientRequestId: "responsible-00001", ...overrides } }) as Promise<{ decision: Record<string, unknown> & { version: number; history: Array<{ action: string }> } }>;
  function money(f: ReturnType<typeof fixture>, decisionId: string) {
    const student = f.values.get("students/p") as unknown as Student;
    const payments = [...f.values].filter(([path]) => path.startsWith("payments/")).map(([, value]) => value) as unknown as Payment[];
    return {
      lines: JSON.stringify(f.values.get(`socialSupportDecisions/${decisionId}`)?.lines),
      projection: JSON.stringify(student.financialSupport),
      balances: ["f", "g"].map((id) => supportBalance(student, f.values.get(`feeTypes/${id}`) as unknown as FeeType, payments)),
      payments: JSON.stringify(payments),
      fees: JSON.stringify([f.values.get("feeTypes/f"), f.values.get("feeTypes/g")]),
    };
  }

  it("« Indiquer le responsable » n'écrit que le nom : montants identiques au centime avant/après", async () => {
    const f = fixture();
    const { decision } = await save(f, { nature: "percent", lines: [{ feeTypeId: "f", value: 33 }, { feeTypeId: "g", value: 50 }] });
    // Un paiement arrivé après la décision : un recalcul changerait le plafond ; ici, rien ne doit bouger.
    f.values.set("payments/later", { id: "later", schoolId: "s", schoolYearId: "y", studentId: "p", feeTypeId: "f", amount: 150.5 });
    const before = money(f, decision.id);
    expect(before.balances[0]).toMatchObject({ official: 300, reduction: 99, paid: 150.5, remaining: 50.5 });
    const { decision: after } = await responsible(f, { decisionId: decision.id, expectedVersion: decision.version, responsibleName: "  Paroisse Saint-Joseph  " });
    expect(after.responsibleName).toBe("Paroisse Saint-Joseph");
    expect(after.version).toBe(decision.version + 1);
    expect(after.history.at(-1)?.action).toBe("responsible");
    expect(money(f, decision.id)).toEqual(before);
    expect(f.values.get(`socialSupportDecisions/${decision.id}`)?.nature).toBe("percent");
  });

  it("une ancienne décision sans responsable ni nature garde ses montants au centime", async () => {
    const f = fixture();
    const legacy = { id: "legacy-matata", schoolId: "s", schoolYearId: "y", studentId: "p", status: "active", version: 3, reason: "social", history: [],
      lines: { f: { feeName: "Minerval", officialMinor: 30000, value: 100, reductionMinor: 12345, commitmentMinor: 0 } } };
    f.values.set(`socialSupportDecisions/${legacy.id}`, legacy);
    f.values.set("students/p", { ...f.values.get("students/p"), financialSupport: { [legacy.id]: { id: legacy.id, schoolYearId: "y", lines: legacy.lines } } });
    const before = money(f, legacy.id);
    expect(before.balances[0]).toMatchObject({ reduction: 123.45, remaining: 176.55 });
    await responsible(f, { decisionId: legacy.id, expectedVersion: 3, responsibleName: "ONG Espoir" });
    expect(money(f, legacy.id)).toEqual(before);
    const stored = f.values.get(`socialSupportDecisions/${legacy.id}`)!;
    expect(stored).toMatchObject({ responsibleName: "ONG Espoir", version: 4, reason: "social" });
    expect(stored.nature).toBeUndefined();
  });

  it("refuse sans rien écrire : nom vide, version dépassée, Caissier, décision d'une autre école ; rejoue sans doublon", async () => {
    const f = fixture();
    const { decision } = await save(f);
    const snapshot = () => JSON.stringify([...f.values]);
    const start = snapshot();
    await expect(responsible(f, { decisionId: decision.id, expectedVersion: decision.version, responsibleName: "   " })).rejects.toThrow("Indiquez le responsable");
    await expect(responsible(f, { decisionId: decision.id, expectedVersion: decision.version, responsibleName: "x".repeat(161) })).rejects.toThrow("Indiquez le responsable");
    await expect(responsible(f, { decisionId: decision.id, expectedVersion: decision.version + 5, responsibleName: "Paroisse" })).rejects.toThrow("La décision a changé");
    await expect(manageSocialSupport({ db: f.db, caller: { uid: "c", schoolId: "s", role: "cashier" }, body: { action: "set-social-support-responsible", clientRequestId: "responsible-00002", decisionId: decision.id, expectedVersion: decision.version, responsibleName: "Paroisse" } })).rejects.toThrow("Seul l'Administrateur");
    f.values.set("socialSupportDecisions/foreign", { schoolId: "other", version: 1, lines: {} });
    const withForeign = snapshot();
    await expect(responsible(f, { decisionId: "foreign", expectedVersion: 1, responsibleName: "Paroisse" })).rejects.toThrow("Décision inaccessible");
    expect(snapshot()).toBe(withForeign);
    f.values.delete("socialSupportDecisions/foreign");
    expect(snapshot()).toBe(start);
    const first = await responsible(f, { decisionId: decision.id, expectedVersion: decision.version, responsibleName: "Paroisse" });
    const replay = await responsible(f, { decisionId: decision.id, expectedVersion: decision.version, responsibleName: "Paroisse" });
    expect(replay.decision.version).toBe(first.decision.version);
    expect(f.values.get(`socialSupportDecisions/${decision.id}`)?.version).toBe(decision.version + 1);
  });

  it("enregistre le responsable et le motif écrit ; « Autre motif » sans texte est refusé sans écriture", async () => {
    const f = fixture();
    await expect(save(f, { reason: "other", responsibleName: "Paroisse" })).rejects.toThrow("Précisez le motif");
    await expect(save(f, { reason: "other", otherReasonText: "   ", responsibleName: "Paroisse" })).rejects.toThrow("Précisez le motif");
    expect(f.values.get("students/p")?.financialSupport).toBeUndefined();
    const { decision } = await save(f, { reason: "other", otherReasonText: " Enfant orphelin ", responsibleName: " Paroisse " });
    expect(decision).toMatchObject({ reason: "other", otherReasonText: "Enfant orphelin", responsibleName: "Paroisse" });
    const social = await save(fixture(), { responsibleName: "Tante" });
    expect((social.decision as unknown as { otherReasonText?: string }).otherReasonText).toBeUndefined();
  });

  it("une modification sans responsable garde celui déjà enregistré", async () => {
    const f = fixture();
    const { decision } = await save(f, { responsibleName: "Paroisse" });
    const { decision: updated } = await save(f, { clientRequestId: "request-0000002", decisionId: decision.id, expectedVersion: decision.version, confirmation: "JE CONFIRME LA MODIFICATION", lines: [{ feeTypeId: "f", value: 90 }] });
    expect((updated as unknown as { responsibleName?: string }).responsibleName).toBe("Paroisse");
  });
});
