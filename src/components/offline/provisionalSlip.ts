import type { OfflineOperation } from "../../services/offlineQueue";
import { formatCurrencyMoney } from "../../utils/currency";
import { formatDateAtHour } from "../../utils/roleLabels";

/**
 * Bon provisoire (maquette 1, oui de Pacifique le 14/12/2026) : remis au parent quand un paiement est gardé hors
 * connexion. Ce n'est jamais un reçu : aucun numéro REC, seulement un code provisoire tiré du numéro interne.
 */
export type SlipPayload = { studentId?: string; feeTypeId?: string; studentName?: string; className?: string; feeName?: string; amount?: number; currency?: "CDF" | "USD";
  cashierName?: string; schoolName?: string; schoolYearName?: string; replaces?: string;
  request?: { debtSchoolYearId?: string; formerStudentId?: string } };
export type SlipOperation = Pick<OfflineOperation, "id" | "createdAt" | "status" | "error" | "online" | "replacedBy" | "receiptNumber" | "paymentId"> & { payload: SlipPayload };

const escapePdfHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const SLIP_TITLE = "BON PROVISOIRE";
export const SLIP_WARNING = "ce n'est pas un reçu";
export const SLIP_FOOTER = "Le reçu officiel sera disponible dès le retour de la connexion.";
export const REFUSED_SLIP_FOOTER = "Ce bon ne vaut plus rien. Aucun reçu officiel n'a été créé.";

/** « P-4F7A-19C2 » : début du numéro interne ; toujours le même pour un même paiement, jamais un numéro de reçu. */
export function provisionalCode(id: string): string {
  const code = id.replace(/[^0-9a-z]/gi, "").slice(0, 8).toUpperCase().padEnd(8, "0");
  return `P-${code.slice(0, 4)}-${code.slice(4)}`;
}

export const isRefused = (operation: Pick<OfflineOperation, "status" | "replacedBy">) =>
  !operation.replacedBy && (operation.status === "CONFLICT" || operation.status === "REJECTED");

/** Corrigé sur place : seulement un frais de l'année en cours d'un élève actuel (les dettes se saisissent en ligne). */
export const canCorrectHere = (operation: SlipOperation) => isRefused(operation)
  && !operation.payload.request?.debtSchoolYearId && !operation.payload.request?.formerStudentId;

export function slipRows(operation: Pick<SlipOperation, "id" | "createdAt" | "payload">): { label: string; value: string }[] {
  const { payload } = operation;
  const amount = payload.amount !== undefined && payload.currency ? formatCurrencyMoney(Number(payload.amount), payload.currency) : "";
  return [
    { label: "Élève", value: payload.studentName ?? "" },
    { label: "Classe", value: payload.className ?? "" },
    { label: "Type de frais", value: payload.feeName ?? "" },
    { label: "Montant", value: amount },
    { label: "Date et heure", value: formatDateAtHour(operation.createdAt) },
    { label: "Code provisoire", value: provisionalCode(operation.id) },
    { label: "Caissier", value: payload.cashierName ?? "" },
  ].filter((row) => row.value.trim());
}

/** Papier du bon : une seule page simple, sans rien télécharger (aucune connexion nécessaire). */
export function slipHtml(operation: Pick<SlipOperation, "id" | "createdAt" | "payload">): string {
  const { payload } = operation;
  const rows = slipRows(operation).map((row) => `<tr><th>${escapePdfHtml(row.label)}</th><td>${escapePdfHtml(row.value)}</td></tr>`).join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bon provisoire ${escapePdfHtml(provisionalCode(operation.id))}</title><style>
body{font-family:Arial,sans-serif;color:#111;margin:0;padding:8mm}article{max-width:120mm;margin:0 auto;border:1mm dashed #111;padding:5mm}
h1{font-size:17pt;text-align:center;margin:0 0 3mm;line-height:1.2}h1 small{display:block;font-size:14pt}p{text-align:center;margin:1mm 0}
table{width:100%;border-collapse:collapse;margin:4mm 0}th,td{text-align:left;vertical-align:top;padding:1.6mm 0;border-bottom:.2mm solid #bbb;font-size:11pt}th{width:36%;font-weight:normal}td{font-weight:bold;overflow-wrap:anywhere}
footer{text-align:center;font-weight:bold;font-size:11pt}</style></head><body><article>
<h1>${SLIP_TITLE}<small>${SLIP_WARNING}</small></h1>
${payload.schoolName ? `<p><strong>${escapePdfHtml(payload.schoolName)}</strong></p>` : ""}${payload.schoolYearName ? `<p>Année scolaire ${escapePdfHtml(payload.schoolYearName)}</p>` : ""}
<table>${rows}</table><footer>${SLIP_FOOTER}</footer></article></body></html>`;
}

/** Imprime sans quitter l'écran ; marche sans connexion. */
export function printSlip(operation: Pick<SlipOperation, "id" | "createdAt" | "payload">) {
  document.querySelector("iframe[data-bon-provisoire]")?.remove();
  const frame = document.createElement("iframe");
  frame.dataset.bonProvisoire = "";
  frame.title = "Impression du bon provisoire";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); };
  frame.srcdoc = slipHtml(operation);
  document.body.appendChild(frame);
}
