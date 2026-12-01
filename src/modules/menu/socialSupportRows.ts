import type { FeeType, Payment, Student } from "../../types";
import { getApplicableFeeTypes } from "../../utils/stats";
import { supportBalance } from "../../../api/_lib/socialSupportMath.js";
import { escapePdfHtml } from "../../utils/pdf";
import { formatCurrencyMoney } from "../../utils/currency";
import type { SupportDecision } from "../../services/socialSupport";

// 30/11/2026 : libellés demandés par l'utilisateur. Les valeurs enregistrées ne changent pas.
export const supportReasons: Record<string, string> = {
  social: "Cas social",
  scholarship: "Bourse scolaire",
  direction: "Décision de la direction",
  personnel: "Personnel de l’école",
  other: "Autre motif",
};
// 30/11/2026 (décision de Pacifique) : les mots de la liste déroulante de la 1.46.4, partout (formulaire, Bénéficiaires, Historique, PDF).
export const supportNatures: Record<string, string> = {
  fixed: "Réduction en montant fixe",
  percent: "Réduction en pourcentage",
  full: "Exonération totale",
};

export function supportReasonLabel(decision: Pick<SupportDecision, "reason" | "otherReasonText">) {
  const label = supportReasons[decision.reason] ?? "Motif non renseigné";
  const text = typeof decision.otherReasonText === "string" ? decision.otherReasonText.trim() : "";
  return decision.reason === "other" && text ? `${label} : ${text}` : label;
}

/** Nature lue dans la décision ; « Non renseignée » si une ancienne décision n'en a pas. */
export function supportNatureLabel(decision: Pick<SupportDecision, "nature" | "lines">) {
  const label = supportNatures[decision.nature];
  if (!label) return "Non renseignée";
  if (decision.nature !== "percent") return label;
  const values = [...new Set(Object.values(decision.lines ?? {}).map((line) => line.value))];
  return values.length === 1 && Number.isFinite(values[0]) ? `${label} (${values[0]} %)` : label;
}

export function supportResponsibleName(decision: Pick<SupportDecision, "responsibleName">) {
  return typeof decision.responsibleName === "string" ? decision.responsibleName.trim() : "";
}

export type SupportFeeRow = {
  id: string;
  name: string;
  official: number;
  reduction: number;
  /** null : élève indisponible, encaissé et solde inconnus. */
  paid: number | null;
  remaining: number | null;
};

/**
 * Une ligne par frais, chaque chiffre une seule fois. Les montants sont ceux qu'affichait déjà
 * « Encaissé et soldes » (même calcul supportBalance) ; rien n'est recalculé autrement ni réécrit.
 * allFees : ajoute les autres frais de l'élève (sans réduction de cette décision), pour le PDF.
 */
export function supportFeeRows(
  decision: SupportDecision,
  data: { students: Student[]; feeTypes: FeeType[]; payments: Payment[] },
  options: { allFees?: boolean } = {},
): SupportFeeRow[] {
  const pupil = data.students.find((s) => s.id === decision.studentId && s.schoolId === decision.schoolId);
  const ids = Object.keys(decision.lines ?? {});
  if (pupil && options.allFees) {
    const applicable = getApplicableFeeTypes(pupil, data.feeTypes.filter((fee) => fee.schoolId === decision.schoolId && fee.schoolYearId === decision.schoolYearId));
    for (const fee of applicable) if (!ids.includes(fee.id)) ids.push(fee.id);
  }
  return ids.map((id) => {
    const line = decision.lines?.[id];
    const fee = data.feeTypes.find((f) => f.id === id && f.schoolId === decision.schoolId) ?? {
      id,
      schoolId: decision.schoolId,
      schoolYearId: decision.schoolYearId,
      name: line?.feeName ?? "Frais historique",
      amount: (line?.officialMinor ?? 0) / 100,
    } as FeeType;
    const name = fee.name ?? line?.feeName ?? "Frais historique";
    if (!pupil) {
      return { id, name, official: (line?.officialMinor ?? 0) / 100, reduction: (line?.reductionMinor ?? 0) / 100, paid: null, remaining: null };
    }
    const b = supportBalance(pupil, fee, data.payments);
    return { id, name, official: b.official, reduction: b.reduction, paid: b.paid, remaining: b.remaining };
  });
}

const nowrap = (text: string) => `<span class="support-amount" style="white-space:nowrap;overflow-wrap:normal;word-break:keep-all">${escapePdfHtml(text)}</span>`;

/** Texte d'une ligne du PDF : chaque montant dans un bloc qui ne se coupe jamais. */
export function supportFeeRowPdfHtml(row: SupportFeeRow, currency: SupportDecision["currency"]) {
  const fmt = (n: number | null) => (n === null ? "—" : formatCurrencyMoney(n, currency));
  return `${escapePdfHtml(row.name)} : officiel ${nowrap(fmt(row.official))} · réduction ${nowrap(fmt(row.reduction))} · encaissé ${nowrap(fmt(row.paid))} · solde ${nowrap(fmt(row.remaining))}`;
}

/**
 * PDF « Liste des bénéficiaires » (30/11/2026) : Élève / classe, Nature de l'avantage, Responsable,
 * Encaissé et soldes (une ligne par frais, tous les frais de l'élève). Même habillage que pdfTable.
 */
export function beneficiariesPdfTable(
  decisions: SupportDecision[],
  data: { students: Student[]; feeTypes: FeeType[]; payments: Payment[] },
  schoolName?: (decision: SupportDecision) => string,
) {
  const headers = [...(schoolName ? ["Établissement"] : []), "Élève / classe", "Nature de l’avantage", "Responsable", "Encaissé et soldes"];
  const widths = schoolName ? [14, 20, 14, 16, 36] : [22, 16, 18, 44];
  const body = decisions.length
    ? decisions.map((d) => {
        const responsible = supportResponsibleName(d);
        const rows = supportFeeRows(d, data, { allFees: true });
        const cells = [
          ...(schoolName ? [escapePdfHtml(schoolName(d))] : []),
          escapePdfHtml(`${d.studentName} / ${d.className}`),
          escapePdfHtml(supportNatureLabel(d)),
          responsible ? escapePdfHtml(responsible) : `<em>${escapePdfHtml("Non renseigné")}</em>`,
          rows.map((row) => supportFeeRowPdfHtml(row, d.currency)).join("<br />"),
        ];
        return `<tr>${cells.map((cell) => `<td><span class="cell-inner">${cell}</span></td>`).join("")}</tr>`;
      }).join("")
    : `<tr><td colspan="${headers.length}" class="empty-cell"><span class="cell-inner">${escapePdfHtml("Aucun bénéficiaire.")}</span></td></tr>`;
  return `
    <table class="pdf-table--standard">
      <colgroup>${widths.map((width) => `<col style="width:${width}%" />`).join("")}</colgroup>
      <thead><tr>${headers.map((header) => `<th><span class="cell-inner">${escapePdfHtml(header)}</span></th>`).join("")}</tr></thead>
      <tbody>${body}</tbody>
    </table>
  `;
}
