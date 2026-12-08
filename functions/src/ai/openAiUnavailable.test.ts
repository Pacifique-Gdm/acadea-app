import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Base en mémoire : juste ce que les deux assistants utilisent. */
const documents = new Map<string, Record<string, unknown>>();
const reference = (path: string) => ({
  path,
  get: async () => ({ exists: documents.has(path), data: () => documents.get(path) }),
  set: async (value: Record<string, unknown>) => { documents.set(path, value); },
});
const database = {
  doc: reference,
  collection: (name: string) => ({ doc: (id: string) => reference(`${name}/${id}`) }),
  runTransaction: async (operation: (transaction: unknown) => Promise<unknown>) => operation({
    get: (target: { get(): unknown }) => target.get(),
    set: (target: { path: string }, value: Record<string, unknown>) => { documents.set(target.path, value); },
    update: (target: { path: string }, patch: Record<string, unknown>) => {
      const next = structuredClone(documents.get(target.path) ?? {}) as Record<string, Record<string, unknown>>;
      for (const [key, value] of Object.entries(patch)) {
        const [parent, child] = key.split(".") as [string, string | undefined];
        if (child) next[parent] = { ...next[parent], [child]: value }; else (next as Record<string, unknown>)[parent] = value;
      }
      documents.set(target.path, next);
    },
  }),
};
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => database, FieldValue: { serverTimestamp: () => "maintenant" } }));
vi.mock("firebase-functions", () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

const { secretaryAiWritingAssistant } = await import("./writingAssistant.js");
const { studyAiAssistant } = await import("./studyAssistant.js");
const { AI_TOTAL_BUDGET_MS, AI_UNAVAILABLE_MESSAGE, DEFAULT_OPENAI_MODEL, openAiAttemptTimeout, openAiModel } = await import("./openAiModel.js");

const idempotencyKey = "00000000-0000-4000-8000-000000000001";
const assistants = [
  { name: "Secrétariat", role: "secretary", callable: secretaryAiWritingAssistant, data: {
    schoolId: "ecole", academicYearId: "annee", idempotencyKey, documentType: "meeting_minutes", documentTypeLabel: "Compte rendu", documentCategory: "rapport",
    action: "reformulate", scope: { mode: "selected_sections", sections: ["decisions"] }, sections: { decisions: "Contrôle hebdomadaire" }, documentContext: {},
    tone: "formal", length: "standard", additionalInstruction: "Style clair", consentConfirmed: true,
  }, answer: { proposedText: "", scope: "selected_sections", sections: { decisions: "Un contrôle aura lieu chaque semaine." }, warnings: [], missingInformation: [] } },
  { name: "Direction des études", role: "study_director", callable: studyAiAssistant, data: {
    schoolId: "ecole", schoolYearId: "annee", idempotencyKey, prompt: "Résume l’horaire", context: { teachers: ["Enseignant A"] },
  }, answer: { intent: "SUMMARIZE_SCHEDULE", explanation: "Résumé.", entityType: "none", entityQuery: "", constraints: [], preferences: [], requiresConfirmation: false, clarificationOptions: [] } },
] as const;
const ask = ({ role, callable, data }: typeof assistants[number]) => {
  documents.set("users/compte", { id: "compte", role, schoolId: "ecole", status: "active" });
  return (callable as unknown as { run(request: unknown): Promise<unknown> }).run({ data, auth: { uid: "compte", token: { role, schoolId: "ecole" } } });
};
const usage = () => (documents.get("schools/ecole")?.aiAssistant as { monthlyUsage: number }).monthlyUsage;
const reply = (status: number, body: unknown) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

beforeEach(() => {
  documents.clear();
  documents.set("schools/ecole", { status: "active", aiAssistant: { enabled: true, monthlyLimit: 15, monthlyUsage: 3, usageMonth: new Date().toISOString().slice(0, 7) } });
  documents.set("schoolYears/annee", { schoolId: "ecole", status: "active" });
  vi.stubEnv("OPENAI_API_KEY", "cle-de-test");
  vi.stubEnv("OPENAI_MODEL", "");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe.each(assistants)("OpenAI indisponible : $name", (assistant) => {
  it.each([
    ["clé refusée", reply(401, { error: { code: "invalid_api_key" } })],
    ["modèle arrêté", reply(404, { error: { code: "model_not_found" } })],
    ["trop de demandes ou crédit épuisé", reply(429, { error: { code: "insufficient_quota" } })],
    ["panne", reply(500, {})],
    ["page d'erreur illisible", reply(502, "<html>")],
    ["réseau coupé", async () => { throw new TypeError("fetch failed"); }],
  ])("%s : message clair et demande non décomptée", async (_case, fetchMock) => {
    vi.stubGlobal("fetch", vi.fn(fetchMock));
    await expect(ask(assistant)).rejects.toMatchObject({ message: AI_UNAVAILABLE_MESSAGE });
    expect(usage()).toBe(3);
    expect(documents.get(`schools/ecole/aiUsageReservations/${idempotencyKey}`)?.status).toBe("released");
  });

  it("aucune réponse : arrêt avant la fin de la fonction, demande non décomptée", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url: string, { signal }: RequestInit) => new Promise((_done, reject) => {
      signal!.addEventListener("abort", () => reject(signal!.reason));
    })));
    const outcome = expect(ask(assistant)).rejects.toMatchObject({ message: AI_UNAVAILABLE_MESSAGE });
    await vi.advanceTimersByTimeAsync(AI_TOTAL_BUDGET_MS);
    await outcome;
    expect(usage()).toBe(3);
  });

  it("réponse reçue : décomptée une fois, avec le nouveau modèle", async () => {
    const fetchMock = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ output_text: JSON.stringify(assistant.answer), usage: { input_tokens: 120, output_tokens: 45 } })));
    vi.stubGlobal("fetch", fetchMock);
    await ask(assistant);
    expect(usage()).toBe(4);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body)).model).toBe(DEFAULT_OPENAI_MODEL);
    const log = [...documents].find(([path]) => path.startsWith("aiUsageLogs/"))?.[1];
    expect(log).toMatchObject({ status: "success", model: DEFAULT_OPENAI_MODEL, inputTokens: 120, outputTokens: 45 });
  });
});

describe("réglages communs", () => {
  it("n'utilise plus le modèle arrêté le 11/12/2026, sauf réglage contraire du serveur", () => {
    expect(openAiModel({})).not.toMatch(/^gpt-5/);
    expect(openAiModel({ OPENAI_MODEL: "autre-modele" })).toBe("autre-modele");
  });

  it("deux essais tiennent dans le temps de la fonction", () => {
    expect(openAiAttemptTimeout(0, 0)).toBe(45_000);
    expect(openAiAttemptTimeout(0, 40_000)).toBe(10_000);
    expect(openAiAttemptTimeout(0, 55_000)).toBe(0);
    expect(AI_TOTAL_BUDGET_MS).toBeLessThan(60_000);
  });
});
