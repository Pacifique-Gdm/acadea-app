import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { resolveApplicableArrearsCurrencies } from "../../utils/arrearsCurrencies";
import { Download } from "lucide-react";
import { BlockSkeleton, FinancialKpiSkeleton, SphereGrid, type SphereItem } from "../../components/ui";
import { useExpenseCurrencyResolution } from "../../hooks/useResolvedExpenseCurrencies";
import type { CoordinationDashboardReadModel } from "../../services/coordinationReadModel";
import type { AppUser, Coordination, School, SchoolSection } from "../../types";
import { buildDashboardTransactionDayRows } from "../../utils/dashboardStats";
import { formatChartDate, getTransactionPeriodDates } from "../../utils/dashboardDates";
import { buildDashboardCollectedArrears } from "../../utils/dashboardCollectedArrears";
import { sumCashReceived } from "../../utils/cashReceived";
import type { FinancialCash } from "../../utils/financialPies";
import { collectedArrearsBandHeight } from "../../utils/collectedArrearsBand";
import { buildCoordinationDashboardStats, type DashboardCurrency, coordinationYearExclusions } from "../../utils/coordinationDashboardStats";
import { coordinationSummaryFigures, summaryWindowKey, type CoordinationSummaryState, type SummaryWindow } from "../../utils/coordinationSummaryFigures";
import { formatCurrencyMoney, resolveSchoolCurrency } from "../../utils/currency";
import { expenseCategoryLabel } from "../../utils/expenseCategory";
import { cashInflowNatureLabel } from "../../utils/cashInflowCategory";
import { formatCount } from "../../utils/numberFormat";
import { ACTIVE_PARENTS_LABEL } from "../../utils/activeParentsLabel";
import { loadCoordinationActiveParentCounts, type CoordinationActiveParentCounts } from "../../services/coordinationActiveParents";
import { getSchoolSections, schoolSectionLabels } from "../../utils/schoolConfig";
import {
  FinancialFeeShareChart,
  TransactionComboChart,
  type TransactionChartItem,
  type TransactionPeriod,
} from "../dashboard/Dashboard";
import { ReliefAmounts, ReliefTable } from "../dashboard/AccueilRelief";
import { exportCoordinationDashboardPdf } from "./coordinationDashboardPdf";
import { formatDashboardPdfDate, formerStudentsNote } from "../../utils/dashboardPdf";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { formatPercentFr } from "../../utils/percentFr";
import { CLASS_COUNT_TONE } from "../../utils/classFamilyTone";
import { feeRateLabelTone } from "../../utils/feeRateLabelTone";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { Notice } from "../../components/ui/Notice";
import { ValueLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

function dateKey(date: Date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function formatCurrency(value: number, currency: DashboardCurrency) {
  return formatCurrencyMoney(value, currency);
}

function progressTone(rate: number) {
  if (rate >= 100) return "bg-emerald-700";
  if (rate >= 80) return "bg-emerald-400";
  if (rate >= 50) return "bg-orange-400";
  return "bg-red-500";
}

export function CoordinationDashboard({
  coordination,
  schools,
  selectedSchoolId,
  onSchoolChange,
  user,
  model,
  loading: loadingProp,
  loadError,
  onRetry,
  summary,
  summaryFallback,
  onSummaryWindowChange,
  onSummaryRefused,
}: {
  coordination: Coordination;
  schools: School[];
  selectedSchoolId: string;
  onSchoolChange: (schoolId: string) => void;
  user: AppUser;
  model: CoordinationDashboardReadModel;
  loading: boolean;
  loadError: string;
  /** Relance la lecture de la supervision (flèche ↻ de l'en-tête). */
  onRetry?: () => void;
  /** Lot A, choix A : résumés lus (interrupteur de bascule posé) ; absent = calcul actuel, inchangé. */
  summary?: CoordinationSummaryState | null;
  /** Retour au calcul actuel en cours : squelettes, jamais de chiffres partiels. */
  summaryFallback?: boolean;
  onSummaryWindowChange?: (window: SummaryWindow) => void;
  onSummaryRefused?: () => void;
}) {
  const today = dateKey(new Date());
  const [sectionFilter, setSectionFilter] = useState<"all" | SchoolSection>("all");
  const [typedStartDate, setStartDate] = useState(today);
  const [typedEndDate, setEndDate] = useState(today);
  const [typedDateFilterActive, setDateFilterActive] = useState(false);
  const [dateFilterError, setDateFilterError] = useState("");
  const [transactionPeriod, setTransactionPeriod] = useState<TransactionPeriod>("last5");
  const [pdfExportError, setPdfExportError] = useState("");
  const typedWindow = useMemo<SummaryWindow>(() => ({ dateFilterActive: typedDateFilterActive, startDate: typedStartDate, endDate: typedEndDate, today }), [typedDateFilterActive, typedEndDate, typedStartDate, today]);
  useEffect(() => { onSummaryWindowChange?.(typedWindow); }, [onSummaryWindowChange, typedWindow]);
  // Mode résumés : les chiffres suivent la période réellement lue ; une nouvelle période s'affiche une fois lue.
  const shownWindow = summary?.window ?? typedWindow;
  const summaryPending = Boolean(summary) && summaryWindowKey(summary!.window) !== summaryWindowKey(typedWindow);
  const { dateFilterActive, startDate, endDate } = shownWindow;
  // Lot A, choix A : effectifs, classes, parents et indicateurs financiers viennent des résumés ; listes, graphique,
  // personnel et arriérés viennent des lignes de la période (mêmes fonctions que le calcul actuel).
  const summaryFigures = useMemo(() => {
    if (!summary) return null;
    const shown = selectedSchoolId ? schools.filter((school) => school.id === selectedSchoolId) : schools;
    const excluded = new Set(coordinationYearExclusions(shown, model.schoolYears, coordination.referenceSchoolYear).map((item) => item.schoolId));
    const alignedSchoolIds = shown.filter((school) => !excluded.has(school.id)).map((school) => school.id);
    // Aucune école comptée : rien à lire dans les résumés, le calcul actuel n'affiche aucun chiffre.
    if (!alignedSchoolIds.length) return undefined;
    return coordinationSummaryFigures({ schools: shown, schoolYears: model.schoolYears, alignedSchoolIds, summary, section: sectionFilter });
  }, [coordination.referenceSchoolYear, model.schoolYears, schools, sectionFilter, selectedSchoolId, summary]);
  // Garde-fou refusé : retour au calcul actuel ; en attendant, squelettes (jamais de chiffres partiels).
  const summaryRefused = summaryFigures === null && Boolean(summary);
  useEffect(() => { if (summaryRefused) onSummaryRefused?.(); }, [onSummaryRefused, summaryRefused]);
  const loading = loadingProp || summaryPending || summaryRefused || Boolean(summaryFallback);
  const expenseResolution = useExpenseCurrencyResolution(model.expenses);
  const resolvedExpenses = expenseResolution.rows;
  const financialVerificationReady = !loading && !loadError && expenseResolution.status === "ready";
  // Premier chargement : rien n'est encore connu, des squelettes gardent la place.
  // Actualisations suivantes : les derniers chiffres vérifiés restent affichés sans
  // bandeau temporaire ; l'export PDF reste bloqué jusqu'à la confirmation.
  const loadedOnce = useRef(false);
  if (!loading && !loadError) loadedOnce.current = true;
  const firstLoad = (!loadedOnce.current || summaryRefused || Boolean(summaryFallback)) && !loadError;
  const currencyPending = !loadError && (firstLoad || expenseResolution.status === "loading");
  const displayVerified = !loadError && !firstLoad && expenseResolution.status === "ready";
  const financialModel = useMemo(() => ({ ...model, expenses: resolvedExpenses }), [model, resolvedExpenses]);
  const scopedSchools = useMemo(() => selectedSchoolId ? schools.filter((school) => school.id === selectedSchoolId) : schools, [schools, selectedSchoolId]);

  const sectionChoices = useMemo(() => [...new Set(scopedSchools.flatMap((school) => getSchoolSections(school)))], [scopedSchools]);
  useEffect(() => {
    if (sectionFilter !== "all" && !sectionChoices.includes(sectionFilter)) setSectionFilter("all");
  }, [sectionChoices, sectionFilter]);

  const baseStats = useMemo(() => buildCoordinationDashboardStats(scopedSchools, financialModel, {
    referenceSchoolYear: coordination.referenceSchoolYear,
    section: sectionFilter,
    dateFilterActive,
    startDate,
    endDate,
  }), [coordination.referenceSchoolYear, dateFilterActive, endDate, financialModel, scopedSchools, sectionFilter, startDate]);
  const stats = useMemo(() => summaryFigures ? { ...baseStats, ...summaryFigures } : baseStats, [baseStats, summaryFigures]);
  const transactionScope = useMemo(() => buildCoordinationDashboardStats(scopedSchools, financialModel, {
    referenceSchoolYear: coordination.referenceSchoolYear,
    section: sectionFilter,
  }), [coordination.referenceSchoolYear, financialModel, scopedSchools, sectionFilter]);
  // Écoles exclues : nommées une à une, avec la raison et la façon de corriger. Si aucune école
  // n'est comptée, aucun chiffre n'est affiché (des 0 ne sont jamais présentés comme de vrais chiffres).
  const exclusions = useMemo(() => coordinationYearExclusions(scopedSchools, model.schoolYears, coordination.referenceSchoolYear), [coordination.referenceSchoolYear, model.schoolYears, scopedSchools]);
  const exclusionsKnown = !firstLoad && !loadError && !loading;
  const noCountedSchool = exclusionsKnown && scopedSchools.length > 0 && exclusions.length === scopedSchools.length;
  const arrearsCurrencies = resolveApplicableArrearsCurrencies({
    schools: scopedSchools,
    schoolYears: model.schoolYears,
    feeTypes: model.feeTypes,
    alignedSchoolIds: stats.alignedSchoolIds,
  });
  const schoolById = useMemo(() => new Map(scopedSchools.map((school) => [school.id, school])), [scopedSchools]);
  const hasUnknownFinancialCurrency = stats.financialGroups.some((group) => (group.unknownCurrencyCount ?? 0) > 0)
    || model.payments.some((payment) => payment.collectionSchoolYearId && stats.alignedSchoolIds.includes(payment.schoolId)
      && schoolById.get(payment.schoolId)?.activeSchoolYearId === payment.collectionSchoolYearId
      && payment.currency !== "CDF" && payment.currency !== "USD");
  const financialExportBlocked = !financialVerificationReady || hasUnknownFinancialCurrency;
  const financialDisplayBlocked = !displayVerified || hasUnknownFinancialCurrency;
  // Lot A (17/12/2026, choix de la session mère) : « Parents actifs » calculés par le serveur avec la règle de l'Accueil
  // (compte non désactivé ET au moins un élève actif lié, une fois par compte) ; seuls des nombres arrivent ici.
  // Relu à chaque nouveau modèle chargé ; en attendant, la carte montre l'écran de chargement officiel.
  const [parentCounts, setParentCounts] = useState<{ counts?: CoordinationActiveParentCounts; failed?: boolean } | null>(null);
  const parentCountsRequest = useRef(0);
  const parentCountsShown = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (loadingProp || loadError) return;
    // Les données changent souvent (temps réel) : une réponse s'affiche si elle est plus récente que celle affichée.
    const request = ++parentCountsRequest.current;
    loadCoordinationActiveParentCounts()
      .then((counts) => {
        if (!mounted.current || request < parentCountsShown.current) return;
        parentCountsShown.current = request;
        setParentCounts({ counts });
      })
      .catch((error) => {
        console.warn("Nombre de parents actifs indisponible.", error);
        if (mounted.current && request >= parentCountsShown.current) setParentCounts((previous) => previous?.counts ? previous : { failed: true });
      });
  }, [loadError, loadingProp, model]);
  const activeParentsTotal = useMemo(() => {
    if (!parentCounts?.counts) return parentCounts?.failed ? "—" : undefined;
    let total = 0;
    for (const school of scopedSchools.filter((item) => stats.alignedSchoolIds.includes(item.id))) {
      const counts = parentCounts.counts[school.id];
      if (!counts || counts.schoolYearId !== school.activeSchoolYearId) return "—";
      total += sectionFilter === "all" ? counts.all : counts[sectionFilter];
    }
    return total;
  }, [parentCounts, scopedSchools, sectionFilter, stats.alignedSchoolIds]);
  const shownStats = useMemo(() => ({ ...stats, totalParents: typeof activeParentsTotal === "number" ? activeParentsTotal : stats.totalParents }), [activeParentsTotal, stats]);
  const pdfExportBlocked = financialExportBlocked || noCountedSchool || typeof activeParentsTotal !== "number";
  const hasCrossCurrencyHistory = summaryFigures ? summaryFigures.crossCurrency : [...stats.payments, ...stats.expenses, ...stats.cashInflows].some((operation) => operation.currency
    && operation.currency !== resolveSchoolCurrency(schoolById.get(operation.schoolId) ?? {}));
  const studentsByKey = useMemo(() => new Map(transactionScope.students.map((student) => [`${student.schoolId}:${student.id}`, student])), [transactionScope.students]);
  const feesByKey = useMemo(() => new Map(transactionScope.feeTypes.map((fee) => [`${fee.schoolId}:${fee.id}`, fee])), [transactionScope.feeTypes]);
  const chartDates = useMemo(() => getTransactionPeriodDates(transactionPeriod), [transactionPeriod]);
  const transactionStartDate = dateFilterActive ? startDate : today;
  const transactionEndDate = dateFilterActive ? endDate : today;
  const visiblePayments = stats.payments.filter((payment) => (!transactionStartDate || payment.paidAt.slice(0, 10) >= transactionStartDate) && (!transactionEndDate || payment.paidAt.slice(0, 10) <= transactionEndDate));
  const visibleStudentKeys = new Set(stats.students.map((student) => `${student.schoolId}:${student.id}`));
  const arrearsCollections = buildDashboardCollectedArrears(model.payments, {
    currentYearBySchoolId: new Map(scopedSchools.filter((school) => stats.alignedSchoolIds.includes(school.id))
      .map((school) => [school.id, school.activeSchoolYearId] as const)),
    visibleStudentKeys,
    startDate: transactionStartDate,
    endDate: transactionEndDate,
    applicableCurrencies: arrearsCurrencies,
  });
  const cashYears = new Map(scopedSchools.filter((school) => stats.alignedSchoolIds.includes(school.id)).map((school) => [school.id, school.activeSchoolYearId] as const));
  const cashOf = (currency: "CDF" | "USD"): FinancialCash => ({
    received: sumCashReceived(model.payments, model.cashInflows ?? [], { yearBySchoolId: cashYears, currency, ...(dateFilterActive ? { startDate, endDate } : {}) }),
    scope: sectionFilter !== "all" ? "section" : dateFilterActive ? "period" : "year",
  });
  const visibleExpenses = stats.expenses.filter((expense) => (!transactionStartDate || expense.spentAt.slice(0, 10) >= transactionStartDate) && (!transactionEndDate || expense.spentAt.slice(0, 10) <= transactionEndDate));
  const visibleCashInflows = stats.cashInflows.filter((inflow) => (!transactionStartDate || inflow.entryDate >= transactionStartDate) && (!transactionEndDate || inflow.entryDate <= transactionEndDate));
  const transactions = [
    ...visiblePayments.map((payment) => ({ id: `${payment.schoolId}:${payment.id}`, type: "Paiement", label: `${schoolById.get(payment.schoolId)?.name ?? payment.schoolId} · ${payment.cashierName}`, amount: payment.amount, currency: payment.currency, date: payment.paidAt, occurredAt: payment.createdAt ?? payment.paidAt })),
    ...visibleExpenses.map((expense) => ({ id: `${expense.schoolId}:${expense.id}`, type: "Dépense", label: `${schoolById.get(expense.schoolId)?.name ?? expense.schoolId} · ${expenseCategoryLabel(expense.category)}`, amount: -expense.amount, currency: expense.currency, date: expense.spentAt, occurredAt: expense.createdAt ?? expense.spentAt })),
    ...visibleCashInflows.map((inflow) => ({ id: `${inflow.schoolId}:${inflow.id}`, type: "Autre entrée de caisse", label: `${schoolById.get(inflow.schoolId)?.name ?? inflow.schoolId} · ${cashInflowNatureLabel(inflow)}`, amount: inflow.amount, currency: inflow.currency, date: inflow.entryDate, occurredAt: inflow.createdAt })),
  ].sort((first, second) => second.occurredAt.localeCompare(first.occurredAt));

  const chartGroups = stats.financialGroups.map((financial) => {
    const currencySchoolIds = new Set(scopedSchools.filter((school) => resolveSchoolCurrency(school) === financial.currency).map((school) => school.id));
    const currencyStudents = transactionScope.students.filter((student) => currencySchoolIds.has(student.schoolId));
    const rows = buildDashboardTransactionDayRows({
      dates: chartDates,
      payments: transactionScope.payments.filter((payment) => currencySchoolIds.has(payment.schoolId)),
      expenses: transactionScope.expenses.filter((expense) => currencySchoolIds.has(expense.schoolId)),
      studentIds: new Set(currencyStudents.map((student) => student.id)),
      includeExpenses: sectionFilter === "all",
    }).map((row) => ({
      date: row.date,
      label: formatChartDate(row.date),
      payments: row.payments,
      expenses: row.expenses,
      transactions: [
        ...row.paymentsForDate.map((payment): TransactionChartItem => {
          const student = studentsByKey.get(`${payment.schoolId}:${payment.studentId}`);
          const fee = feesByKey.get(`${payment.schoolId}:${payment.feeTypeId}`);
          return { id: `${payment.schoolId}:${payment.id}`, kind: "payment", type: "Paiement", label: schoolById.get(payment.schoolId)?.name ?? payment.schoolId, amount: payment.amount, date: payment.paidAt, occurredAt: payment.createdAt ?? payment.paidAt, studentName: student ? `${student.nom} ${student.postnom} ${student.prenom}`.trim() : undefined, className: student?.className, feeName: fee?.name, agentName: payment.cashierName };
        }),
        ...row.expensesForDate.map((expense): TransactionChartItem => ({ id: `${expense.schoolId}:${expense.id}`, kind: "expense", type: "Dépense", label: `${schoolById.get(expense.schoolId)?.name ?? expense.schoolId} · ${expense.description || expenseCategoryLabel(expense.category)}`, amount: expense.amount, date: expense.spentAt, occurredAt: expense.createdAt ?? expense.spentAt, agentName: expense.cashierName })),
      ],
    }));
    return { currency: financial.currency, rows };
  });

  const cards: SphereItem[] = [
    { label: "Élèves actifs", value: stats.totalStudents, tone: "bleu" },
    // La Coordination ne lit pas les classes des écoles : ce chiffre vient des élèves, l'explication le dit (14/12/2026).
    { label: "Nombre de classes", value: stats.totalClasses, tone: "vert", detail: "classes avec élèves" },
    { label: ACTIVE_PARENTS_LABEL, value: activeParentsTotal, tone: "violet" },
    { label: "Administrateurs", value: stats.administrators, tone: "orange" },
    { label: "Caissiers", value: stats.cashiers, tone: "ciel" },
    { label: "Directeurs de discipline", value: stats.disciplineDirectors, tone: "corail" },
  ];

  function resetFilters() {
    onSchoolChange("");
    setSectionFilter("all");
    setStartDate(today);
    setEndDate(today);
    setDateFilterActive(false);
    setDateFilterError("");
    setTransactionPeriod("last5");
  }

  function updateDate(boundary: "start" | "end", value: string) {
    if (value && value > today) { setDateFilterError("Une date future n'est pas autorisée."); return; }
    setDateFilterError("");
    if (boundary === "start") setStartDate(value); else setEndDate(value);
    setDateFilterActive(true);
  }

  async function exportPdf() {
    if (pdfExportBlocked) return;
    setPdfExportError("");
    try {
      await exportCoordinationDashboardPdf({
        coordination, schools: scopedSchools, selectedSchoolId, stats: shownStats, arrearsCollections, cashOf,
        exclusions: exclusionsKnown ? exclusions : [],
        schoolsLabel: selectedSchoolId ? (schools.find((school) => school.id === selectedSchoolId)?.name ?? selectedSchoolId) : `${user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"} (${formatCount(schools.length)})`,
        sectionLabel: sectionFilter === "all" ? "Toutes les sections" : schoolSectionLabels[sectionFilter],
        dateLabel: dateFilterActive ? `${startDate ? formatDashboardPdfDate(startDate) : "Début"} au ${endDate ? formatDashboardPdfDate(endDate) : "Fin"}` : "Année scolaire active",
        transactionsDateLabel: transactionStartDate === transactionEndDate ? formatDashboardPdfDate(transactionStartDate) : `${transactionStartDate ? formatDashboardPdfDate(transactionStartDate) : "Début"} au ${transactionEndDate ? formatDashboardPdfDate(transactionEndDate) : "Fin"}`,
        transactions, chartGroups, transactionPeriodLabel: transactionPeriod === "today" ? "Aujourd'hui" : transactionPeriod === "week" ? "Semaine en cours" : "5 derniers jours",
        showTransactionCharts: !hasCrossCurrencyHistory,
      });
    } catch (error) {
      setPdfExportError(userFacingError(error, "La génération du PDF a échoué."));
    }
  }

  return <section className="relief-page grid min-w-0">
    <div className="grid min-w-0 gap-3">
      <div className="min-w-0" data-testid="coordination-dashboard-heading"><h1 className="text-2xl font-bold text-ink">Accueil</h1><p className="text-sm text-slate-500">Statistiques limitées aux années actives alignées de la Coordination.</p></div>
      <div className="grid w-full min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(8.75rem,1fr)_minmax(8.75rem,1fr)_auto_auto] xl:grid-cols-[minmax(180px,1.25fr)_minmax(160px,1fr)_minmax(150px,1fr)_minmax(150px,1fr)_auto_auto]" data-testid="coordination-dashboard-actions" data-accueil-filtres>
        <ButtonBar phoneOnly className="col-span-full">
        <select data-reserve="Toutes les écoles (000)" className="input" aria-label="Filtrer par école" value={selectedSchoolId} onChange={(event) => onSchoolChange(event.target.value)}><option value="">{user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"}{firstLoad ? " (…)" : ` (${formatCount(schools.length)})`}</option>{schools.map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, schools)}</option>)}</select>
        <select value={sectionFilter} onChange={(event) => setSectionFilter(event.target.value as typeof sectionFilter)} className="input" aria-label="Filtrer par section"><option value="all">Toutes les sections</option>{sectionChoices.map((section) => <option key={section} value={section}>{schoolSectionLabels[section]}</option>)}</select>
        <input value={typedStartDate} onChange={(event) => updateDate("start", event.target.value)} type="date" max={today} className="input" aria-label="Date de début" />
        <input value={typedEndDate} onChange={(event) => updateDate("end", event.target.value)} type="date" max={today} className="input" aria-label="Date de fin" />
        <button onClick={resetFilters} type="button" className="w-full rounded border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-600 transition hover:border-mint hover:text-mint lg:w-auto">Réinitialiser</button>
        <button onClick={() => void exportPdf()} type="button" disabled={!scopedSchools.length || pdfExportBlocked} className="pdf-export-button w-full lg:w-auto"><Download className="h-4 w-4" /> PDF</button>
        </ButtonBar>
        <ErrorNotice error={dateFilterError} />
        <ErrorNotice error={pdfExportError} onRetry={() => void exportPdf()} />
      </div>
    </div>
    <ErrorNotice error={loadError} onRetry={onRetry} load="Les chiffres des écoles n'ont pas pu être chargés" />
    {displayVerified && hasUnknownFinancialCurrency && <Notice tone="error" role="alert">Les chiffres ne peuvent pas s'afficher : une ancienne opération n'a pas la bonne monnaie. Contactez l'équipe Acadéa.</Notice>}
    {expenseResolution.status === "error" && <Notice tone="error" role="alert">Vérification des devises indisponible : {expenseResolution.message}</Notice>}
    {hasCrossCurrencyHistory && <Notice tone="wait">Les graphiques par école sont masqués car des opérations portent une autre devise que la devise actuelle de leur école.</Notice>}
    {exclusionsKnown && exclusions.length > 0 && <YearExclusionNotice exclusions={exclusions} referenceYear={coordination.referenceSchoolYear} allExcluded={noCountedSchool} />}
    {!noCountedSchool && <>

    <SphereGrid items={firstLoad ? cards.map((card) => ({ ...card, value: undefined })) : cards} memory={`coordination|${user.id}|${coordination.id}|${coordination.referenceSchoolYear}|${selectedSchoolId}|${sectionFilter}`} />
    {loading ? arrearsCollections.length > 0 && <BlockSkeleton label="Chargement des arriérés encaissés…" height={collectedArrearsBandHeight(arrearsCollections.length, 16)} />
      : loadError ? <Notice tone="error" role="alert">Arriérés encaissés non confirmés.</Notice>
      : arrearsCollections.length > 0 && <div data-testid="collected-arrears-band" className="relief-bande border border-amber-200 bg-amber-50 p-4 text-sm"><p className="font-bold">Arriérés encaissés, hors recouvrement de l'année courante</p>{arrearsCollections.map((group) => <p key={group.currency}>{formatCurrency(group.amount, group.currency)}</p>)}</div>}

    {currencyPending && <FinancialKpiSkeleton />}
    {displayVerified && !hasUnknownFinancialCurrency && stats.financialGroups.map((financial) => {
      const recoveryTone = financial.recoveryRate >= 80 ? "text-mint bg-mint/10" : financial.recoveryRate >= 50 ? "text-amber-700 bg-amber-100" : "text-red-700 bg-red-50";
      const amount = (value: number) => formatCurrency(value, financial.currency);
      return <Fragment key={financial.currency}><div className="relief-bloc">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-bold text-ink">Indicateurs financiers{stats.financialGroups.length > 1 ? ` · ${financial.currency}` : ""}</h2><p className="text-sm text-slate-500">Recouvrement selon les filtres sélectionnés.</p></div><span className={`relief-etiquette text-sm font-bold ${recoveryTone}`}>{formatPercentFr(financial.recoveryRate)} recouvré</span></div>
        <div className="relief-creux mt-4"><div className={progressTone(financial.recoveryRate)} style={{ width: `${Math.min(100, financial.recoveryRate)}%` }} /></div>
        <ReliefAmounts items={[["Officiel", amount(financial.official)], ["Réductions", amount(financial.reduction)], ["Net exigible", amount(financial.expected)], ["Frais encaissés", amount(financial.paid)], ["Dépenses", amount(financial.expenses)], ["Reste à payer", amount(financial.remaining)]]} />{(financial.formerPaid ?? 0) > 0 && <p className="mt-3.5 rounded bg-slate-100 px-2.5 py-1.5 text-sm text-slate-700">{formerStudentsNote(amount(financial.formerPaid ?? 0))}</p>}{financial.overpaid > 0 && <Notice tone="wait" className="mt-3.5">Trop-perçu des élèves : {amount(financial.overpaid)}</Notice>}
        <p className="mt-3 text-sm font-semibold">Autres entrées de caisse : {amount(financial.cashInflows)}</p>
        {financial.feeProgressRows.length !== 1 && <div className="relief-liste grid">{financial.feeProgressRows.map((row) => <div key={row.name} className="relief-frais"><div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><p className="break-words text-sm font-semibold text-ink">{row.name}</p><p className="break-words text-xs text-slate-500">Toutes les classes confondues</p></div><span className={`shrink-0 self-start rounded px-2 py-1 text-xs font-bold ${feeRateLabelTone(row.rate)}`}>{formatPercentFr(row.rate)}</span></div><div className="relief-creux mt-3"><div className={progressTone(row.rate)} style={{ width: `${Math.min(100, row.rate)}%` }} /></div><div className="relief-frais-montants"><span className="text-slate-500">Officiel<strong className="text-ink">{amount(row.official ?? row.expected)}</strong></span><span className="text-slate-500">Réductions<strong className="text-ink">{amount(row.reduction ?? 0)}</strong></span><span className="text-slate-500">Net exigible<strong className="text-ink">{amount(row.expected)}</strong></span><span className="text-slate-500">Payé<strong className="text-ink">{amount(row.paid)}</strong></span><span className="text-slate-500">Solde<strong className="text-ink">{amount(row.remaining)}</strong></span></div></div>)}{financial.feeProgressRows.length === 0 && <p className="relief-ligne p-3 text-sm text-slate-500">Aucun frais applicable pour les filtres sélectionnés.</p>}</div>}
        </div><FinancialFeeShareChart amounts={{ ...financial, cash: cashOf(financial.currency) }} formatAmount={amount} />
      </Fragment>;
    })}
    {displayVerified && !stats.financialGroups.length && <div className="relief-bloc"><h2 className="font-bold text-ink">Indicateurs financiers</h2><p className="mt-3 text-sm text-slate-500">Aucune donnée financière pour le périmètre sélectionné.</p></div>}

    <div className="relief-bloc"><h2 className="mb-3 font-bold text-ink">Transactions du jour</h2><div className="max-h-80 space-y-2 overflow-y-auto pr-1 scrollbar-thin">{transactions.map((transaction) => <div key={transaction.id} className="flex min-w-0 items-center justify-between gap-3 relief-ligne p-3 text-sm"><div className="min-w-0"><p className="font-semibold text-ink">{transaction.type}</p><p className="break-words text-xs text-slate-500">{transaction.label} | {formatDashboardPdfDate(transaction.date)}</p></div><span className={transaction.amount >= 0 ? "shrink-0 font-bold text-mint" : "shrink-0 font-bold text-red-600"}>{transaction.currency ? `${transaction.amount >= 0 ? "+" : "-"}${formatCurrency(Math.abs(transaction.amount), transaction.currency)}` : currencyPending ? <ValueLoading label="Chargement de la monnaie…" shortLabel="Monnaie…" /> : "Monnaie inconnue"}</span></div>)}{firstLoad && <BlockSkeleton className="h-12" label="Chargement des transactions du jour…" />}{!firstLoad && transactions.length === 0 && <p className="relief-ligne p-3 text-sm text-slate-500">Aucune transaction pour cette période.</p>}</div></div>
    {currencyPending ? <div className="relief-bloc"><BlockSkeleton className="h-64" label="Chargement des entrées et sorties…" /></div> : !financialDisplayBlocked && !hasCrossCurrencyHistory && chartGroups.map((group) => <TransactionComboChart key={group.currency} title={chartGroups.length > 1 ? `Entrées et sorties · ${group.currency}` : undefined} rows={group.rows} period={transactionPeriod} onPeriodChange={setTransactionPeriod} currency={group.currency} formatAmount={(value) => formatCurrency(value, group.currency)} />)}

    <div className="relief-bloc"><h2 className="font-bold text-ink">Élèves par classe</h2><ReliefTable>{firstLoad ? <BlockSkeleton className="mt-3 h-24" label="Chargement des élèves par classe…" /> : <div className="mt-3 overflow-x-auto"><table className={`w-full ${scopedSchools.length > 1 ? "min-w-[680px]" : "min-w-[520px]"} text-left text-sm`}><thead className="text-xs uppercase text-slate-500"><tr>{scopedSchools.length > 1 && <th className="py-2">École</th>}<th className="py-2">Classe</th><th className="py-2">Filles</th><th className="py-2">Garçons</th><th className="py-2">Total</th></tr></thead><tbody>{stats.classRows.map((row) => <tr key={`${row.schoolId}:${row.className}`} className="border-t border-slate-100">{scopedSchools.length > 1 && <td className="py-2 pr-3">{row.schoolName}</td>}<td className="py-2 font-semibold text-ink">{row.className}</td><td className={`py-2 ${CLASS_COUNT_TONE}`}>{formatCount(row.girls)}</td><td className={`py-2 ${CLASS_COUNT_TONE}`}>{formatCount(row.boys)}</td><td className={`py-2 ${CLASS_COUNT_TONE}`}>{formatCount(row.total)}</td></tr>)}<tr className="border-t border-slate-200 bg-slate-50 font-bold text-ink">{scopedSchools.length > 1 && <td className="py-2" />}<td className="py-2">Totaux</td><td className="py-2">{formatCount(stats.totalGirls)}</td><td className="py-2">{formatCount(stats.totalBoys)}</td><td className="py-2">{formatCount(stats.totalStudents)}</td></tr></tbody></table></div>}</ReliefTable></div>
    </>}
  </section>;
}

/** Explication des écoles exclues : qui, pourquoi, et comment corriger. */
function YearExclusionNotice({ exclusions, referenceYear, allExcluded }: { exclusions: CoordinationYearExclusionView[]; referenceYear?: string; allExcluded: boolean }) {
  const unreadable = exclusions.filter((item) => item.reason === "year-unreadable");
  const misaligned = exclusions.filter((item) => item.reason === "not-aligned");
  return <Notice tone="wait" role={allExcluded ? "alert" : "status"} data-testid="year-exclusion-notice">
    <p className="font-bold">{allExcluded
      ? "Aucun chiffre n'est affiché : aucune école de ce périmètre n'est comptée dans les statistiques."
      : `Les chiffres ci-dessous ne comptent pas ${exclusions.length === 1 ? "l'école suivante" : `les ${exclusions.length} écoles suivantes`}.`}</p>
    {misaligned.length > 0 && <>
      <p>Année de référence de la Coordination : <b>{referenceYear ?? "non définie"}</b>. Ces écoles sont sur une autre année active :</p>
      <ul className="ml-5 list-disc">{misaligned.map((item) => <li key={item.schoolId}><b>{item.schoolName}</b> : année active «&nbsp;{item.activeYearName}&nbsp;»</li>)}</ul>
      <p><b>Pour corriger :</b> ouvrez Menu › Année scolaire et vérifiez la colonne « Alignement ». L'Administrateur de chaque école concernée doit activer l'année «&nbsp;{referenceYear ?? "de référence"}&nbsp;»&nbsp;; ou, si toutes les écoles ont changé d'année, la Coordination ouvre la nouvelle année scolaire dans ce même menu.</p>
    </>}
    {unreadable.length > 0 && <>
      <p>L'année active de ces écoles n'a pas pu être lue :</p>
      <ul className="ml-5 list-disc">{unreadable.map((item) => <li key={item.schoolId}><b>{item.schoolName}</b></li>)}</ul>
      <p><b>Pour corriger :</b> actualisez la page. Si le message reste, vérifiez l'année active de l'école dans Menu › Année scolaire, ou signalez-le au support Acadéa.</p>
    </>}
  </Notice>;
}

type CoordinationYearExclusionView = ReturnType<typeof coordinationYearExclusions>[number];
