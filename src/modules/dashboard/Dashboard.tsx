import { countLabel } from "../../utils/plural";
import { useEffect, useState } from "react";
import { usePersistentMemo } from "../../hooks/usePersistentMemo";
import { Download, Gavel, GraduationCap, School as SchoolIcon, ShieldCheck, Users, Wallet, X } from "lucide-react";
import "./accueilTelephone.css";
import { ResetFiltersButton } from "../../components/ui/ResetFiltersButton";
import { BlockSkeleton, FinancialKpiSkeleton, SphereGrid, type SphereItem } from "../../components/ui";
import { buildDashboardFinancialAggregates, buildDashboardTransactionDayRows, formerStudentPaymentsOfYear } from "../../utils/dashboardStats";
import { buildFinancialPies, financialPieAriaLabel, financialPieMessage, PIE_HEIGHT, PIE_WIDTH, type FinancialCash, type FinancialPieAmounts } from "../../utils/financialPies";
import { buildSchoolYearDataIndexes } from "../../utils/dataIndexes";
import { buildDashboardClassRows } from "../../utils/dashboardClassStats";
import { formatChartDate, getTransactionPeriodDates, matchesDateFilter } from "../../utils/dashboardDates";
import { buildDashboardCollectedArrears } from "../../utils/dashboardCollectedArrears";
import { sumCashReceived } from "../../utils/cashReceived";
import { collectedArrearsBandHeight } from "../../utils/collectedArrearsBand";
import { exportDashboardReportPdf, formatDashboardPdfDate, formerStudentsNote } from "../../utils/dashboardPdf";
import { expenseCategoryLabel } from "../../utils/expenseCategory";
import { formatCurrencyMoney, resolveSchoolYearCurrency, type SchoolCurrency } from "../../utils/currency";
import { CLASS_COUNT_TONE } from "../../utils/classFamilyTone";
import { feeRateLabelTone } from "../../utils/feeRateLabelTone";
import { buildCashFlowSummary, cashFlowSentence, CASH_FLOW_EMPTY_TEXT, formatCashFlowMoney } from "../../utils/cashFlowSummary";
import { hasCurrencyOutside } from "../../utils/operationCurrency";
import { sumMoney } from "../../utils/money";
import { useExpenseCurrencyResolution } from "../../hooks/useResolvedExpenseCurrencies";
import { formatCount } from "../../utils/numberFormat";
import { activeDashboardPersonnelCounts, activeParentCount } from "../../utils/dashboardPopulationStats";
import { ACTIVE_PARENTS_LABEL } from "../../utils/activeParentsLabel";
import { canonicalOperationalClasses, schoolClassesAreLive, subscribeToSchoolClasses } from "../../services/schoolSubclasses";
import { keepSchoolClasses, lastSchoolClasses, type SchoolClassesSnapshot } from "../../services/schoolClassesMemory";
import { getSchoolSections, schoolSectionLabels } from "../../utils/schoolConfig";
import { openClassCount } from "../../utils/operationalClasses.js";
import { formatStudentClassName, getClassSection } from "../../utils/studentClasses";
import { isArchivedStudent } from "../../utils/studentUtils";
import type { AppUser, CashInflow, Expense, FeeType, ParentProfile, Payment, School, SchoolClassRecord, SchoolSection, SchoolYear, Student } from "../../types";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { formatPercentFr } from "../../utils/percentFr";
import { ReliefAmounts, ReliefTable } from "./AccueilRelief";
import { recordedDateTime } from "../../utils/recordedTime";
import { usePhoneBack } from "../../components/ui/phoneBack";
import { Notice } from "../../components/ui/Notice";
import { ValueLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

type DashboardData = {
  students: Student[];
  parents: ParentProfile[];
  users: AppUser[];
  feeTypes: FeeType[];
  payments: Payment[];
  expenses: Expense[];
  cashInflows?: CashInflow[];
};

type DashboardProps = {
  data: DashboardData;
  school: School;
  year: SchoolYear;
  refreshing?: boolean;
  refreshError?: string;
};

export type TransactionPeriod = "today" | "last5" | "week";
export type TransactionChartItem = {
  id: string;
  kind: "payment" | "expense";
  type: string;
  label: string;
  amount: number;
  date: string;
  occurredAt?: string;
  status?: string;
  studentName?: string;
  className?: string;
  feeName?: string;
  agentName?: string;
};
export type TransactionChartRow = { date: string; label: string; payments: number; expenses: number; transactions: TransactionChartItem[] };

/** Deux camemberts plats, avec les montants des cartes du dessus. */
export function FinancialFeeShareChart({ amounts, formatAmount }: { amounts: FinancialPieAmounts; formatAmount: (value: number) => string }) {
  return (
    <section className="relief-camemberts" aria-label="Répartition des montants">
      {buildFinancialPies(amounts).map((pie) => (
        <div key={pie.title} className="relief-bloc flex flex-col gap-4">
          <h3 className="font-bold text-ink">{pie.title}</h3>
          {pie.message ? <p className="my-auto py-4 text-center text-sm text-slate-600">{financialPieMessage(pie.message, amounts, formatAmount)}</p> : <>
            <svg viewBox={`0 0 ${PIE_WIDTH} ${PIE_HEIGHT}`} className="mx-auto w-full max-w-[312px] text-ink" role="img" aria-label={financialPieAriaLabel(pie, formatAmount)}>
              {pie.slices.map((slice) => <path key={slice.color} d={slice.path} fill={slice.color} />)}
              {pie.slices.map((slice) => <text key={slice.color} x={slice.x} y={slice.y} dy="0.35em" textAnchor={slice.anchor} fontSize="14" fontWeight="700" fill={slice.textColor ?? "currentColor"}>{slice.text}</text>)}
            </svg>
            <dl className="grid gap-2 text-sm">
              {pie.legend.map((row) => (
                <div key={row.label} className="flex min-w-0 items-center justify-between gap-3">
                  <dt className="flex min-w-0 items-center gap-2 text-slate-500"><span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />{row.label}</dt>
                  <dd className="shrink-0 font-semibold text-ink">{formatAmount(row.amount)}</dd>
                </div>
              ))}
              <div className="flex min-w-0 items-center justify-between gap-3 border-t border-slate-200 pt-2 font-bold text-ink"><dt>{pie.total.label}</dt><dd className="shrink-0">{formatAmount(pie.total.amount)}</dd></div>
            </dl>
          </>}
          {pie.note && <p className="text-xs text-slate-500">{pie.note}</p>}
        </div>
      ))}
    </section>
  );
}

const transactionPeriodLabels: Record<TransactionPeriod, string> = {
  today: "Aujourd'hui",
  last5: "5 derniers jours",
  week: "Semaine en cours",
};

function toDateKey(date: Date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function formatChartTooltipDate(dateKey: string) {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" }).format(new Date(`${dateKey}T12:00:00`));
}

export function TransactionComboChart({
  rows,
  period,
  onPeriodChange,
  currency,
  title = "Entrées et sorties",
  formatAmount: formatAmountProp,
}: {
  rows: TransactionChartRow[];
  period: TransactionPeriod;
  onPeriodChange: (period: TransactionPeriod) => void;
  currency: SchoolCurrency;
  title?: string;
  formatAmount?: (value: number) => string;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const formatAmount = formatAmountProp ?? ((value: number) => formatCurrencyMoney(value, currency));
  // Modèle C « Entrées contre sorties » (choisi par Pacifique, 5/12/2026) : mêmes lignes par jour qu'avant,
  // une seule monnaie par bloc, calcul en centimes (buildCashFlowSummary).
  const summary = buildCashFlowSummary(rows);
  const signedAmount = (value: number) => formatCashFlowMoney(value, currency);
  const selectedRow = selectedDate ? rows.find((row) => row.date === selectedDate) : null;
  usePhoneBack(Boolean(selectedRow), () => setSelectedDate(null));
  const selectedTransactions = selectedRow ? [...selectedRow.transactions].sort((a, b) => (b.occurredAt ?? b.date).localeCompare(a.occurredAt ?? a.date)) : [];

  return (
    <section className="relief-bloc max-w-full" data-testid="cash-flow-chart">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <h3 className="min-w-0 break-words font-bold text-ink">{title}</h3>
        <ButtonBar className="relief-periodes grid min-w-0 grid-cols-3 text-xs font-semibold text-slate-600">
          {(Object.keys(transactionPeriodLabels) as TransactionPeriod[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setSelectedDate(null);
                onPeriodChange(item);
              }}
              className={`min-w-0 px-2 py-2 transition ${period === item ? "bg-ink text-white" : "hover:text-ink"}`}
            >
              {transactionPeriodLabels[item]}
            </button>
          ))}
        </ButtonBar>
      </div>
      {summary.empty ? (
        <p className="relief-ligne mt-4 p-3 text-sm text-slate-500">{CASH_FLOW_EMPTY_TEXT}</p>
      ) : (
        <div className="mt-4 grid min-w-0 gap-3.5">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm font-semibold">
            <span className="min-w-0 break-words text-emerald-700" data-testid="cash-flow-inflow">Entrées · {signedAmount(summary.inflow)}</span>
            <span className="min-w-0 break-words text-right text-red-600" data-testid="cash-flow-outflow">Sorties · {signedAmount(summary.outflow)}</span>
          </div>
          <div className="relief-creux relief-creux--double flex w-full" aria-hidden="true">
            {summary.inflow > 0 && <span className="bg-emerald-600" style={{ width: `${summary.inflowShare}%` }} />}
            {summary.outflow > 0 && <span className="flex-1 bg-red-600" />}
          </div>
          <div className="grid min-w-0 justify-items-center gap-1 text-center">
            <span className="text-sm text-slate-500">Il reste</span>
            <strong className={`max-w-full break-words text-2xl font-bold ${summary.balance < 0 ? "text-red-600" : "text-ink"}`} data-testid="cash-flow-balance">{signedAmount(summary.balance)}</strong>
            <span data-texte className="max-w-full break-words text-sm text-slate-600" data-testid="cash-flow-sentence">{cashFlowSentence(summary, currency)}</span>
          </div>
          <ul className="grid min-w-0 gap-1 border-t border-slate-100 pt-2" aria-label="Solde par jour">
            {summary.days.map((day) => {
              const dayTotal = day.inflow + day.outflow;
              const dayShare = dayTotal > 0 ? (day.inflow / dayTotal) * 100 : 0;
              return (
                <li key={day.date} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedDate(day.date)}
                    className="grid w-full min-w-0 grid-cols-[minmax(0,auto)_minmax(2.5rem,1fr)_minmax(0,auto)] items-center gap-2 rounded px-1 py-1.5 text-left text-sm transition hover:bg-slate-50"
                    aria-label={`Afficher les transactions du ${formatChartTooltipDate(day.date)}`}
                  >
                    <span className="min-w-0 truncate font-semibold text-slate-600">{day.label}</span>
                    <span className="relief-creux relief-creux--double flex min-w-0" aria-hidden="true">
                      {day.inflow > 0 && <span className="bg-emerald-600" style={{ width: `${dayShare}%` }} />}
                      {day.outflow > 0 && <span className="flex-1 bg-red-600" />}
                    </span>
                    <span className={`min-w-0 break-words text-right font-semibold ${day.balance < 0 ? "text-red-600" : "text-slate-600"}`}>{signedAmount(day.balance)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {selectedRow && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/30 px-4 py-6 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="grid max-h-[min(520px,calc(100vh-3rem))] w-full max-w-xl min-w-0 animate-[fadeIn_0.18s_ease-out] grid-rows-[auto_auto_minmax(0,1fr)] rounded border border-slate-200 bg-white p-4 text-sm shadow-2xl">
            <div className="flex min-w-0 items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <p className="break-words font-bold text-ink">{formatChartTooltipDate(selectedRow.date)}</p>
                <p className="text-xs text-slate-500">{countLabel(selectedTransactions.length, "transaction")}</p>
              </div>
              <button onClick={() => setSelectedDate(null)} type="button" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-ink" aria-label="Fermer le détail des transactions">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="my-3 grid gap-2 text-xs font-semibold text-slate-600 sm:grid-cols-2">
              <span className="rounded bg-mint/10 px-3 py-2">Encaissé : <strong className="text-mint">{formatAmount(selectedRow.payments)}</strong></span>
              <span className="rounded bg-red-50 px-3 py-2">Dépenses : <strong className="text-red-600">{formatAmount(selectedRow.expenses)}</strong></span>
            </div>
            <div className="min-h-0 max-h-56 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
              {selectedTransactions.length > 0 ? (
                selectedTransactions.map((transaction) => (
                  <div key={transaction.id} className="grid min-w-0 gap-2 rounded bg-slate-50 px-3 py-2">
                    <div className="flex min-w-0 items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className={`font-semibold ${transaction.kind === "payment" ? "text-mint" : "text-red-600"}`}>{transaction.type}</p>
                        <p className="break-words text-xs text-slate-700">{transaction.label || "Sans libellé"}</p>
                      </div>
                      <span className={transaction.kind === "payment" ? "shrink-0 font-bold text-mint" : "shrink-0 font-bold text-red-600"}>
                        {(transaction.kind === "payment" ? "+" : "-") + formatAmount(Math.abs(transaction.amount))}
                      </span>
                    </div>
                    <div className="grid gap-1 text-[11px] font-semibold text-slate-500">
                      {transaction.kind === "payment" ? (
                        <>
                          <span>Élève : {transaction.studentName ?? "Élève non renseigné"}</span>
                          <span>Classe : {transaction.className ?? "—"} · Frais : {transaction.feeName ?? "—"}</span>
                        </>
                      ) : (
                        <>
                          <span>Dépense : {transaction.label || "Sans motif"}</span>
                          <span>Agent : {transaction.agentName ?? "—"}</span>
                        </>
                      )}
                      <span>Date et heure : {recordedDateTime(transaction.occurredAt, transaction.date)}</span>
                      {transaction.status && <span>Statut : {transaction.status}</span>}
                    </div>
                  </div>
                ))
              ) : (
                <p className="rounded bg-slate-50 p-3 text-xs text-slate-500">Aucune transaction enregistrée pour ce jour.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

const NO_SCHOOL_CLASSES: SchoolClassRecord[] = [];

export function Dashboard({ data, school, year, refreshing = false, refreshError = "" }: DashboardProps) {
  const expenseResolution = useExpenseCurrencyResolution(data.expenses);
  const resolvedExpenses = expenseResolution.rows;
  const today = toDateKey(new Date());
  const [sectionFilter, setSectionFilter] = useState<"all" | SchoolSection>("all");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [dateFilterActive, setDateFilterActive] = useState(false);
  const [dateFilterError, setDateFilterError] = useState("");
  const [transactionPeriod, setTransactionPeriod] = useState<TransactionPeriod>("last5");
  const [pdfExportError, setPdfExportError] = useState("");
  // Petit lot n° 2 (22/12/2026) : les classes arrivent par un abonnement à part. Tant que la liste de CETTE
  // école et de CETTE année n'est pas arrivée, la carte « Nombre de classes » attend.
  // 25/12/2026 : la dernière liste reçue est gardée hors de l'écran ; au retour sur l'Accueil, le chiffre est là tout de suite.
  const [classesSnapshot, setClassesSnapshot] = useState<SchoolClassesSnapshot>(lastSchoolClasses);
  const classesScope = `${school.id}::${year.id}`;
  const classesReady = !schoolClassesAreLive() || classesSnapshot.scope === classesScope;
  const schoolClasses = classesReady ? classesSnapshot.items : NO_SCHOOL_CLASSES;
  const dashboardSectionChoices = usePersistentMemo(() => getSchoolSections(school), [school], "dashboard.dashboardSectionChoices");
  useEffect(() => {
    if (sectionFilter !== "all" && !dashboardSectionChoices.includes(sectionFilter)) {
      setSectionFilter("all");
    }
  }, [dashboardSectionChoices, sectionFilter]);
  useEffect(() => subscribeToSchoolClasses(
    school.id,
    year.id,
    (items) => setClassesSnapshot(keepSchoolClasses({ scope: `${school.id}::${year.id}`, items })),
    (error) => console.warn("Actualisation des classes du Dashboard indisponible.", error),
  ), [school.id, year.id]);
  const yearIndexes = usePersistentMemo(() => buildSchoolYearDataIndexes(data.students, data.feeTypes, data.payments), [data.students, data.feeTypes, data.payments], "dashboard.yearIndexes");
  const activeStudents = usePersistentMemo(() => data.students.filter((student) => !isArchivedStudent(student)), [data.students], "dashboard.activeStudents");
  const filteredStudents = usePersistentMemo(() => activeStudents.filter((student) => sectionFilter === "all" || getClassSection(student.className) === sectionFilter), [activeStudents, sectionFilter], "dashboard.filteredStudents");
  const filteredStudentIds = usePersistentMemo(() => new Set(filteredStudents.map((student) => student.id)), [filteredStudents], "dashboard.filteredStudentIds");
  // Règle unique « Parents actifs » (dashboardPopulationStats) : élève actif de la section choisie, compte non désactivé.
  const totalUniqueParents = usePersistentMemo(() => activeParentCount(data.parents, filteredStudents), [data.parents, filteredStudents], "dashboard.totalUniqueParents");
  const filteredPayments = usePersistentMemo(
    () =>
      data.payments.filter((payment) => {
        return filteredStudentIds.has(payment.studentId) && (!dateFilterActive || matchesDateFilter(payment.paidAt, startDate, endDate));
      }),
    [data.payments, dateFilterActive, endDate, filteredStudentIds, startDate],
  "dashboard.filteredPayments");
  const filteredExpenses = usePersistentMemo(
    () =>
      resolvedExpenses.filter((expense) => {
        const normalized = expense.spentAt.slice(0, 10);
        return sectionFilter === "all" && (!dateFilterActive || ((!startDate || normalized >= startDate) && (!endDate || normalized <= endDate)));
      }),
    [resolvedExpenses, dateFilterActive, endDate, sectionFilter, startDate],
  "dashboard.filteredExpenses");
  const filteredPaymentIndexes = usePersistentMemo(() => buildSchoolYearDataIndexes(filteredStudents, data.feeTypes, filteredPayments), [filteredStudents, data.feeTypes, filteredPayments], "dashboard.filteredPaymentIndexes");
  // Lot 27c-2 : paiements d'anciens élèves comptés à la fois dans le prévu et l'encaissé. Ils ne sont
  // rattachés à aucune section : le filtre de section les exclut, comme les dépenses.
  const yearCurrency = resolveSchoolYearCurrency(year, school);
  const formerPayments = usePersistentMemo(() => {
    const counted = new Set(activeStudents.map((student) => student.id));
    return formerStudentPaymentsOfYear(data.payments, year.id, counted).filter((payment) => !payment.currency || payment.currency === yearCurrency);
  }, [activeStudents, data.payments, year.id, yearCurrency], "dashboard.formerPayments");
  const filteredFormerPayments = usePersistentMemo(() => sectionFilter !== "all" ? [] : formerPayments.filter((payment) => {
    return !dateFilterActive || matchesDateFilter(payment.paidAt, startDate, endDate);
  }), [formerPayments, sectionFilter, dateFilterActive, startDate, endDate], "dashboard.filteredFormerPayments");
  const dashboardFinancialAggregates = usePersistentMemo(
    () => buildDashboardFinancialAggregates(filteredStudents, data.feeTypes, filteredPayments, filteredPaymentIndexes, filteredFormerPayments),
    [data.feeTypes, filteredPaymentIndexes, filteredPayments, filteredStudents, filteredFormerPayments],
  "dashboard.dashboardFinancialAggregates");
  const fullYearFinancialAggregates = usePersistentMemo(
    () => buildDashboardFinancialAggregates(activeStudents, data.feeTypes, data.payments, yearIndexes, formerPayments),
    [activeStudents, data.feeTypes, data.payments, yearIndexes, formerPayments],
  "dashboard.fullYearFinancialAggregates");
  const hasDashboardFinancialFilter = sectionFilter !== "all" || dateFilterActive;
  const activeFinancialAggregates = hasDashboardFinancialFilter ? dashboardFinancialAggregates : fullYearFinancialAggregates;
  const dashboardFinancialStats = activeFinancialAggregates.financialStats;
  const totalPayments = dashboardFinancialStats.paid;
  const currentCurrency = resolveSchoolYearCurrency(year, school);
  const hasUnreliableFinancialCurrency = hasCurrencyOutside([...data.payments, ...resolvedExpenses], currentCurrency);
  const financialVerificationReady = expenseResolution.status === "ready";
  // Vérification discrète : tant que les devises historiques sont vérifiées, des
  // squelettes gardent la place des chiffres concernés (aucun bandeau temporaire).
  const currencyPending = expenseResolution.status === "loading";
  const financialExportBlocked = !financialVerificationReady || hasUnreliableFinancialCurrency;
  const pdfExportBlocked = financialExportBlocked || refreshing || Boolean(refreshError);
  const transactionStartDate = dateFilterActive ? startDate : today;
  const transactionEndDate = dateFilterActive ? endDate : today;
  const arrearsCollections = usePersistentMemo(() => buildDashboardCollectedArrears(data.payments, {
    currentYearBySchoolId: new Map([[school.id, year.id]]),
    visibleStudentKeys: new Set([...filteredStudentIds].map((studentId) => `${school.id}:${studentId}`)),
    startDate: transactionStartDate,
    endDate: transactionEndDate,
    applicableCurrencies: [currentCurrency],
  }), [currentCurrency, data.payments, filteredStudentIds, school.id, transactionEndDate, transactionStartDate, year.id], "dashboard.arrearsCollections");
  const fullYearExpenses = usePersistentMemo(() => sumMoney(resolvedExpenses.map((expense) => expense.amount)), [resolvedExpenses], "dashboard.fullYearExpenses");
  const filteredExpensesTotal = usePersistentMemo(() => sumMoney(filteredExpenses.map((expense) => expense.amount)), [filteredExpenses], "dashboard.filteredExpensesTotal");
  const totalExpenses = hasDashboardFinancialFilter ? filteredExpensesTotal : fullYearExpenses;
  const cashReceived = usePersistentMemo(() => sumCashReceived(data.payments, data.cashInflows ?? [], {
    yearBySchoolId: new Map([[school.id, year.id]]), currency: currentCurrency, ...(dateFilterActive ? { startDate, endDate } : {}),
  }), [currentCurrency, data.cashInflows, data.payments, dateFilterActive, endDate, school.id, startDate, year.id], "dashboard.cashReceived");
  const cash: FinancialCash | undefined = refreshError ? undefined : { received: cashReceived, scope: sectionFilter !== "all" ? "section" : dateFilterActive ? "period" : "year" };
  const remaining = dashboardFinancialStats.remaining;
  const recoveryRate = dashboardFinancialStats.expected > 0 ? Math.round((totalPayments / dashboardFinancialStats.expected) * 100) : 0;
  const recoveryTone = recoveryRate >= 80 ? "text-mint bg-mint/10" : recoveryRate >= 50 ? "text-amber-700 bg-amber-100" : "text-red-700 bg-red-50";
  const feeProgressRows = activeFinancialAggregates.feeProgressRows;
  const totalActiveStudents = filteredStudents.length;
  const personnelCounts = usePersistentMemo(() => activeDashboardPersonnelCounts(data.users, school.id), [data.users, school.id], "dashboard.personnelCounts");
  const openClasses = usePersistentMemo(() => openClassCount(canonicalOperationalClasses(
    schoolClasses,
    activeStudents,
    school.id,
    year.id,
    sectionFilter === "all" ? undefined : [sectionFilter],
  ), activeStudents), [activeStudents, school.id, schoolClasses, sectionFilter, year.id], "dashboard.openClasses");
  const classDisplayRows = usePersistentMemo(
    () => buildDashboardClassRows(filteredStudents),
    [filteredStudents],
  "dashboard.classDisplayRows");
  const totalGirls = usePersistentMemo(() => classDisplayRows.reduce((sum, row) => sum + row.girls, 0), [classDisplayRows], "dashboard.totalGirls");
  const totalBoys = usePersistentMemo(() => classDisplayRows.reduce((sum, row) => sum + row.boys, 0), [classDisplayRows], "dashboard.totalBoys");
  // 07/12/2026 (décision de Pacifique) : « Totaux = tous les élèves actifs, même sans sexe renseigné » ;
  // somme de la colonne Total des classes, jamais filles + garçons.
  const totalStudents = usePersistentMemo(() => classDisplayRows.reduce((sum, row) => sum + row.total, 0), [classDisplayRows], "dashboard.totalStudents");
  const studentsById = yearIndexes.studentsById;
  const feeTypesById = yearIndexes.feeTypesById;
  const transactionPayments = usePersistentMemo(
    () =>
      data.payments.filter((payment) => {
        return filteredStudentIds.has(payment.studentId) && matchesDateFilter(payment.paidAt, transactionStartDate, transactionEndDate);
      }),
    [data.payments, filteredStudentIds, transactionEndDate, transactionStartDate],
  "dashboard.transactionPayments");
  const transactionExpenses = usePersistentMemo(
    () =>
      resolvedExpenses.filter((expense) => {
        const normalized = expense.spentAt.slice(0, 10);
        return sectionFilter === "all" && (!transactionStartDate || normalized >= transactionStartDate) && (!transactionEndDate || normalized <= transactionEndDate);
      }),
    [resolvedExpenses, sectionFilter, transactionEndDate, transactionStartDate],
  "dashboard.transactionExpenses");
  const transactions = usePersistentMemo(
    () =>
      [
        ...transactionPayments.map((payment) => ({ id: payment.id, type: "Paiement", label: payment.cashierName, amount: payment.amount, currency: payment.currency, date: payment.paidAt || "Sans date", occurredAt: payment.createdAt ?? payment.paidAt ?? "" })),
        ...transactionExpenses.map((expense) => ({ id: expense.id, type: "D\u00e9pense", label: expenseCategoryLabel(expense.category, expense.categoryDetail), amount: -expense.amount, currency: expense.currency, date: expense.spentAt, occurredAt: expense.createdAt ?? expense.spentAt })),
      ].sort((a, b) => (b.occurredAt ?? b.date).localeCompare(a.occurredAt ?? a.date)),
    [transactionExpenses, transactionPayments],
  "dashboard.transactions");
  // La date du jour fait partie des dépendances : après minuit, les dates sont recalculées.
  const chartDates = usePersistentMemo(() => getTransactionPeriodDates(transactionPeriod, new Date(`${today}T12:00:00`)), [transactionPeriod, today], "dashboard.chartDates");
  const transactionDayRows = usePersistentMemo(
    () =>
      buildDashboardTransactionDayRows({
        dates: chartDates,
        payments: data.payments,
        expenses: resolvedExpenses,
        studentIds: filteredStudentIds,
        includeExpenses: sectionFilter === "all",
      }),
    [chartDates, resolvedExpenses, data.payments, filteredStudentIds, sectionFilter],
  "dashboard.transactionDayRows");
  const transactionChartRows = usePersistentMemo(
    () =>
      transactionDayRows.map((row) => ({
        date: row.date,
        label: formatChartDate(row.date),
        payments: row.payments,
        expenses: row.expenses,
        transactions: [
          ...row.paymentsForDate.map((payment): TransactionChartItem => {
            const student = studentsById.get(payment.studentId);
            const fee = feeTypesById.get(payment.feeTypeId);
            return {
              id: payment.id,
              kind: "payment",
              type: "Paiement",
              label: student ? `${student.nom} ${student.postnom} ${student.prenom}`.trim() : "Élève non renseigné",
              amount: payment.amount,
              date: payment.paidAt,
              occurredAt: payment.createdAt ?? payment.paidAt,
              status: payment.receiptNumber ? `Reçu ${payment.receiptNumber}` : undefined,
              studentName: student ? `${student.nom} ${student.postnom} ${student.prenom}`.trim() : undefined,
              className: student ? formatStudentClassName(student) : undefined,
              feeName: fee?.name,
              agentName: payment.cashierName,
            };
          }),
          ...row.expensesForDate.map((expense): TransactionChartItem => ({
            id: expense.id,
            kind: "expense",
            type: "Dépense",
            label: expense.description || expenseCategoryLabel(expense.category, expense.categoryDetail),
            amount: expense.amount,
            date: expense.spentAt,
            occurredAt: expense.createdAt ?? expense.spentAt,
            agentName: expense.cashierName,
          })),
        ],
      })),
    [feeTypesById, studentsById, transactionDayRows],
  "dashboard.transactionChartRows");
  const sectionLabel = sectionFilter === "all" ? "Toutes les sections" : schoolSectionLabels[sectionFilter];
  const dateLabel = dateFilterActive ? (startDate ? formatDashboardPdfDate(startDate) : "D\u00e9but") + " au " + (endDate ? formatDashboardPdfDate(endDate) : "Fin") : "Année scolaire complète";
  const transactionsDateLabel = transactionStartDate === transactionEndDate ? formatDashboardPdfDate(transactionStartDate) : `${transactionStartDate ? formatDashboardPdfDate(transactionStartDate) : "Début"} au ${transactionEndDate ? formatDashboardPdfDate(transactionEndDate) : "Fin"}`;
  const formerPaid = dashboardFinancialStats.formerPaid ?? 0;
  // 25/12/2026 (demande de Pacifique) : plus de petite note sous les cartes (« dont N sans élèves », « avec un élève actif ») ;
  // le PDF les garde. Le chiffre des classes n'est donné que lorsque leur liste est arrivée.
  const cards: SphereItem[] = [
    { label: "\u00c9l\u00e8ves actifs", value: totalActiveStudents, tone: "bleu", icon: GraduationCap },
    { label: "Nombre de classes", value: classesReady ? openClasses.total : undefined, tone: "vert", icon: SchoolIcon },
    { label: ACTIVE_PARENTS_LABEL, value: totalUniqueParents, tone: "violet", icon: Users },
    { label: "Administrateurs", value: personnelCounts.school_admin, tone: "orange", icon: ShieldCheck },
    { label: "Caissiers", value: personnelCounts.cashier, tone: "ciel", icon: Wallet },
    { label: "Directeurs de discipline", value: personnelCounts.discipline_director, tone: "corail", icon: Gavel },
  ];

  function progressBarTone(rate: number) {
    if (rate >= 100) return "bg-emerald-700";
    if (rate >= 80) return "bg-emerald-400";
    if (rate >= 50) return "bg-orange-400";
    return "bg-red-500";
  }

  function exportDashboardPdf() {
    if (pdfExportBlocked) return;
    if (transactions.some((transaction) => transaction.currency !== currentCurrency)) {
      setPdfExportError("Export impossible : une ancienne opération n'a pas la bonne monnaie. Contactez l'équipe Acadéa.");
      return;
    }
    setPdfExportError("");
    void exportDashboardReportPdf({
      school,
      year,
      sectionLabel,
      dateLabel,
      transactionsDateLabel,
      recoveryRate,
      totalPayments,
      arrearsCollections,
      totalExpenses,
      cash,
      official: dashboardFinancialStats.official,
      reduction: dashboardFinancialStats.reduction,
      expected: dashboardFinancialStats.expected,
      formerPaid,
      remaining,
      overpaid: dashboardFinancialStats.overpaid ?? 0,
      transactions: transactions.map((transaction) => ({ ...transaction, currency: currentCurrency })),
      classRows: classDisplayRows,
      totalGirls,
      totalBoys,
      totalStudents,
      activeStudents: totalActiveStudents,
      totalClasses: openClasses.total,
      emptyClasses: openClasses.empty,
      totalParents: totalUniqueParents,
      administrators: personnelCounts.school_admin,
      cashiers: personnelCounts.cashier,
      disciplineDirectors: personnelCounts.discipline_director,
      feeProgressRows,
      transactionChartRows,
      transactionPeriodLabel: transactionPeriodLabels[transactionPeriod],
    }).catch((error) => setPdfExportError(userFacingError(error, "La génération du PDF a échoué.")));
  }

  function resetDashboardDateFilter() {
    const currentToday = toDateKey(new Date());
    setStartDate(currentToday);
    setEndDate(currentToday);
    setDateFilterActive(false);
    setDateFilterError("");
  }

  function updateDashboardDateFilter(boundary: "start" | "end", value: string) {
    const currentToday = toDateKey(new Date());
    if (value && value > currentToday) {
      setDateFilterError("Une date future n'est pas autorisée.");
      return;
    }

    setDateFilterError("");
    if (boundary === "start") {
      setStartDate(value);
    } else {
      setEndDate(value);
    }
    setDateFilterActive(true);
  }

  return (
    <section className="relief-page grid min-w-0">
      {/* Ordinateur (demande de Pacifique, 9/12/2026) : de 1024 à 1279 px, filtres et boutons sur UNE ligne sous le titre ;
          tablette verticale (petit lot n° 2, 22/12/2026) : la même ligne dès 640 px, les éléments se partagent la largeur (plus de trou à gauche de « PDF ») ;
          à 1280 px et plus, sur une ligne à droite du titre. */}
      <div className="flex min-w-0 flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-ink">Accueil</h1>
          <p className="text-sm text-slate-500">{"Statistiques limit\u00e9es \u00e0 l'ann\u00e9e scolaire s\u00e9lectionn\u00e9e."}</p>
        </div>
        <div data-testid="dashboard-date-controls" data-accueil-filtres data-accueil-une-ligne className="grid w-full min-w-0 max-w-full gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto] xl:w-auto xl:shrink-0 xl:grid-cols-[190px_140px_140px_auto_auto] min-[1440px]:grid-cols-[190px_150px_150px_auto_auto]">
          {/* Téléphone (24/12/2026) : tous ces filtres et « PDF » dans la barre commune, sur une ligne. */}
          <ButtonBar phoneOnly className="col-span-full">
          <select value={sectionFilter} onChange={(event) => setSectionFilter(event.target.value as typeof sectionFilter)} className="input">
            <option value="all">Toutes les sections</option>
            {dashboardSectionChoices.map((section) => (
              <option key={section} value={section}>{schoolSectionLabels[section]}</option>
            ))}
          </select>
          <div data-testid="dashboard-date-field" className="dashboard-date-field">
            <input
              aria-label="Date de début"
              value={startDate}
              onChange={(event) => updateDashboardDateFilter("start", event.target.value)}
              type="date"
              max={today}
              className="dashboard-date-input"
            />
          </div>
          <div data-testid="dashboard-date-field" className="dashboard-date-field">
            <input
              aria-label="Date de fin"
              value={endDate}
              onChange={(event) => updateDashboardDateFilter("end", event.target.value)}
              type="date"
              max={today}
              className="dashboard-date-input"
            />
          </div>
          {/* « Réinitialiser » — téléphone (16/12/2026) : l'icône seule, pour tenir sur une ligne avec les 2 dates et « PDF ».
              Même bouton que le Contrôle (components/ui/ResetFiltersButton). */}
          <ResetFiltersButton onClick={resetDashboardDateFilter} accueil />
          <button onClick={exportDashboardPdf} disabled={pdfExportBlocked} type="button" className="pdf-export-button w-full sm:w-auto">
            <Download className="h-4 w-4" /> PDF
          </button>
          </ButtonBar>
          <ErrorNotice error={dateFilterError} />
          <ErrorNotice error={pdfExportError} onRetry={exportDashboardPdf} />
        </div>
      </div>
      {expenseResolution.status === "error" && <Notice tone="error" role="alert">Vérification des devises indisponible : {expenseResolution.message}</Notice>}
      {financialVerificationReady && hasUnreliableFinancialCurrency && <Notice tone="error" role="alert">Les chiffres ne peuvent pas s'afficher : une ancienne opération n'a pas la bonne monnaie. Contactez l'équipe Acadéa.</Notice>}

      <SphereGrid items={cards} memory={`ecole|${classesScope}|${sectionFilter}`} />

      {currencyPending ? <FinancialKpiSkeleton /> : !financialExportBlocked && <>
      <div className="relief-bloc">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-bold text-ink">Indicateurs financiers</h2>
            <p className="text-sm text-slate-500">Recouvrement selon les filtres sélectionnés.</p>
          </div>
          <span className={"relief-etiquette text-sm font-bold " + recoveryTone}>{formatPercentFr(recoveryRate)}{" recouvr\u00e9"}</span>
        </div>
        <div className="relief-creux mt-4">
          <div className={progressBarTone(recoveryRate)} style={{ width: Math.min(100, recoveryRate) + "%" }} />
        </div>
        {/* Les 6 montants, sans icône (décision de Pacifique, 10/12/2026), 3 par ligne sur téléphone. */}
        <ReliefAmounts items={[
          ["Officiel", formatCurrencyMoney(dashboardFinancialStats.official, currentCurrency)],
          ["Réductions", formatCurrencyMoney(dashboardFinancialStats.reduction, currentCurrency)],
          ["Net exigible", formatCurrencyMoney(dashboardFinancialStats.expected, currentCurrency)],
          ["Frais encaissés", formatCurrencyMoney(totalPayments, currentCurrency)],
          ["Dépenses", formatCurrencyMoney(totalExpenses, currentCurrency)],
          ["Reste à payer", formatCurrencyMoney(remaining, currentCurrency)],
        ]} phoneThree />
        {formerPaid > 0 && <p className="mt-3.5 rounded bg-slate-100 px-2.5 py-1.5 text-sm text-slate-700">{formerStudentsNote(formatCurrencyMoney(formerPaid, currentCurrency))}</p>}
        {(dashboardFinancialStats.overpaid ?? 0) > 0 && <Notice tone="wait" className="mt-3.5">Trop-perçu des élèves : {formatCurrencyMoney(dashboardFinancialStats.overpaid ?? 0, currentCurrency)}</Notice>}
        {/* Un seul type de frais : son détail répéterait les cases du dessus. */}
        {feeProgressRows.length !== 1 && <div className="relief-liste grid">
          {feeProgressRows.map((row) => (
            <div key={row.name} className="relief-frais">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-ink">{row.name}</p>
                  <p className="break-words text-xs text-slate-500">Toutes les classes confondues</p>
                </div>
                <span className={`shrink-0 self-start rounded px-2 py-1 text-xs font-bold ${feeRateLabelTone(row.rate)}`}>{formatPercentFr(row.rate)}</span>
              </div>
              <div className="relief-creux mt-3">
                <div className={progressBarTone(row.rate)} style={{ width: Math.min(100, row.rate) + "%" }} />
              </div>
              <div className="relief-frais-montants">
                <span className="text-slate-500">Officiel<strong className="text-ink">{formatCurrencyMoney(row.official ?? row.expected, currentCurrency)}</strong></span>
                <span className="text-slate-500">Réductions<strong className="text-ink">{formatCurrencyMoney(row.reduction ?? 0, currentCurrency)}</strong></span>
                <span className="text-slate-500">Net exigible<strong className="text-ink">{formatCurrencyMoney(row.expected, currentCurrency)}</strong></span>
                <span className="text-slate-500">Payé<strong className="text-ink">{formatCurrencyMoney(row.paid, currentCurrency)}</strong></span>
                <span className="text-slate-500">Solde<strong className="text-ink">{formatCurrencyMoney(row.remaining, currentCurrency)}</strong></span>
              </div>
            </div>
          ))}
          {feeProgressRows.length === 0 && <p className="relief-ligne p-3 text-sm text-slate-500">Aucun frais applicable pour les filtres sélectionnés.</p>}
        </div>}
      </div>
      <FinancialFeeShareChart amounts={{ expected: dashboardFinancialStats.expected, paid: totalPayments, remaining, expenses: totalExpenses, cash }} formatAmount={(value) => formatCurrencyMoney(value, currentCurrency)} />
      </>}
      {refreshing ? arrearsCollections.length > 0 && <BlockSkeleton label="Chargement des arriérés encaissés…" height={collectedArrearsBandHeight(arrearsCollections.length)} />
        : refreshError ? <Notice tone="error" role="alert">Arriérés encaissés non confirmés.</Notice>
        : arrearsCollections.length > 0 && <div data-testid="collected-arrears-band" className="relief-bande border border-amber-200 bg-amber-50 p-3 text-sm">
        <p className="font-semibold">Arriérés encaissés pendant la période, hors recouvrement des frais de l'année</p>
        {arrearsCollections.map((group) => <p key={group.currency}>{formatCurrencyMoney(group.amount, group.currency)}</p>)}
      </div>}

      <div className="relief-bloc">
        <h2 className="mb-3 font-bold text-ink">Transactions du jour</h2>
        <div className="max-h-80 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
          {transactions.map((transaction) => (
            <div key={transaction.id} className="flex min-w-0 items-center justify-between gap-3 relief-ligne p-3 text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{transaction.type}</p>
                <p className="break-words text-xs text-slate-500">{transaction.label} | {formatDashboardPdfDate(transaction.date)}</p>
              </div>
              <span className={transaction.amount >= 0 ? "shrink-0 font-bold text-mint" : "shrink-0 font-bold text-red-600"}>
                {transaction.currency === "CDF" || transaction.currency === "USD"
                  ? (transaction.amount >= 0 ? "+" : "-") + formatCurrencyMoney(Math.abs(transaction.amount), transaction.currency)
                  : currencyPending ? <ValueLoading label="Chargement de la monnaie…" shortLabel="Monnaie…" /> : "Monnaie inconnue"}
              </span>
            </div>
          ))}
          {transactions.length === 0 && <p className="relief-ligne p-3 text-sm text-slate-500">{"Aucune transaction pour cette p\u00e9riode."}</p>}
        </div>
      </div>
      {currencyPending ? <div className="relief-bloc"><BlockSkeleton className="h-64" label="Chargement des entrées et sorties…" /></div> : !financialExportBlocked &&
        <TransactionComboChart rows={transactionChartRows} period={transactionPeriod} onPeriodChange={setTransactionPeriod} currency={currentCurrency} formatAmount={(value) => formatCurrencyMoney(value, currentCurrency)} />}

      <div className="relief-bloc">
        <h2 className="font-bold text-ink">{"\u00c9l\u00e8ves par classe"}</h2>
        <ReliefTable><div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2">Classe</th>
                <th className="py-2">Filles</th>
                <th className="py-2">{"Gar\u00e7ons"}</th>
                <th className="py-2">Total</th>
              </tr>
            </thead>
            <tbody>
              {classDisplayRows.map((row) => (
                <tr key={row.className} className="border-t border-slate-100">
                  <td className="py-2 font-semibold text-ink">{row.className}</td>
                  <td className={`py-2 ${CLASS_COUNT_TONE}`}>{formatCount(row.girls)}</td>
                  <td className={`py-2 ${CLASS_COUNT_TONE}`}>{formatCount(row.boys)}</td>
                  <td className={`py-2 ${CLASS_COUNT_TONE}`}>{formatCount(row.total)}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-200 bg-slate-50 font-bold text-ink">
                <td className="py-2">Totaux</td>
                <td className="py-2">{formatCount(totalGirls)}</td>
                <td className="py-2">{formatCount(totalBoys)}</td>
                <td className="py-2">{formatCount(totalStudents)}</td>
              </tr>
            </tbody>
          </table>
        </div></ReliefTable>
      </div>
    </section>
  );
}
