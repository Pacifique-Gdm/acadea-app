import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Base en mémoire qui traite les transactions l'une après l'autre, comme Firestore. */
const documents = new Map<string, Record<string, unknown>>();
const reference = (path: string) => ({
  path,
  get: async () => ({ exists: documents.has(path), data: () => documents.get(path) }),
  set: async (value: Record<string, unknown>) => { documents.set(path, value); },
});
let queue: Promise<unknown> = Promise.resolve();
const database = {
  doc: reference,
  collection: (name: string) => ({ doc: (id: string) => reference(`${name}/${id}`) }),
  runTransaction: (operation: (transaction: unknown) => Promise<unknown>) => {
    const next = queue.then(() => operation({
      get: (target: { get(): unknown }) => target.get(),
      set: (target: { path: string }, value: Record<string, unknown>) => { documents.set(target.path, value); },
      update: (target: { path: string }, patch: Record<string, unknown>) => {
        const value = structuredClone(documents.get(target.path) ?? {}) as Record<string, Record<string, unknown>>;
        for (const [key, item] of Object.entries(patch)) {
          const [parent, child] = key.split(".") as [string, string | undefined];
          if (child) value[parent] = { ...value[parent], [child]: item }; else (value as Record<string, unknown>)[parent] = item;
        }
        documents.set(target.path, value);
      },
    }));
    queue = next.catch(() => undefined);
    return next;
  },
};
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => database, FieldValue: { serverTimestamp: () => "maintenant" } }));
vi.mock("firebase-functions", () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

const { secretaryAiWritingAssistant } = await import("./writingAssistant.js");
const { studyAiAssistant } = await import("./studyAssistant.js");
const { AI_BUDGET_REACHED_MESSAGE, AI_MONTHLY_MAX_COST, AI_REQUEST_MAX_COST, createRequestCost, estimateTokens, reserveAiBudget, settleAiBudget } = await import("./aiBudget.js");

const month = new Date().toISOString().slice(0, 7), budgetPath = `_aiBudget/${month}`;
const db = database as unknown as Parameters<typeof reserveAiBudget>[0];
const total = () => documents.get(budgetPath)?.totalMicroUsd;
const usage = () => (documents.get("schools/ecole")?.aiAssistant as { monthlyUsage: number }).monthlyUsage;
const log = () => [...documents].find(([path]) => path.startsWith("aiUsageLogs/"))?.[1];
const idempotencyKey = "00000000-0000-4000-8000-000000000001";
// Personnes inventées.
const secretary = (text = "Tshala Ilunga doit 25 000 FC, tél. 0810 000 000.") => ({ role: "secretary", callable: secretaryAiWritingAssistant, data: {
  schoolId: "ecole", academicYearId: "annee", idempotencyKey, documentType: "meeting_minutes", documentTypeLabel: "Compte rendu", documentCategory: "rapport", action: "reformulate",
  scope: { mode: "selected_sections", sections: ["decisions"] }, sections: { decisions: text }, documentContext: {}, tone: "formal", length: "standard", additionalInstruction: "Style clair", consentConfirmed: true,
  knownNames: { students: ["ILUNGA Tshala"], teachers: [], parents: [] },
} });
const study = { role: "study_director", callable: studyAiAssistant, data: { schoolId: "ecole", schoolYearId: "annee", idempotencyKey, prompt: "mbuyi est absent le lundi", context: { teachers: ["Mbuyi Modèle", "Autre Personne"] } } };
const ask = ({ role, callable, data }: { role: string; callable: unknown; data: object }) => {
  documents.set("users/compte", { id: "compte", role, schoolId: "ecole", status: "active" });
  return (callable as { run(request: unknown): Promise<Record<string, unknown>> }).run({ data, auth: { uid: "compte", token: { role, schoolId: "ecole" } } });
};
const writing = (decisions: string) => ({ proposedText: "", scope: "selected_sections", sections: { decisions }, warnings: [], missingInformation: [] });
const interpretation = { intent: "APPLY_AVAILABILITY_CONSTRAINT", explanation: "[ENSEIGNANT 1] sera libre le lundi.", entityType: "teacher", entityQuery: "[ENSEIGNANT 1]", constraints: [], preferences: [], requiresConfirmation: true, clarificationOptions: [] };
const openAi = (answer: unknown, extra: object = { usage: { input_tokens: 1200, output_tokens: 300 } }) => {
  const mock = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ output_text: JSON.stringify(answer), ...extra })));
  vi.stubGlobal("fetch", mock);
  return mock;
};

beforeEach(() => {
  documents.clear();
  documents.set("schools/ecole", { status: "active", aiAssistant: { enabled: true, monthlyLimit: 15, monthlyUsage: 3, usageMonth: month } });
  documents.set("schoolYears/annee", { schoolId: "ecole", status: "active" });
  vi.stubEnv("OPENAI_API_KEY", "cle-de-test");
  vi.stubEnv("OPENAI_MODEL", "");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("plafond de 5 dollars par mois, toutes écoles", () => {
  it("des demandes simultanées ne dépassent jamais le plafond", async () => {
    documents.set(budgetPath, { totalMicroUsd: AI_MONTHLY_MAX_COST - 3 * AI_REQUEST_MAX_COST - 1 });
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => reserveAiBudget(db)));
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(3);
    expect(total()).toBeLessThanOrEqual(AI_MONTHLY_MAX_COST);
    await settleAiBudget(db, month, 2_700);
    expect(total()).toBe(AI_MONTHLY_MAX_COST - 1 - AI_REQUEST_MAX_COST + 2_700);
  });

  it("repart de zéro le mois suivant", async () => {
    documents.set("_aiBudget/2026-12", { totalMicroUsd: AI_MONTHLY_MAX_COST });
    await expect(reserveAiBudget(db, "2026-12")).rejects.toThrow(AI_BUDGET_REACHED_MESSAGE);
    await expect(reserveAiBudget(db, "2027-01")).resolves.toBe("2027-01");
  });

  it.each([["Secrétariat", secretary()], ["Direction des études", study]])("%s : plafond atteint, rien n'est envoyé ni décompté", async (_name, request) => {
    const fetchMock = openAi({});
    documents.set(budgetPath, { totalMicroUsd: AI_MONTHLY_MAX_COST });
    await expect(ask(request)).rejects.toMatchObject({ code: "resource-exhausted", message: AI_BUDGET_REACHED_MESSAGE });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(usage()).toBe(3);
    expect(total()).toBe(AI_MONTHLY_MAX_COST);
  });
});

describe("coût d'une demande", () => {
  it("compte les jetons réels et cache les noms du début à la fin (Secrétariat)", async () => {
    const fetchMock = openAi(writing("[ÉLÈVE 1] reste redevable de 25 000 FC. Contact : [TÉLÉPHONE]."));
    const result = await ask(secretary());
    const sent = String(fetchMock.mock.calls[0]![1].body);
    expect(sent).not.toMatch(/tshala|ilunga|0810/i);
    expect(sent).toContain("25 000 FC");
    expect(result).toMatchObject({ sections: { decisions: "Tshala Ilunga reste redevable de 25 000 FC. Contact : 0810 000 000." }, warnings: [] });
    expect(total()).toBe(1200 + 300 * 5);
    expect(log()).toMatchObject({ costMicroUsd: 2700, status: "success" });
    expect(JSON.stringify([...documents])).not.toMatch(/tshala/i);
  });

  it("rend le nom complet de l'enseignant (Direction des études)", async () => {
    const fetchMock = openAi(interpretation);
    expect(await ask(study)).toMatchObject({ entityQuery: "Mbuyi Modèle", explanation: "Mbuyi Modèle sera libre le lundi." });
    expect(String(fetchMock.mock.calls[0]![1].body)).not.toMatch(/mbuyi|autre personne/i);
    expect(total()).toBe(2700);
  });

  it("prévient si l'IA oublie un nom ou en invente un", async () => {
    openAi(writing("[ÉLÈVE 9] doit 25 000 FC. [TÉLÉPHONE]"));
    expect((await ask(secretary())).warnings).toMatchObject([{ code: "personal_data_unknown" }, { code: "personal_data_lost", message: "La proposition ne reprend pas : Tshala Ilunga." }]);
  });

  it("deux essais restent dans la même enveloppe", async () => {
    const same = "[ÉLÈVE 1] doit 25 000 FC, tél. [TÉLÉPHONE].";
    const fetchMock = openAi(writing(same), { usage: { input_tokens: 1200, output_tokens: 900 } });
    await expect(ask(secretary())).rejects.toMatchObject({ details: { code: "AI_NO_TRANSFORMATION" } });
    const [first, second] = fetchMock.mock.calls.map((call) => JSON.parse(String(call[1].body)).max_output_tokens as number);
    expect(second! * 5 + 1200 + 5700).toBeLessThanOrEqual(AI_REQUEST_MAX_COST);
    expect(second!).toBeLessThan(first!);
    expect(total()).toBe(2 * 5700);
    expect(usage()).toBe(3);
  });

  it("réponse coupée : message clair, demande rendue, coût compté", async () => {
    openAi({}, { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, usage: { input_tokens: 1200, output_tokens: 2000 } });
    await expect(ask(secretary())).rejects.toMatchObject({ code: "invalid-argument", message: "Le texte dépasse la longueur permise. Choisissez moins de rubriques." });
    expect(usage()).toBe(3);
    expect(total()).toBe(11_200);
  });

  it("Études : réponse égarée coupée, message « Réessayez » et non « trop longue » (essai du 9/12)", async () => {
    openAi({}, { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, usage: { input_tokens: 572, output_tokens: 2808 } });
    await expect(ask(study)).rejects.toMatchObject({ code: "unavailable", message: "L’assistant n’a pas pu terminer sa réponse. Réessayez.", details: { code: "AI_ANSWER_CUT" } });
    expect(total()).toBe(572 + 2808 * 5);
    expect(total()).toBeLessThanOrEqual(AI_REQUEST_MAX_COST);
  });

  it.each([
    ["réponse sans nombre de jetons : réserve gardée", async () => new Response(JSON.stringify({ output_text: JSON.stringify(interpretation) })), AI_REQUEST_MAX_COST],
    ["coupure pendant la demande : réserve gardée", async () => { throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }); }, AI_REQUEST_MAX_COST],
    ["OpenAI introuvable : rien à payer", async () => { throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }); }, 0],
    ["demande refusée par OpenAI : rien à payer", async () => new Response("<html>", { status: 502 }), 0],
  ])("%s", async (_name, fetchMock, expected) => {
    vi.stubGlobal("fetch", vi.fn(fetchMock));
    await ask(study).catch(() => undefined);
    expect(total()).toBe(expected);
  });

  it("refuse un modèle dont le prix est inconnu", async () => {
    vi.stubEnv("OPENAI_MODEL", "modele-inconnu");
    const fetchMock = openAi(interpretation);
    await expect(ask(study)).rejects.toMatchObject({ code: "failed-precondition" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect([usage(), total()]).toEqual([3, 0]);
  });

  it("accepte un texte de 11 000 lettres et refuse avant l'envoi un texte démesuré", () => {
    const body = (letters: number) => ({ instructions: "Consigne administrative précise. ".repeat(160), input: "Le conseil a examiné la situation. ".repeat(letters / 35), text: {} });
    expect(createRequestCost("gpt-6.1-terra", "long").limit(body(11_000), 11_000 * 0.17).max_output_tokens).toBeGreaterThan(1_890);
    expect(() => createRequestCost("gpt-6.1-terra", "long").limit(body(60_000))).toThrow("long");
    expect(estimateTokens("Année 2026-2027, 25 000 FC")).toBe(10);
  });
});
