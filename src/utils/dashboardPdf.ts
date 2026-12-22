import type { School, SchoolYear } from "../types";
import { ACTIVE_PARENTS_DETAIL, ACTIVE_PARENTS_LABEL } from "./activeParentsLabel";
import type { DashboardFeeProgressRow } from "./dashboardStats";
import { buildFinancialPies, financialPieMessage, PIE_HEIGHT, PIE_WIDTH, type FinancialCash, type FinancialPieAmounts } from "./financialPies";
import { accueilPdfFilename } from "./accueilPdfFilename";
import { escapePdfHtml, pdfInfoGrid, pdfSection, renderAcadPdfPreview } from "./pdf";
import { formatCurrencyMoney, resolveSchoolYearCurrency, type SchoolCurrency } from "./currency";
import { buildCashFlowSummary, cashFlowSentence, CASH_FLOW_EMPTY_TEXT, formatCashFlowMoney } from "./cashFlowSummary";
import { formatCount } from "./numberFormat";
import { emptyClassesLabel } from "./operationalClasses.js";
import { formatPercentFr } from "./percentFr";

/** Date de génération des PDF de l'Accueil, sans les secondes : « 07/12/2026 14:23 » (en haut et en bas de page). */
export function dashboardPdfGeneratedAt(date: Date) {
  return date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

type DashboardTransaction = { id: string; type: string; label: string; amount: number; currency: SchoolCurrency; date: string };
export type DashboardPdfChartRow = { date: string; label: string; payments: number; expenses: number };
type DashboardClassRow = { className: string; girls: number; boys: number; total: number };

/** Les 6 chiffres de l'Accueil, dans les mêmes cartes que l'écran. */
export function dashboardPdfSpheres(rows: { label: string; value: string }[]) {
  return pdfInfoGrid(rows, { columns: 3, className: "dp-spheres" });
}

/**
 * Le PDF du Dashboard suit l'écran : mêmes blocs, mêmes noms, même ordre, mêmes chiffres.
 * Il ne calcule rien : il reçoit les valeurs déjà affichées à l'écran.
 * Règles de mise en page : aucun montant coupé sur deux lignes, un titre part toujours avec
 * son contenu (bloc « pdf-keep-together »), aucun saut de page forcé.
 */
export const dashboardPdfStyles = `<style>
  .acadea-pdf .dashboard-pdf .dp-spheres { gap: 8px; margin: 8px 0 6px; }
  .acadea-pdf .dashboard-pdf .dp-spheres .info-box { min-height: 0; padding: 9px 12px; border: 1px solid #e2e8f0; border-radius: 4px; background: #ffffff; text-align: left; }
  .acadea-pdf .dashboard-pdf .dp-spheres .info-box span { display: block; margin: 0 0 4px; color: #64748b; font-size: 10.5px; font-weight: 600; line-height: 14px; text-transform: none; letter-spacing: normal; }
  .acadea-pdf .dashboard-pdf .dp-spheres .info-box strong { display: block; color: #14213d; font-size: 18px; font-weight: 700; line-height: 22px; white-space: nowrap; overflow-wrap: normal; }
  .acadea-pdf .dashboard-pdf.pdf-section { margin-bottom: 12px; }
  .acadea-pdf .dashboard-pdf .dp-nowrap, .acadea-pdf .dashboard-pdf .dp-nowrap * { white-space: nowrap !important; overflow-wrap: normal !important; word-break: keep-all !important; }
  .acadea-pdf .dashboard-pdf .dp-kpi { border: 1px solid #e2e8f0; border-radius: 4px; background: #ffffff; padding: 10px 14px; }
  .acadea-pdf .dashboard-pdf .dp-kpi-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .acadea-pdf .dashboard-pdf .dp-kpi-head p { margin: 0; color: #64748b; font-size: 9px; }
  .acadea-pdf .dashboard-pdf .dp-badge { font-size: 11px; font-weight: 800; padding: 4px 11px; border-radius: 4px; }
  .acadea-pdf .dashboard-pdf .dp-bar { height: 10px; background: #e8eef5; border-radius: 5px; margin: 8px 0 10px; overflow: hidden; }
  .acadea-pdf .dashboard-pdf .dp-bar i { display: block; height: 10px; border-radius: 5px; }
  .acadea-pdf .dashboard-pdf .dp-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .acadea-pdf .dashboard-pdf .dp-metric { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px; padding: 7px 10px; }
  .acadea-pdf .dashboard-pdf .dp-metric span { display: block; color: #64748b; font-size: 8.5px; }
  .acadea-pdf .dashboard-pdf .dp-metric strong { display: block; color: #14213d; font-size: 11.5px; }
  .acadea-pdf .dashboard-pdf .dp-note { margin-top: 6px; padding: 4px 8px; border-radius: 4px; font-size: 9.5px; }
  .acadea-pdf .dashboard-pdf .dp-note.former { background: #f1f5f9; color: #334155; }
  .acadea-pdf .dashboard-pdf .dp-note.over { background: #fffbeb; color: #92400e; font-weight: 700; }
  .acadea-pdf .dashboard-pdf .dp-note.cash { background: #ecfdf5; color: #065f46; font-weight: 700; }
  .acadea-pdf .dashboard-pdf table.dp-table { table-layout: fixed; font-size: 9px; margin-top: 8px; }
  .acadea-pdf .dashboard-pdf table.dp-table th { font-size: 8.5px; padding: 5px 6px; text-transform: none; }
  .acadea-pdf .dashboard-pdf table.dp-table td { padding: 4px 6px; line-height: 1.3; }
  .acadea-pdf .dashboard-pdf table.dp-table th { text-align: left !important; }
  .acadea-pdf .dashboard-pdf table.dp-table .dp-right { text-align: right !important; }
  .acadea-pdf .dashboard-pdf table.dp-table .dp-center { text-align: center !important; }
  .acadea-pdf .dashboard-pdf table.dp-table tr.dp-total td { font-weight: 800; background: #f0fdf4; }
  .acadea-pdf .dashboard-pdf .dp-chart p { font-size: 9.5px; color: #475569; }
  .acadea-pdf .dashboard-pdf .dp-pies { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 6px; }
  .acadea-pdf .dashboard-pdf .dp-pie { border: 1px solid #e2e8f0; border-radius: 4px; background: #ffffff; padding: 9px 12px; }
  .acadea-pdf .dashboard-pdf .dp-pie h3 { margin: 0 0 8px; color: #14213d; font-size: 11.5px; font-weight: 700; line-height: 15px; }
  .acadea-pdf .dashboard-pdf .dp-pie p { margin: 0; color: #475569; font-size: 10px; line-height: 14px; }
  .acadea-pdf .dashboard-pdf .dp-pie-chart { display: flex; justify-content: center; margin-bottom: 8px; }
  .acadea-pdf .dashboard-pdf .dp-pie ul { list-style: none; margin: 0; padding: 0; }
  .acadea-pdf .dashboard-pdf .dp-pie li { display: flex; justify-content: space-between; gap: 8px; margin: 0; padding: 2px 0; color: #475569; font-size: 10px; line-height: 14px; }
  .acadea-pdf .dashboard-pdf .dp-pie li strong { color: #14213d; }
  .acadea-pdf .dashboard-pdf .dp-pie li.dp-pie-total { margin-top: 3px; padding-top: 5px; border-top: 1px solid #e2e8f0; }
  .acadea-pdf .dashboard-pdf .dp-pie p.dp-pie-message { padding: 60px 0; text-align: center; }
  .acadea-pdf .dashboard-pdf .dp-pie p.dp-pie-note { margin-top: 6px; color: #64748b; font-size: 8.5px; line-height: 12px; }
  .acadea-pdf .dashboard-pdf .dp-dot { display: inline-block; width: 8px; height: 8px; border-radius: 4px; margin-right: 5px; }
  .acadea-pdf .dashboard-pdf .dp-arrears { border: 1px solid #fde68a; background: #fffbeb; padding: 8px 10px; font-size: 10.5px; }
  .acadea-pdf .dashboard-pdf .dp-arrears p { margin: 0; }
  .acadea-pdf .dashboard-pdf .dp-arrears strong { display: block; margin-top: 2px; }
  .acadea-pdf .dashboard-pdf .dp-chart { border: 1px solid #e2e8f0; border-radius: 4px; background: #ffffff; padding: 8px; margin-top: 8px; }
  .acadea-pdf .dashboard-pdf .dp-chart h3 { margin: 0 0 4px; font-size: 11px; color: #14213d; }
  .acadea-pdf .dashboard-pdf .dp-exclusions { border: 1px solid #fcd34d; background: #fffbeb; padding: 8px 10px; font-size: 10px; color: #78350f; }
  .acadea-pdf .dashboard-pdf .dp-exclusions p { margin: 2px 0; }
</style>`;

const nowrap = (text: string) => `<span class="dp-nowrap">${escapePdfHtml(text)}</span>`;

/** Section du Dashboard : le titre et son contenu restent sur la même page. */
export function dashboardPdfBlock(title: string, bodyHtml: string) {
  return `<section class="pdf-section dashboard-pdf pdf-keep-together">${title ? `<h2>${escapePdfHtml(title)}</h2>` : ""}${bodyHtml}</section>`;
}

/** Date jj/mm/aaaa, comme l'écran l'affiche en français. */
export function formatDashboardPdfDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

/** Mêmes couleurs que l'écran (Dashboard.tsx, CoordinationDashboard.tsx). */
function recoveryColors(rate: number) {
  const badge = rate >= 80 ? "background:#e6f4f1;color:#2a9d8f" : rate >= 50 ? "background:#fef3c7;color:#b45309" : "background:#fef2f2;color:#b91c1c";
  const bar = rate >= 100 ? "#047857" : rate >= 80 ? "#34d399" : rate >= 50 ? "#fb923c" : "#ef4444";
  return { badge, bar };
}

/** Un seul texte « anciens élèves », écrit une fois (écran et PDF). */
export function formerStudentsNote(formattedAmount: string) {
  return `Dont paiements d'anciens élèves : ${formattedAmount} (déjà compris dans « Net exigible » et dans « Frais encaissés »).`;
}

export function dashboardPdfKpi({ title, recoveryRate, currency, official, reduction, expected, paid, expenses, remaining, formerPaid = 0, overpaid = 0, cashInflows }: {
  title: string; recoveryRate: number; currency: SchoolCurrency; official: number; reduction: number; expected: number; paid: number;
  expenses: number; remaining: number; formerPaid?: number; overpaid?: number; cashInflows?: number;
}) {
  const amount = (value: number) => formatCurrencyMoney(value, currency);
  const colors = recoveryColors(recoveryRate);
  const metrics = [
    ["Officiel", official], ["Réductions", reduction], ["Net exigible", expected],
    ["Frais encaissés", paid], ["Dépenses", expenses], ["Reste à payer", remaining],
  ] as const;
  return `<div class="dp-kpi">
    <div class="dp-kpi-head"><div>${title ? `<strong>${escapePdfHtml(title)}</strong>` : ""}<p>Recouvrement selon les filtres sélectionnés.</p></div><span class="dp-badge dp-nowrap" style="${colors.badge}">${escapePdfHtml(`${formatPercentFr(recoveryRate)} recouvré`)}</span></div>
    <div class="dp-bar"><i style="width:${Math.max(0, Math.min(100, recoveryRate))}%;background:${colors.bar}"></i></div>
    <div class="dp-metrics">${metrics.map(([label, value]) => `<div class="dp-metric"><span>${escapePdfHtml(label)}</span><strong class="dp-nowrap">${escapePdfHtml(amount(value))}</strong></div>`).join("")}</div>
    ${formerPaid > 0 ? `<div class="dp-note former">${escapePdfHtml(formerStudentsNote(amount(formerPaid)))}</div>` : ""}
    ${overpaid > 0 ? `<div class="dp-note over">Trop-perçu des élèves : ${nowrap(amount(overpaid))}</div>` : ""}
    ${cashInflows === undefined ? "" : `<div class="dp-note cash">Autres entrées de caisse : ${nowrap(amount(cashInflows))}</div>`}
  </div>`;
}

export function dashboardPdfFeeTable(rows: DashboardFeeProgressRow[], currency: SchoolCurrency, firstHeader = "Frais") {
  const amount = (value: number) => escapePdfHtml(formatCurrencyMoney(value, currency));
  const head = ["Officiel", "Réductions", "Net exigible", "Payé", "Solde", "%"];
  return `<table class="dp-table">
    <colgroup><col style="width:25%"><col style="width:13%"><col style="width:12%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:11%"></colgroup>
    <thead><tr><th>${escapePdfHtml(firstHeader)}</th>${head.map((label) => `<th class="dp-right dp-nowrap">${label}</th>`).join("")}</tr></thead>
    <tbody>${rows.length ? rows.map((row) => `<tr><td>${escapePdfHtml(row.name)}</td>${[row.official ?? row.expected, row.reduction ?? 0, row.expected, row.paid, row.remaining]
      .map((value) => `<td class="dp-right dp-nowrap">${amount(value)}</td>`).join("")}<td class="dp-right dp-nowrap">${escapePdfHtml(formatPercentFr(row.rate))}</td></tr>`).join("")
      : `<tr><td colspan="7">Aucun frais applicable pour les filtres sélectionnés.</td></tr>`}</tbody>
  </table>`;
}

/** Comme l'écran : les deux camemberts plats, côte à côte. Aucune marge sur le dessin : html2canvas la compterait deux fois. */
export function dashboardPdfFeeShareChart(amounts: FinancialPieAmounts, currency: SchoolCurrency) {
  const amount = (value: number) => formatCurrencyMoney(value, currency);
  return `<div class="dp-pies" aria-label="Répartition des montants">${buildFinancialPies(amounts).map((pie) => `<div class="dp-pie"><h3>${escapePdfHtml(pie.title)}</h3>${pie.message
    ? `<p class="dp-pie-message">${escapePdfHtml(financialPieMessage(pie.message, amounts, amount))}</p>`
    : `<div class="dp-pie-chart"><svg width="250" height="109" viewBox="0 0 ${PIE_WIDTH} ${PIE_HEIGHT}">${pie.slices.map((slice) => `<path d="${slice.path}" fill="${slice.color}"/>`).join("")}${pie.slices.map((slice) => `<text x="${slice.x}" y="${slice.y + 5}" text-anchor="${slice.anchor}" font-size="14" font-weight="700" fill="${slice.textColor ?? "#14213d"}">${escapePdfHtml(slice.text)}</text>`).join("")}</svg></div>
    <ul>${pie.legend.map((row) => `<li><span><span class="dp-dot" style="background:${row.color}"></span>${escapePdfHtml(row.label)}</span><strong class="dp-nowrap">${escapePdfHtml(amount(row.amount))}</strong></li>`).join("")}<li class="dp-pie-total"><strong>${escapePdfHtml(pie.total.label)}</strong><strong class="dp-nowrap">${escapePdfHtml(amount(pie.total.amount))}</strong></li></ul>`}${pie.note ? `<p class="dp-pie-note">${escapePdfHtml(pie.note)}</p>` : ""}</div>`).join("")}</div>`;
}

/** « Entrées et sorties » : modèle C « Entrées contre sorties », comme l'écran (5/12/2026).
 * Mêmes lignes par jour, une seule monnaie par appel, calcul en centimes (buildCashFlowSummary). */
export function dashboardPdfTransactionChart(rows: DashboardPdfChartRow[], currency: SchoolCurrency, periodLabel: string) {
  const period = `<p style="margin:0 0 8px;line-height:1.4">Période : ${escapePdfHtml(periodLabel)}.</p>`;
  const summary = buildCashFlowSummary(rows);
  if (summary.empty) return `${period}<p>${escapePdfHtml(CASH_FLOW_EMPTY_TEXT)}</p>`;
  const amount = (value: number) => escapePdfHtml(formatCashFlowMoney(value, currency));
  const green = "#047857";
  const red = "#dc2626";
  const bar = (inflow: number, outflow: number, height: number) => {
    const total = inflow + outflow;
    const share = total > 0 ? (inflow / total) * 100 : 0;
    return `<div style="display:flex;height:${height}px;border-radius:${height}px;overflow:hidden;background:#f1f5f9">${inflow > 0 ? `<span style="display:block;width:${share.toFixed(2)}%;background:${green}"></span>` : ""}${outflow > 0 ? `<span style="display:block;flex:1;background:${red}"></span>` : ""}</div>`;
  };
  const days = summary.days.map((day) => `<tr><td class="dp-nowrap">${escapePdfHtml(day.label)}</td><td style="width:45%">${bar(day.inflow, day.outflow, 8)}</td><td class="dp-right dp-nowrap" style="color:${day.balance < 0 ? red : "#475569"}">${amount(day.balance)}</td></tr>`).join("");
  return `${period}
    <div aria-label="Graphique des transactions">
      <div style="display:flex;justify-content:space-between;gap:12px;font-weight:700;margin-bottom:6px"><span class="dp-nowrap" style="color:${green}">Entrées · ${amount(summary.inflow)}</span><span class="dp-nowrap" style="color:${red}">Sorties · ${amount(summary.outflow)}</span></div>
      ${bar(summary.inflow, summary.outflow, 14)}
      <div style="text-align:center;margin:8px 0 18px"><div style="color:#64748b">Il reste</div><div class="dp-nowrap" style="font-size:20px;font-weight:700;color:${summary.balance < 0 ? red : "#14213d"}">${amount(summary.balance)}</div><div style="color:#475569">${escapePdfHtml(cashFlowSentence(summary, currency))}</div></div>
      <table class="dp-table"><thead><tr><th>Jour</th><th></th><th class="dp-right">Solde du jour</th></tr></thead><tbody>${days}</tbody></table>
    </div>`;
}

/** Bande « Arriérés encaissés » : même texte que l'écran, un montant par monnaie. */
export function dashboardPdfArrearsBand(text: string, groups: { currency: SchoolCurrency; amount: number }[]) {
  return `<div class="dp-arrears"><p>${escapePdfHtml(text)}</p>${groups.map((group) => `<strong class="dp-nowrap">${escapePdfHtml(formatCurrencyMoney(group.amount, group.currency))}</strong>`).join("")}</div>`;
}

export function dashboardPdfTransactionsTable(transactions: { id: string; type: string; label: string; amount: number; currency?: SchoolCurrency; date: string }[], labelHeader = "Libellé") {
  return `<table class="dp-table">
    <colgroup><col style="width:15%"><col style="width:19%"><col style="width:44%"><col style="width:22%"></colgroup>
    <thead><tr><th>Date</th><th>Type</th><th>${escapePdfHtml(labelHeader)}</th><th class="dp-right">Montant</th></tr></thead>
    <tbody>${transactions.length ? transactions.map((transaction) => `<tr><td class="dp-nowrap">${escapePdfHtml(formatDashboardPdfDate(transaction.date))}</td><td>${escapePdfHtml(transaction.type)}</td><td>${escapePdfHtml(transaction.label)}</td><td class="dp-right dp-nowrap" style="color:${transaction.amount >= 0 ? "#2a9d8f" : "#dc2626"}">${escapePdfHtml(`${transaction.amount >= 0 ? "+" : "-"}${transaction.currency ? formatCurrencyMoney(Math.abs(transaction.amount), transaction.currency) : "Monnaie inconnue"}`)}</td></tr>`).join("")
      : `<tr><td colspan="4">Aucune transaction pour cette période.</td></tr>`}</tbody>
  </table>`;
}

/** « Élèves par classe » : tableau compact, mêmes colonnes et mêmes totaux que l'écran. */
export function dashboardPdfClassTable(rows: (DashboardClassRow & { schoolName?: string })[], totals: { girls: number; boys: number; students: number }, withSchool = false) {
  const columns = withSchool ? 5 : 4;
  return `<table class="dp-table">
    <colgroup>${withSchool ? '<col style="width:40%"><col style="width:18%">' + '<col style="width:14%">'.repeat(3) : '<col style="width:46%">' + '<col style="width:18%">'.repeat(3)}</colgroup>
    <thead><tr>${withSchool ? "<th>École</th>" : ""}<th>Classe</th><th class="dp-center">Filles</th><th class="dp-center">Garçons</th><th class="dp-center">Total</th></tr></thead>
    <tbody>${rows.length ? rows.map((row) => `<tr>${withSchool ? `<td>${escapePdfHtml(row.schoolName ?? "")}</td>` : ""}<td>${escapePdfHtml(row.className)}</td><td class="dp-center">${formatCount(row.girls)}</td><td class="dp-center">${formatCount(row.boys)}</td><td class="dp-center">${formatCount(row.total)}</td></tr>`).join("")
      : `<tr><td colspan="${columns}">Aucune classe à afficher.</td></tr>`}
    <tr class="dp-total">${withSchool ? "<td></td>" : ""}<td>Totaux</td><td class="dp-center">${formatCount(totals.girls)}</td><td class="dp-center">${formatCount(totals.boys)}</td><td class="dp-center">${formatCount(totals.students)}</td></tr></tbody>
  </table>`;
}

export async function exportDashboardReportPdf({
  school, year, sectionLabel, dateLabel, transactionsDateLabel, recoveryRate, totalPayments, arrearsCollections,
  totalExpenses, cash, official, reduction, expected, formerPaid = 0, remaining, overpaid = 0, transactions,
  classRows, totalGirls, totalBoys, totalStudents, activeStudents, totalClasses, emptyClasses = 0, totalParents, administrators,
  cashiers, disciplineDirectors, feeProgressRows, transactionChartRows, transactionPeriodLabel,
}: {
  school: School;
  year: SchoolYear;
  sectionLabel: string;
  dateLabel: string;
  /** Jour (ou période) des « Transactions du jour », tel que filtré à l'écran. */
  transactionsDateLabel?: string;
  recoveryRate: number;
  totalPayments: number;
  arrearsCollections: { currency: SchoolCurrency; amount: number }[];
  totalExpenses: number;
  cash?: FinancialCash;
  official: number;
  reduction: number;
  expected: number;
  /** Lot 27c-2 : paiements d'anciens élèves (déjà inclus dans le prévu et l'encaissé). */
  formerPaid?: number;
  remaining: number;
  /** Trop-perçu des élèves (payé au-delà des frais de leur classe actuelle). */
  overpaid?: number;
  transactions: DashboardTransaction[];
  classRows: DashboardClassRow[];
  totalGirls: number;
  totalBoys: number;
  /** Total du tableau « Élèves par classe » : tous les élèves actifs, même sans sexe renseigné, comme à l'écran. */
  totalStudents: number;
  /** Carte « Élèves actifs » (nom du 16/12/2026) : le même chiffre que la carte de l'écran. */
  activeStudents?: number;
  totalClasses: number;
  /** Classes ouvertes sans élève, comprises dans « totalClasses ». */
  emptyClasses?: number;
  totalParents: number;
  administrators: number;
  cashiers: number;
  disciplineDirectors: number;
  feeProgressRows: DashboardFeeProgressRow[];
  transactionChartRows: DashboardPdfChartRow[];
  transactionPeriodLabel: string;
}) {
  const yearCurrency = resolveSchoolYearCurrency(year, school);
  if (transactions.some((transaction) => transaction.currency !== yearCurrency)) {
    throw new Error("Export impossible : une ancienne opération n'a pas la bonne monnaie. Contactez l'équipe Acadéa.");
  }
  const filters = [`Section : ${sectionLabel}`, `Dates : ${dateLabel}`, ...(transactionsDateLabel ? [`Transactions du jour : ${transactionsDateLabel}`] : []), `Graphique : ${transactionPeriodLabel}`];
  await renderAcadPdfPreview({ vectorText: true,
    filename: accueilPdfFilename(school.name), title: "Accueil – Résumé de l'école", school, year,
    subtitle: filters.join(" | "),
    generatedAtLabel: dashboardPdfGeneratedAt(new Date()),
    throwOnError: true,
    exactTextBaseline: true,
    sections: [
      dashboardPdfStyles,
      dashboardPdfBlock("Indicateurs", dashboardPdfSpheres([
        { label: "Élèves actifs", value: formatCount(activeStudents ?? totalStudents) },
        { label: emptyClasses > 0 ? `Nombre de classes (${emptyClassesLabel(emptyClasses)})` : "Nombre de classes", value: formatCount(totalClasses) },
        { label: `${ACTIVE_PARENTS_LABEL} (${ACTIVE_PARENTS_DETAIL})`, value: formatCount(totalParents) },
        { label: "Administrateurs", value: formatCount(administrators) },
        { label: "Caissiers", value: formatCount(cashiers) },
        { label: "Directeurs de discipline", value: formatCount(disciplineDirectors) },
      ])),
      // Lot Accueil : un seul titre « Indicateurs financiers » (celui du bloc), plus de titre répété dans la carte.
      dashboardPdfBlock("Indicateurs financiers", dashboardPdfKpi({
        title: "", recoveryRate, currency: yearCurrency, official, reduction, expected,
        paid: totalPayments, expenses: totalExpenses, remaining, formerPaid, overpaid,
      })),
      // Comme l'écran : un seul type de frais répéterait les montants du dessus.
      ...(feeProgressRows.length === 1 ? [] : [dashboardPdfBlock("", dashboardPdfFeeTable(feeProgressRows, yearCurrency))]),
      dashboardPdfBlock("", dashboardPdfFeeShareChart({ expected, paid: totalPayments, remaining, expenses: totalExpenses, cash }, yearCurrency)),
      ...(arrearsCollections.length ? [dashboardPdfBlock("", dashboardPdfArrearsBand("Arriérés encaissés pendant la période, hors recouvrement des frais de l'année", arrearsCollections))] : []),
      dashboardPdfBlock("Transactions du jour", dashboardPdfTransactionsTable(transactions)),
      dashboardPdfBlock("", `<div class="dp-chart"><h3>Entrées et sorties</h3>${dashboardPdfTransactionChart(transactionChartRows, yearCurrency, transactionPeriodLabel)}</div>`),
      pdfSection("Élèves par classe", dashboardPdfClassTable(classRows, { girls: totalGirls, boys: totalBoys, students: totalStudents }), { className: "dashboard-pdf" }),
    ],
  });
}
