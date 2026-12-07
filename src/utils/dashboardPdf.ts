import type { School, SchoolYear } from "../types";
import type { DashboardFeeProgressRow, DashboardFeeShare } from "./dashboardStats";
import { accueilPdfFilename } from "./accueilPdfFilename";
import { escapePdfHtml, pdfInfoGrid, pdfSection, renderAcadPdfPreview } from "./pdf";
import { formatCurrencyMoney, resolveSchoolYearCurrency, type SchoolCurrency } from "./currency";
import { buildCashFlowSummary, cashFlowSentence, CASH_FLOW_EMPTY_TEXT, formatCashFlowMoney } from "./cashFlowSummary";
import { formatCount } from "./numberFormat";
import { sumMoney } from "./money";
import { formatPercentFr } from "./percentFr";
import { SPHERE_TONES, type SphereTone } from "./sphereTones";

/** Date de génération des PDF de l'Accueil, sans les secondes : « 07/12/2026 14:23 » (en haut et en bas de page). */
export function dashboardPdfGeneratedAt(date: Date) {
  return date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

type DashboardTransaction = { id: string; type: string; label: string; amount: number; currency: SchoolCurrency; date: string };
export type DashboardPdfChartRow = { date: string; label: string; payments: number; expenses: number };
type DashboardClassRow = { className: string; girls: number; boys: number; total: number };
const chartColors = ["#2563eb", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#06b6d4", "#84cc16", "#f97316"];

/** Sphères du PDF : mêmes couleurs et même ordre que les 6 cartes de l'écran, sans animation.
 * Seulement des dégradés CSS : html2canvas les dessine nets, à la taille de l'impression.
 * Il rapproche du milieu le centre d'un dégradé ovale : « -4 % » place la lumière vers 18 % du haut dans le PDF. */
const pdfSphereTones: SphereTone[] = ["bleu", "vert", "violet", "orange", "ciel", "corail"];
const pdfSphereColors = pdfSphereTones.map((tone, index) => {
  const [light, base, edge] = SPHERE_TONES[tone];
  return `.acadea-pdf .dashboard-pdf .dp-spheres .info-box:nth-child(${index + 1}) strong { background: radial-gradient(ellipse 22% 13% at 33% -4%, rgba(255,255,255,0.8), rgba(255,255,255,0)), radial-gradient(circle at 31% 25%, ${light} 0%, ${base} 30%, ${base} 48%, ${edge} 100%), ${base}; }`;
}).join(" ");

/** Les 6 chiffres de l'Accueil, dans les mêmes sphères que l'écran. */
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
  .acadea-pdf .dashboard-pdf .dp-spheres { gap: 16px 10px; margin: 12px 0 6px; }
  .acadea-pdf .dashboard-pdf .dp-spheres .info-box { position: relative; min-height: 0; padding: 0 0 12px; border: 0; background: none; text-align: center; }
  .acadea-pdf .dashboard-pdf .dp-spheres .info-box span { display: block; margin: 0 0 8px; color: #475569; font-size: 10.5px; font-weight: 600; line-height: 14px; text-transform: none; letter-spacing: normal; }
  .acadea-pdf .dashboard-pdf .dp-spheres .info-box strong { position: relative; display: block; width: 84px; height: 84px; margin: 0 auto; border-radius: 42px; color: #ffffff; font-size: 20px; font-weight: 700; line-height: 84px; text-align: center; white-space: nowrap; overflow-wrap: normal; }
  .acadea-pdf .dashboard-pdf .dp-spheres .info-box::after { content: ""; position: absolute; bottom: 3px; left: 50%; width: 70px; height: 18px; margin-left: -35px; background: radial-gradient(ellipse 50% 50% at 50% 50%, rgba(30,41,59,0.3), rgba(30,41,59,0)); }
  ${pdfSphereColors}
  .acadea-pdf .dashboard-pdf.pdf-section { margin-bottom: 12px; }
  .acadea-pdf .dashboard-pdf .dp-nowrap, .acadea-pdf .dashboard-pdf .dp-nowrap * { white-space: nowrap !important; overflow-wrap: normal !important; word-break: keep-all !important; }
  .acadea-pdf .dashboard-pdf .dp-kpi { border: 1px solid #dbe4ef; border-radius: 10px; background: #fbfcfe; padding: 10px 14px; }
  .acadea-pdf .dashboard-pdf .dp-kpi-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .acadea-pdf .dashboard-pdf .dp-kpi-head p { margin: 0; color: #64748b; font-size: 9px; }
  .acadea-pdf .dashboard-pdf .dp-badge { font-size: 11px; font-weight: 800; padding: 4px 11px; border-radius: 12px; }
  .acadea-pdf .dashboard-pdf .dp-bar { height: 10px; background: #e8eef5; border-radius: 5px; margin: 8px 0 10px; overflow: hidden; }
  .acadea-pdf .dashboard-pdf .dp-bar i { display: block; height: 10px; border-radius: 5px; }
  .acadea-pdf .dashboard-pdf .dp-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .acadea-pdf .dashboard-pdf .dp-metric { background: #ffffff; border: 1px solid #dbe4ef; border-radius: 8px; padding: 7px 10px; }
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
  .acadea-pdf .dashboard-pdf .dp-share { display: flex; gap: 14px; align-items: center; margin-top: 6px; background: #fbfcfe; border: 1px solid #dbe4ef; border-radius: 10px; padding: 6px 14px; }
  .acadea-pdf .dashboard-pdf .dp-share ul { flex: 1; list-style: none; margin: 0; padding: 0; }
  .acadea-pdf .dashboard-pdf .dp-share li { display: flex; justify-content: space-between; gap: 8px; font-size: 9.5px; background: #ffffff; border: 1px solid #eef2f7; border-radius: 6px; padding: 3px 6px; margin-bottom: 6px; }
  .acadea-pdf .dashboard-pdf .dp-share li:last-child { margin-bottom: 0; }
  .acadea-pdf .dashboard-pdf .dp-dot { display: inline-block; width: 8px; height: 8px; border-radius: 4px; margin-right: 5px; }
  .acadea-pdf .dashboard-pdf .dp-arrears { border: 1px solid #fde68a; background: #fffbeb; padding: 8px 10px; font-size: 10.5px; }
  .acadea-pdf .dashboard-pdf .dp-arrears p { margin: 0; }
  .acadea-pdf .dashboard-pdf .dp-arrears strong { display: block; margin-top: 2px; }
  .acadea-pdf .dashboard-pdf .dp-chart { border: 1px solid #e2e8f0; border-radius: 10px; background: #fbfcfe; padding: 8px; margin-top: 8px; }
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
  return `Dont paiements d'anciens élèves : ${formattedAmount} (déjà compris dans « Net exigible » et dans « Frais de l'année encaissés »).`;
}

export function dashboardPdfKpi({ title, recoveryRate, currency, official, reduction, expected, paid, expenses, remaining, formerPaid = 0, overpaid = 0, cashInflows }: {
  title: string; recoveryRate: number; currency: SchoolCurrency; official: number; reduction: number; expected: number; paid: number;
  expenses: number; remaining: number; formerPaid?: number; overpaid?: number; cashInflows?: number;
}) {
  const amount = (value: number) => formatCurrencyMoney(value, currency);
  const colors = recoveryColors(recoveryRate);
  const metrics = [
    ["Officiel", official], ["Réductions", reduction], ["Net exigible", expected],
    ["Frais de l'année encaissés", paid], ["Dépenses", expenses], ["Reste", remaining],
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

/** Comme l'écran : un anneau avec le total au centre, puis la liste des montants. */
export function dashboardPdfFeeShareChart(rows: DashboardFeeShare[], currency: SchoolCurrency) {
  if (!rows.length) return `<div class="dp-share" aria-label="Répartition des montants"><p>Aucun montant encaissé pour cette sélection.</p></div>`;
  const total = sumMoney(rows.map((row) => row.amount));
  const circumference = 2 * Math.PI * 46;
  let offset = 0;
  const color = (row: DashboardFeeShare, index: number) => row.color && /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : chartColors[index % chartColors.length];
  const arcs = rows.map((row, index) => {
    const length = Math.max(0, Math.min(100, row.percentage)) / 100 * circumference;
    const arc = `<circle cx="60" cy="60" r="46" fill="none" stroke="${color(row, index)}" stroke-width="12" stroke-dasharray="${length.toFixed(2)} ${(circumference - length).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 60 60)"/>`;
    offset += length;
    return arc;
  }).join("");
  return `<div class="dp-share" aria-label="Répartition des montants">
    <svg width="120" height="120" viewBox="0 0 120 120"><circle cx="60" cy="60" r="46" fill="none" stroke="#e2e8f0" stroke-width="12"/>${arcs}<text x="60" y="56" text-anchor="middle" font-size="9" fill="#64748b">Total</text><text x="60" y="69" text-anchor="middle" font-size="7.2" font-weight="700" fill="#14213d">${escapePdfHtml(formatCurrencyMoney(total, currency))}</text></svg>
    <ul>${rows.map((row, index) => `<li><span><span class="dp-dot" style="background:${color(row, index)}"></span>${escapePdfHtml(row.name)}</span><strong class="dp-nowrap">${escapePdfHtml(`${formatCurrencyMoney(row.amount, currency)} · ${formatPercentFr(row.percentage, 1)}`)}</strong></li>`).join("")}</ul>
  </div>`;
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
  totalExpenses, official, reduction, expected, formerPaid = 0, remaining, overpaid = 0, transactions,
  classRows, totalGirls, totalBoys, totalStudents, activeStudents, totalClasses, totalParents, administrators,
  cashiers, disciplineDirectors, feeProgressRows, feeShares, transactionChartRows, transactionPeriodLabel,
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
  /** Carte « Nombre total d'élèves » : élèves actifs, le même chiffre que la carte de l'écran. */
  activeStudents?: number;
  totalClasses: number;
  totalParents: number;
  administrators: number;
  cashiers: number;
  disciplineDirectors: number;
  feeProgressRows: DashboardFeeProgressRow[];
  feeShares: DashboardFeeShare[];
  transactionChartRows: DashboardPdfChartRow[];
  transactionPeriodLabel: string;
}) {
  const yearCurrency = resolveSchoolYearCurrency(year, school);
  if (transactions.some((transaction) => transaction.currency !== yearCurrency)) {
    throw new Error("Export impossible : une ancienne opération n'a pas la bonne monnaie. Contactez l'équipe Acadéa.");
  }
  const filters = [`Section : ${sectionLabel}`, `Dates : ${dateLabel}`, ...(transactionsDateLabel ? [`Transactions du jour : ${transactionsDateLabel}`] : []), `Graphique : ${transactionPeriodLabel}`];
  await renderAcadPdfPreview({
    filename: accueilPdfFilename(school.name), title: "Accueil – Résumé de l'école", school, year,
    subtitle: filters.join(" | "),
    generatedAtLabel: dashboardPdfGeneratedAt(new Date()),
    throwOnError: true,
    exactTextBaseline: true,
    sections: [
      dashboardPdfStyles,
      dashboardPdfBlock("Indicateurs", dashboardPdfSpheres([
        { label: "Nombre total d'élèves", value: formatCount(activeStudents ?? totalStudents) },
        { label: "Nombre de classes", value: formatCount(totalClasses) },
        { label: "Nombre total de parents", value: formatCount(totalParents) },
        { label: "Administrateurs", value: formatCount(administrators) },
        { label: "Caissiers", value: formatCount(cashiers) },
        { label: "Directeurs de discipline", value: formatCount(disciplineDirectors) },
      ])),
      // Lot Accueil : un seul titre « Indicateurs financiers » (celui du bloc), plus de titre répété dans la carte.
      dashboardPdfBlock("Indicateurs financiers", dashboardPdfKpi({
        title: "", recoveryRate, currency: yearCurrency, official, reduction, expected,
        paid: totalPayments, expenses: totalExpenses, remaining, formerPaid, overpaid,
      })),
      dashboardPdfBlock("", dashboardPdfFeeTable(feeProgressRows, yearCurrency)),
      dashboardPdfBlock("", dashboardPdfFeeShareChart(feeShares, yearCurrency)),
      ...(arrearsCollections.length ? [dashboardPdfBlock("", dashboardPdfArrearsBand("Arriérés encaissés pendant la période, hors recouvrement des frais de l'année", arrearsCollections))] : []),
      dashboardPdfBlock("Transactions du jour", dashboardPdfTransactionsTable(transactions)),
      dashboardPdfBlock("", `<div class="dp-chart"><h3>Entrées et sorties</h3>${dashboardPdfTransactionChart(transactionChartRows, yearCurrency, transactionPeriodLabel)}</div>`),
      pdfSection("Élèves par classe", dashboardPdfClassTable(classRows, { girls: totalGirls, boys: totalBoys, students: totalStudents }), { className: "dashboard-pdf" }),
    ],
  });
}
