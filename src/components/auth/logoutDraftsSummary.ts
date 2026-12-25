import type { OfflineOperation, OfflineOperationKind } from "../../services/offlineQueue";
import { formatCurrencyMoney, type SchoolCurrency } from "../../utils/currency";

/** Brouillon non envoyé ; `payload` absent = contenu illisible sur cet appareil (le brouillon reste compté). */
export type UnsentDraft = Pick<OfflineOperation, "kind" | "status"> & { payload?: unknown };

/** Un nom par type gardé hors ligne : un nouveau type (dépense…) devra être ajouté ici, sinon la construction échoue. */
const KIND_NAMES: Record<OfflineOperationKind, { one: string; many: string; money: boolean }> = {
  payment_proposal: { one: "paiement", many: "paiements", money: true },
  student_enrollment: { one: "inscription d'élève", many: "inscriptions d'élèves", money: false },
  attendance: { one: "présence", many: "présences", money: false },
  staff_attendance: { one: "présence du personnel", many: "présences du personnel", money: false },
  grade: { one: "cote", many: "cotes", money: false },
};
const KIND_ORDER: readonly OfflineOperationKind[] = ["payment_proposal", "student_enrollment", "attendance", "staff_attendance", "grade"];
const REFUSED: readonly OfflineOperation["status"][] = ["CONFLICT", "REJECTED"];

export const DRAFT_MONEY_WARNING = "Attention : de l'argent reçu n'est pas encore dans la caisse d'Acadéa.";

/** Totaux par monnaie, additionnés en centimes ; un montant illisible est signalé, jamais compté comme 0. */
function moneyDetail(drafts: readonly UnsentDraft[]): string {
  const cents = new Map<SchoolCurrency, number>();
  let unreadable = 0;
  for (const draft of drafts) {
    const { amount, currency } = (draft.payload ?? {}) as { amount?: unknown; currency?: unknown };
    if (typeof amount !== "number" || !Number.isFinite(amount) || (currency !== "CDF" && currency !== "USD")) { unreadable += 1; continue; }
    cents.set(currency, (cents.get(currency) ?? 0) + Math.round(amount * 100));
  }
  const parts = [...cents].map(([currency, total]) => formatCurrencyMoney(total / 100, currency));
  if (unreadable) parts.push(unreadable > 1 ? `${unreadable} montants illisibles` : "1 montant illisible");
  return ` (${parts.join(" + ")})`;
}

/** Une ligne par type : « 2 paiements (70 000,00 FC), dont 1 refusé », « 1 inscription d'élève ». */
export function draftLines(drafts: readonly UnsentDraft[]): string[] {
  return KIND_ORDER.flatMap((kind) => {
    const rows = drafts.filter((draft) => draft.kind === kind);
    if (!rows.length) return [];
    const name = KIND_NAMES[kind];
    const refused = rows.filter((draft) => REFUSED.includes(draft.status)).length;
    const agreement = `${kind === "payment_proposal" ? "refusé" : "refusée"}${refused > 1 ? "s" : ""}`;
    return [`${rows.length} ${rows.length > 1 ? name.many : name.one}${name.money ? moneyDetail(rows) : ""}${refused ? `, dont ${refused} ${agreement}` : ""}`];
  });
}

export function draftsHoldMoney(drafts: readonly UnsentDraft[]): boolean {
  return drafts.some((draft) => KIND_NAMES[draft.kind]?.money);
}

/** Un brouillon refusé ne part pas tout seul : on ne promet l'envoi que pour les autres. */
export function draftsHaveRefused(drafts: readonly UnsentDraft[]): boolean {
  return drafts.some((draft) => REFUSED.includes(draft.status));
}
