/** Réglages communs aux deux assistants IA (Secrétariat et Direction des études). */

/** Modèle OpenAI utilisé quand OPENAI_MODEL n'est pas réglé sur le serveur (gpt-5-mini s'arrête le 11/12/2026).
 * Essai du 8/12/2026 : gpt-6-luna, moins cher, déformait des faits dans les courriers ; gpt-6.1-terra non. */
export const DEFAULT_OPENAI_MODEL = "gpt-6.1-terra";

/** Seul message montré quand OpenAI refuse la demande ou ne répond pas. */
export const AI_UNAVAILABLE_MESSAGE = "L’assistant est indisponible pour le moment.";

/** Les fonctions s'arrêtent à 60 s : tous les essais tiennent en 50 s, pour toujours pouvoir rendre la demande au quota. */
export const AI_TOTAL_BUDGET_MS = 50_000;
const AI_ATTEMPT_MS = 45_000;

/** Jetons facturés par OpenAI (nombres seulement), ajoutés au journal pour suivre le coût. */
export function addOpenAiTokens(total: { inputTokens: number; outputTokens: number }, provider: unknown) {
  const usage = (provider as { usage?: { input_tokens?: unknown; output_tokens?: unknown } } | null)?.usage;
  total.inputTokens += Number(usage?.input_tokens) || 0;
  total.outputTokens += Number(usage?.output_tokens) || 0;
}

export function openAiModel(environment: Record<string, string | undefined> = process.env) {
  return environment.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
}

/** Temps laissé à un essai, sans dépasser le temps total de la demande. */
export function openAiAttemptTimeout(startedAt: number, now = Date.now()) {
  return Math.max(0, Math.min(AI_ATTEMPT_MS, startedAt + AI_TOTAL_BUDGET_MS - now));
}
