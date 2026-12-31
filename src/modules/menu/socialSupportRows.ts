import type { FeeType, Payment, Student } from "../../types";
import { getApplicableFeeTypes } from "../../utils/stats";
import { supportBalance } from "../../../api/_lib/socialSupportMath.js";
import { escapePdfHtml } from "../../utils/pdf";
import { formatCurrencyMoney } from "../../utils/currency";
import type { SupportDecision } from "../../services/socialSupport";
import { getClassSection, normalizeAnnualClassName } from "../../utils/studentYearTransition.js";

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

/**
 * 01/12/2026 (décision de Pacifique, 1.52.2) : mots affichés pour la nature (PDF, Bénéficiaires, détail).
 * La liste déroulante du formulaire garde ses mots (supportNatures) ; les valeurs enregistrées ne changent pas.
 */
export const supportNatureDisplay: Record<string, string> = {
  fixed: "Montant unique",
  percent: "Exonération partielle",
  full: "Exonération totale",
};
const NBSP = String.fromCharCode(0xa0);

/** Nature lue dans la décision ; « Non renseignée » si une ancienne décision n'en a pas. */
export function supportNatureLabel(decision: Pick<SupportDecision, "nature" | "lines">) {
  const label = supportNatureDisplay[decision.nature];
  if (!label) return "Non renseignée";
  if (decision.nature !== "percent") return label;
  const values = [...new Set(Object.values(decision.lines ?? {}).map((line) => line.value))];
  // Espace insécable avant « % » : « (50 %) » ne se coupe jamais en deux lignes.
  return values.length === 1 && Number.isFinite(values[0]) ? `${label} (${values[0]}${NBSP}%)` : label;
}

/** Membre du personnel tel que l'écran le connaît : nom et fonction déjà écrite en mots. */
export type SupportPerson = { id: string; name: string; fonction: string };

/**
 * 01/12/2026 (décision de Pacifique) : section de l'enfant, lue dans la classe enregistrée dans la décision
 * (pour une année passée : la classe de cette année-là). Rien n'est enregistré.
 */
export function supportSectionLabel(className: unknown) {
  const text = normalizeAnnualClassName(className);
  if (!text) return "Section non déterminée";
  if (/\bmaternelle\b/.test(text)) return "Section maternelle";
  if (/\bcteb\b/.test(text) || /^[78] ?(e|eme)\b/.test(text)) return "Section secondaire - CTEB";
  if (/\bprimaire\b/.test(text)) return "Section primaire";
  if (getClassSection(String(className) as Parameters<typeof getClassSection>[0]) === "Secondaire") return "Section secondaire - Humanité";
  return "Section non déterminée";
}

/**
 * 01/12/2026 (décision de Pacifique) : le responsable n'est plus écrit par personne, il est calculé à l'affichage.
 * « Personnel de l'école » : le membre du personnel choisi ; tous les autres motifs : la section de l'enfant.
 * Un responsable écrit à la main avant (responsibleName) reste enregistré mais n'est plus affiché.
 * personnel = null : liste du personnel non disponible pour ce compte (ex. Coordination).
 */
export function supportResponsibleLabel(decision: Pick<SupportDecision, "reason" | "personnelId" | "className">, personnel: SupportPerson[] | null) {
  if (decision.reason !== "personnel") return supportSectionLabel(decision.className);
  if (!personnel) return "Personnel de l’école";
  const person = personnel.find((item) => item.id === decision.personnelId);
  const name = person?.name?.trim() ?? "";
  if (!name) return "Personnel de l’école (membre introuvable)";
  const fonction = person?.fonction?.trim() ?? "";
  return `Personnel de l’école : enfant de ${name}${fonction ? `, ${fonction}` : ""}`;
}

/**
 * 01/12/2026 (décision de Pacifique, 1.52.2) : dans le PDF, le motif dit déjà « Personnel de l'école » ;
 * la colonne Responsable écrit seulement « NOM, Fonction ». Les autres cas restent ceux de l'écran.
 */
export function supportResponsiblePdfLabel(decision: Pick<SupportDecision, "reason" | "personnelId" | "className">, personnel: SupportPerson[] | null) {
  if (decision.reason !== "personnel" || !personnel) return supportResponsibleLabel(decision, personnel);
  const person = personnel.find((item) => item.id === decision.personnelId);
  const name = person?.name?.trim() ?? "";
  if (!name) return supportResponsibleLabel(decision, personnel);
  const fonction = person?.fonction?.trim() ?? "";
  return fonction ? `${name}, ${fonction}` : name;
}

/** Un filtre choisi dans l'onglet Bénéficiaires ou Historique ; une valeur vide = filtre non choisi, rien n'est écrit. */
export type SupportPdfFilter = { label: string; value: string | undefined | null };

const chosenPdfFilters = (filters: SupportPdfFilter[]) =>
  filters.filter((item) => (item.value ?? "").trim()).map((item) => `${item.label} : ${item.value!.trim()}`);
const fileSafe = (text: string) => text.replace(/[\\/:*?"<>|]+/g, " ").trim().replace(/\s+/g, "-");

/**
 * 01/12/2026 (décision de Pacifique, 1.52.2) : titre, sous-titre et nom du fichier du PDF « Bénéficiaires ».
 * L'année est celle de l'année scolaire en cours (lue dans l'école), jamais un texte figé.
 */
export function beneficiariesPdfHeading({ schoolName, yearNames, filters }: { schoolName: string; yearNames: string[]; filters: SupportPdfFilter[] }) {
  const years = [...new Set(yearNames.map((name) => name.trim()).filter(Boolean))];
  const yearText = years.length ? `Année scolaire ${years.join(" / ")}` : "";
  return {
    title: "Liste des cas sociaux et prises en charge",
    subtitle: [yearText, ...chosenPdfFilters(filters)].filter(Boolean).join(" · "),
    filename: `${["Cas-sociaux", fileSafe(schoolName), ...years.map(fileSafe)].filter(Boolean).join("-")}.pdf`,
  };
}

/**
 * 07/12/2026 : même présentation pour le PDF de l'onglet « Historique ». L'année suit le filtre de cet onglet :
 * yearName = null quand toutes les années sont affichées ; le PDF le dit et ne nomme alors aucune année.
 */
export function historyPdfHeading({ schoolName, yearName, filters }: { schoolName: string; yearName: string | null; filters: SupportPdfFilter[] }) {
  const year = yearName?.trim() ?? "";
  const yearText = yearName === null ? "Toutes les années scolaires" : year && `Année scolaire ${year}`;
  return {
    title: "Historique des prises en charge",
    subtitle: [yearText, ...chosenPdfFilters(filters)].filter(Boolean).join(" · "),
    filename: `${["Historique-prises-en-charge", fileSafe(schoolName), yearName === null ? "toutes-les-années" : fileSafe(year)].filter(Boolean).join("-")}.pdf`,
  };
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

/**
 * Un mot et son montant dans le même bloc insécable (« Officiel 200,00 $ ») : le moteur du PDF perdait l'espace
 * placée entre un mot et le bloc de son montant (« officiel$200,00 », vu le 01/12). L'écart visible entre deux blocs
 * est une marge ; l'espace laissée entre deux blocs sert seulement à permettre le passage à la ligne (sans elle, la
 * colonne ne se coupait jamais et écrasait les autres colonnes).
 */
const pair = (label: string, text: string) =>
  `<span class="support-amount" style="display:inline-block;white-space:nowrap;overflow-wrap:normal;word-break:keep-all;margin-right:12px">${escapePdfHtml(`${label} ${text}`)}</span>`;

/** Texte d'un frais dans le PDF : son nom sur une ligne, puis Officiel · Réduction · Encaissé · Solde. */
export function supportFeeRowPdfHtml(row: SupportFeeRow, currency: SupportDecision["currency"]) {
  const fmt = (n: number | null) => (n === null ? "—" : formatCurrencyMoney(n, currency));
  const pairs = [pair("Officiel", fmt(row.official)), pair("Réduction", fmt(row.reduction)), pair("Encaissé", fmt(row.paid)), pair("Solde", fmt(row.remaining))];
  return `<strong class="support-fee-name" style="display:block">${escapePdfHtml(row.name)}</strong>${pairs.join(" ")}`;
}

/**
 * PDF « Liste des bénéficiaires » (30/11/2026, revu le 01/12) : Élève / classe, Motif, Nature de l'avantage,
 * Responsable (calculé), Encaissé et soldes (tous les frais de l'élève). Même habillage que pdfTable.
 */
export function beneficiariesPdfTable(
  decisions: SupportDecision[],
  data: { students: Student[]; feeTypes: FeeType[]; payments: Payment[] },
  schoolName?: (decision: SupportDecision) => string,
  personnel: SupportPerson[] | null = null,
  classLabel: (decision: SupportDecision) => string = (decision) => decision.className,
) {
  const headers = [...(schoolName ? ["Établissement"] : []), "Élève / classe", "Motif", "Nature de l’avantage", "Responsable", "Encaissé et soldes"];
  const widths = schoolName ? [12, 16, 12, 12, 16, 32] : [17, 13, 13, 20, 37];
  const body = decisions.length
    ? decisions.map((d) => {
        const rows = supportFeeRows(d, data, { allFees: true });
        const cells = [
          ...(schoolName ? [escapePdfHtml(schoolName(d))] : []),
          escapePdfHtml(`${d.studentName} / ${classLabel(d)}`),
          escapePdfHtml(supportReasonLabel(d)),
          escapePdfHtml(supportNatureLabel(d)),
          escapePdfHtml(supportResponsiblePdfLabel(d, personnel)),
          // Un seul bloc dans la case : la case du PDF est une boîte flexible, où chaque bloc « mot + montant »
          // deviendrait sinon un élément posé à côté des autres, sans passage à la ligne (colonne de 933 px, vu le 01/12).
          `<div class="support-fee-rows" style="display:block">${rows.map((row) => supportFeeRowPdfHtml(row, d.currency)).join("")}</div>`,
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
