import { countLabel, isPluralCount } from "../../utils/plural";
import { ACTIVE_PARENTS_DETAIL, ACTIVE_PARENTS_LABEL } from "../../utils/activeParentsLabel";
import type { Coordination, School } from "../../types";
import type { CoordinationDashboardStats, DashboardCurrency } from "../../utils/coordinationDashboardStats";
import { accueilPdfFilename } from "../../utils/accueilPdfFilename";
import { escapePdfHtml, pdfSection, renderAcadPdfPreview } from "../../utils/pdf";
import { formatCount } from "../../utils/numberFormat";
import {
  dashboardPdfArrearsBand, dashboardPdfBlock, dashboardPdfClassTable, dashboardPdfFeeShareChart, dashboardPdfFeeTable, dashboardPdfGeneratedAt, dashboardPdfKpi,
  dashboardPdfSpheres, dashboardPdfStyles, dashboardPdfTransactionChart, dashboardPdfTransactionsTable, type DashboardPdfChartRow,
} from "../../utils/dashboardPdf";
import type { FinancialCash } from "../../utils/financialPies";
import { coordinationPdfInstitution } from "./coordinationPdfInstitution";

type DashboardPdfTransaction = { id: string; type: string; label: string; amount: number; currency?: DashboardCurrency; date: string };
/** Écoles non comptées, nommées comme à l'écran (YearExclusionNotice). */
export type CoordinationPdfExclusion = { schoolId: string; schoolName: string; activeYearName: string | null; reason: "not-aligned" | "year-unreadable" };

function exclusionsHtml(exclusions: CoordinationPdfExclusion[], referenceYear?: string) {
  const misaligned = exclusions.filter((item) => item.reason === "not-aligned");
  const unreadable = exclusions.filter((item) => item.reason === "year-unreadable");
  return `<div class="dp-exclusions">
    <p><b>${escapePdfHtml(`Les chiffres ci-dessous ne comptent pas ${exclusions.length === 1 ? "l'école suivante" : `les ${exclusions.length} écoles suivantes`}.`)}</b></p>
    ${misaligned.length ? `<p>Année de référence de la Coordination : <b>${escapePdfHtml(referenceYear ?? "non définie")}</b>. ${misaligned.length === 1 ? "Cette école est" : "Ces écoles sont"} sur une autre année active :</p>
      ${misaligned.map((item) => `<p>• <b>${escapePdfHtml(item.schoolName)}</b> : année active « ${escapePdfHtml(item.activeYearName ?? "")} »</p>`).join("")}` : ""}
    ${unreadable.length ? `<p>L'année active de ${unreadable.length === 1 ? "cette école" : "ces écoles"} n'a pas pu être lue :</p>
      ${unreadable.map((item) => `<p>• <b>${escapePdfHtml(item.schoolName)}</b></p>`).join("")}` : ""}
  </div>`;
}

export async function exportCoordinationDashboardPdf({
  coordination,
  schools,
  selectedSchoolId,
  stats,
  arrearsCollections = [],
  cashOf,
  exclusions = [],
  schoolsLabel,
  sectionLabel,
  dateLabel,
  transactionsDateLabel,
  transactions,
  chartGroups,
  transactionPeriodLabel,
  showTransactionCharts,
}: {
  coordination: Coordination;
  schools: School[];
  selectedSchoolId: string;
  stats: CoordinationDashboardStats;
  arrearsCollections?: { currency: DashboardCurrency; amount: number }[];
  /** Argent reçu par monnaie, tel qu'affiché à l'écran. */
  cashOf?: (currency: DashboardCurrency) => FinancialCash;
  /** Écoles exclues, avec la raison, comme à l'écran. */
  exclusions?: CoordinationPdfExclusion[];
  /** Choix « École » de l'écran : « Toutes les écoles (N) », « Toutes mes écoles (N) » ou le nom de l'école. */
  schoolsLabel?: string;
  sectionLabel: string;
  dateLabel: string;
  /** Jour (ou période) des « Transactions du jour », tel que filtré à l'écran. */
  transactionsDateLabel?: string;
  transactions: DashboardPdfTransaction[];
  chartGroups: { currency: DashboardCurrency; rows: DashboardPdfChartRow[] }[];
  transactionPeriodLabel: string;
  showTransactionCharts: boolean;
}) {
  const contextSchool = schools.find((school) => school.id === selectedSchoolId) ?? schools[0];
  if (!contextSchool) return;
  if (transactions.some((transaction) => !transaction.currency) || stats.financialGroups.some((group) => (group.unknownCurrencyCount ?? 0) > 0)) {
    throw new Error("Export impossible : une ancienne opération n'a pas la bonne monnaie. Contactez l'équipe Acadéa.");
  }
  const context = schoolsLabel ?? (selectedSchoolId ? contextSchool.name : `Toutes les écoles (${formatCount(schools.length)})`);
  const multiCurrency = stats.financialGroups.length > 1;
  const filters = [
    `Écoles : ${context}`, `Année de référence : ${coordination.referenceSchoolYear ?? "Non définie"}`, `Section : ${sectionLabel}`,
    `Dates : ${dateLabel}`, ...(transactionsDateLabel ? [`Transactions du jour : ${transactionsDateLabel}`] : []), `Graphique : ${transactionPeriodLabel}`,
  ];
  const excludedHtml = exclusions.length
    ? exclusionsHtml(exclusions, coordination.referenceSchoolYear)
    : stats.excludedSchoolIds.length ? `<div class="dp-exclusions"><p>${countLabel(stats.excludedSchoolIds.length, "école non alignée", "écoles non alignées")} sur l'année de référence ${isPluralCount(stats.excludedSchoolIds.length) ? "sont exclues" : "est exclue"} des statistiques.</p></div>` : "";
  await renderAcadPdfPreview({ vectorText: true,
    filename: accueilPdfFilename(selectedSchoolId ? contextSchool.name : coordination.name),
    title: "Accueil – Résumé de la Coordination",
    school: coordinationPdfInstitution(coordination, contextSchool),
    subtitle: filters.join(" | "),
    generatedAtLabel: dashboardPdfGeneratedAt(new Date()),
    throwOnError: true,
    exactTextBaseline: true,
    sections: [
      dashboardPdfStyles,
      ...(excludedHtml ? [dashboardPdfBlock("", excludedHtml)] : []),
      dashboardPdfBlock("Indicateurs", dashboardPdfSpheres([
        { label: "Élèves actifs", value: formatCount(stats.totalStudents) },
        { label: "Nombre de classes (classes avec élèves)", value: formatCount(stats.totalClasses) },
        { label: `${ACTIVE_PARENTS_LABEL} (${ACTIVE_PARENTS_DETAIL})`, value: formatCount(stats.totalParents) },
        { label: "Administrateurs", value: formatCount(stats.administrators) },
        { label: "Caissiers", value: formatCount(stats.cashiers) },
        { label: "Directeurs de discipline", value: formatCount(stats.disciplineDirectors) },
      ])),
      ...(arrearsCollections.length ? [dashboardPdfBlock("", dashboardPdfArrearsBand("Arriérés encaissés, hors recouvrement de l'année courante", arrearsCollections))] : []),
      ...stats.financialGroups.flatMap((group) => {
        const title = multiCurrency ? `Indicateurs financiers · ${group.currency}` : "Indicateurs financiers";
        return [
          dashboardPdfBlock(title, dashboardPdfKpi({
            title: "", recoveryRate: group.recoveryRate, currency: group.currency, official: group.official, reduction: group.reduction,
            expected: group.expected, paid: group.paid, expenses: group.expenses, remaining: group.remaining,
            formerPaid: group.formerPaid ?? 0, overpaid: group.overpaid ?? 0, cashInflows: group.cashInflows,
          })),
          ...(group.feeProgressRows.length === 1 ? [] : [dashboardPdfBlock("", dashboardPdfFeeTable(group.feeProgressRows, group.currency, multiCurrency ? `Frais · ${group.currency}` : "Frais"))]),
          dashboardPdfBlock("", dashboardPdfFeeShareChart({ ...group, cash: cashOf?.(group.currency) }, group.currency)),
        ];
      }),
      ...(!stats.financialGroups.length ? [dashboardPdfBlock("Indicateurs financiers", "<p>Aucune donnée financière pour le périmètre sélectionné.</p>")] : []),
      dashboardPdfBlock("Transactions du jour", dashboardPdfTransactionsTable(transactions, "École / libellé")),
      ...(showTransactionCharts
        ? stats.financialGroups.map((group) => dashboardPdfBlock("", `<div class="dp-chart"><h3>${escapePdfHtml(multiCurrency ? `Entrées et sorties · ${group.currency}` : "Entrées et sorties")}</h3>${dashboardPdfTransactionChart(chartGroups.find((chart) => chart.currency === group.currency)?.rows ?? [], group.currency, transactionPeriodLabel)}</div>`))
        : [dashboardPdfBlock("", "<p>Les graphiques par école sont masqués car des opérations portent une autre devise que la devise actuelle de leur école.</p>")]),
      pdfSection("Élèves par classe", dashboardPdfClassTable(stats.classRows, { girls: stats.totalGirls, boys: stats.totalBoys, students: stats.totalStudents }, schools.length > 1), { className: "dashboard-pdf" }),
    ],
  });
}
