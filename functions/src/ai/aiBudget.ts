import { HttpsError } from "firebase-functions/v2/https";
import { AI_UNAVAILABLE_MESSAGE } from "./openAiModel.js";
import { utcUsageMonth, type AiUsageDatabase } from "./schoolAiUsage.js";

/**
 * Plafond de dépense OpenAI, toutes écoles et les deux assistants ensemble (accord du 8/12/2026).
 * Montants en millionièmes de dollar : 15 000 = 1,5 centime ; 5 000 000 = 5 dollars.
 * Chaque demande réserve son maximum avant l'appel, puis la réserve est remplacée par le coût réel :
 * même avec plusieurs demandes en même temps, le total ne dépasse jamais le plafond.
 */
export const AI_REQUEST_MAX_COST = 15_000;
export const AI_MONTHLY_MAX_COST = 5_000_000;
export const AI_BUDGET_REACHED_MESSAGE = "L’assistant a atteint sa limite de dépense du mois. Il reviendra le mois prochain.";

/** Prix par jeton. Un modèle absent d'ici est refusé : son coût ne pourrait pas être limité. */
const MODEL_PRICES: Record<string, { input: number; output: number }> = { "gpt-6.1-terra": { input: 1, output: 5 } };
const MIN_OUTPUT_TOKENS = 300;
// Pannes où rien n'est parti vers OpenAI : rien à payer.
const NOT_SENT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);

const budgetPath = (month: string) => `_aiBudget/${month}`;
const amount = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

export async function reserveAiBudget(db: AiUsageDatabase, month = utcUsageMonth()) {
  const reference = db.doc(budgetPath(month));
  await db.runTransaction(async (transaction) => {
    const current = (await transaction.get(reference)).data() ?? {};
    const total = amount(current.totalMicroUsd) + AI_REQUEST_MAX_COST;
    if (total > AI_MONTHLY_MAX_COST) throw new HttpsError("resource-exhausted", AI_BUDGET_REACHED_MESSAGE, { code: "AI_BUDGET_REACHED" });
    transaction.set(reference, { month, totalMicroUsd: total, requests: amount(current.requests) + 1, updatedAt: new Date().toISOString() });
  });
  return month;
}

export async function settleAiBudget(db: AiUsageDatabase, month: string, cost: number) {
  const reference = db.doc(budgetPath(month));
  await db.runTransaction(async (transaction) => {
    const current = (await transaction.get(reference)).data() ?? {};
    transaction.set(reference, { month, totalMicroUsd: Math.max(0, amount(current.totalMicroUsd) - AI_REQUEST_MAX_COST + cost), requests: amount(current.requests), updatedAt: new Date().toISOString() });
  });
}

/** Volontairement un peu haute : environ 25 % au-dessus des mesures du 8/12/2026. */
export function estimateTokens(text: string) {
  return (text.match(/\p{L}+|\p{N}{1,3}|[^\s\p{L}\p{N}]/gu) ?? []).reduce((total, part) => total + (/^\p{L}/u.test(part) ? Math.ceil(part.length / 6) : 1), 0);
}

/** Réponse arrêtée par la limite de 1,5 centime alors que la demande était courte (l'IA s'est égarée). */
export const AI_ANSWER_CUT_MESSAGE = "L’assistant n’a pas pu terminer sa réponse. Réessayez.";

/**
 * Suit le coût d'une demande, second essai compris.
 * `cutMessage` : message quand la réponse est coupée par la limite ; par défaut le même que `tooLongMessage`.
 */
export function createRequestCost(model: string, tooLongMessage: string, cutMessage?: string) {
  const price = Object.hasOwn(MODEL_PRICES, model) ? MODEL_PRICES[model] : undefined;
  let spent = 0, waiting = false;
  return {
    /** Ajoute à l'envoi la longueur de réponse que la demande peut encore payer. */
    limit<T extends { instructions: string; input: string; text: unknown }>(body: T, expectedOutputTokens = 0) {
      if (!price) throw new HttpsError("failed-precondition", AI_UNAVAILABLE_MESSAGE, { code: "AI_MODEL_WITHOUT_PRICE" });
      const sent = estimateTokens(body.instructions) + estimateTokens(body.input) + estimateTokens(JSON.stringify(body.text));
      const maxOutputTokens = Math.floor((AI_REQUEST_MAX_COST - spent - sent * price.input) / price.output);
      if (maxOutputTokens < Math.max(MIN_OUTPUT_TOKENS, expectedOutputTokens)) throw new HttpsError("invalid-argument", tooLongMessage, { code: "AI_TEXT_TOO_LONG" });
      waiting = true;
      return { ...body, max_output_tokens: maxOutputTokens };
    },
    /** OpenAI ne facture pas une demande refusée, ni une demande jamais partie. */
    refused() { waiting = false; },
    failed(error: unknown) { if (NOT_SENT.has(String((error as { cause?: { code?: unknown } } | null)?.cause?.code))) waiting = false; },
    received(provider: unknown) {
      const { usage, status, incomplete_details: details } = (provider ?? {}) as { usage?: { input_tokens?: unknown; output_tokens?: unknown }; status?: unknown; incomplete_details?: { reason?: unknown } };
      const input = amount(usage?.input_tokens), output = amount(usage?.output_tokens);
      // Sans nombre de jetons, le coût reste inconnu : la réserve entière est gardée.
      if (price && input && output) { spent += input * price.input + output * price.output; waiting = false; }
      if (status === "incomplete" && details?.reason === "max_output_tokens") throw cutMessage ? new HttpsError("unavailable", cutMessage, { code: "AI_ANSWER_CUT" }) : new HttpsError("invalid-argument", tooLongMessage, { code: "AI_TEXT_TOO_LONG" });
    },
    total: () => waiting ? Math.max(AI_REQUEST_MAX_COST, spent) : spent,
  };
}
