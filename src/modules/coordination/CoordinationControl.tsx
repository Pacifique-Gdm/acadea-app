import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useReturnCount } from "./coordinationTabReturn";
import { Download, RotateCcw } from "lucide-react";
import { AdminDrawer, Metric, MoneyInput, SectionTitle, LoadingSkeleton, ButtonLoading } from "../../components/ui";
import { PersonnelPayrollHistory } from "../../components/personnel/PersonnelPayrollHistory";
import type { AppUser, CashInflow, Coordination, Expense, Payment, School, Student } from "../../types";
import { generateExpensePdf, generateReceiptPdf, pdfSection, pdfTable, renderAcadPdfPreview } from "../../utils/pdf";
import { activityTimestamp } from "../../utils/activityHistory";
import { historyDay } from "../../utils/auditLabels";
import { expenseCategoryLabel } from "../../utils/expenseCategory";
import { resolveExpenseCashierName, resolvePaymentCashierName } from "../../utils/finance";
import { MISSING_FINANCIAL_OPERATION_SCHOOL_ERROR, resolveFinancialOperationSchool } from "../../utils/financialOperationSchool";
import type { CoordinationStudentStatus } from "../../utils/coordinationSupervision";
import { formatStudentClassName } from "../../utils/studentClasses";
import { SCOPE_FILTER_LABEL, SCOPE_FILTER_SELECT } from "./coordinationScopeFilters";
import { coordinationPdfInstitution } from "./coordinationPdfInstitution";
import { CoordinationStudentRecord } from "./CoordinationStudentRecord";
import { useCoordinationControlPage } from "./useCoordinationControlPage";
import { buildCoordinationAmountOptions, loadCoordinationControlHistory, loadCoordinationControlPage, type CoordinationControlCursor, type ControlRow } from "../../services/coordinationControlPagination";
import { controlHistoryCurrency, defaultControlHistoryDate, matchesControlHistory } from "../../utils/coordinationControlHistory";
import { formatCurrencyMoney, resolveSchoolCurrency, resolveSchoolYearCurrency } from "../../utils/currency";
import { formatCount } from "../../utils/numberFormat";
import { arrearsPdfOption, controlArrearsPdfSections } from "../../utils/controlArrearsPdf";
import { loadCoordinationStudentArrearsDetailsBatch } from "../../services/coordinationService";
import type { HistoricalDebt } from "../../services/financialTransactions";
import { ResetFiltersButton } from "../../components/ui/ResetFiltersButton";
import { PaidAmountDropdown } from "../../components/PaidAmountDropdown";
import { COORDINATION_ACTIVE_YEAR, coordinationActiveYearLabel, coordinationYearChoices, coordinationYearMatches } from "../../services/coordinationStudentPagination";
import { arrearsFilterForCriterion } from "../../utils/arrearsFilter";
import { collectPayrollHistoryForExport, personnelPayrollHistoryPdfSections } from "../../utils/personnelPayrollHistoryExport";
import { cashInflowNatureLabel } from "../../utils/cashInflowCategory";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { controlHistoryStudentLabel, findHistoryPaymentStudent } from "../../utils/controlHistoryStudent";
import { DrawerVerticalScrollBar } from "../../components/ui/DrawerVerticalScrollBar";
import { StickyScrollGroup, StickyScrollTable } from "../menu/StickyScrollTable";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Matricule } from "../../components/ui/Matricule";
import { useCompactControls } from "../../hooks/useSmallPhone";
import { ButtonBar } from "../../components/ui/ButtonBar";

type HistoryKind = "payments" | "expenses" | "cashInflows" | "payroll";

export function CoordinationControl({ user, coordination, schools, selectedSchoolId, onSchoolChange, refreshToken, active = true }: { user: AppUser; coordination: Coordination; schools: School[]; selectedSchoolId: string; onSchoolChange: (schoolId: string) => void; refreshToken: number; active?: boolean }) {
  // Petit lot n° 2 (22/12/2026) : sur téléphone, la liste d'options n'a qu'un quart de la largeur : « Options » (comme l'écran Élèves).
  const phone = useCompactControls();
  const returnCount = useReturnCount(active);
  const [classKey, setClassKey] = useState("");
  const [amountComparator, setAmountComparator] = useState("");
  const [amountThreshold, setAmountThreshold] = useState("");
  const arrearsFilter = useMemo(() => arrearsFilterForCriterion(amountComparator, amountThreshold), [amountComparator, amountThreshold]);
  const [historyKind, setHistoryKind] = useState<HistoryKind | null>(null);
  const [historySchoolId, setHistorySchoolId] = useState("");
  const [historyDate] = useState(defaultControlHistoryDate);
  const [historyStart, setHistoryStart] = useState(historyDate);
  const [historyEnd, setHistoryEnd] = useState(historyDate);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [documentError, setDocumentError] = useState("");
  const [documentErrorLoad, setDocumentErrorLoad] = useState("");
  const documentErrorLoadRetry = useLoadRetry(Boolean(documentErrorLoad), () => setDocumentErrorLoad(""));
  const [pdfExporting, setPdfExporting] = useState(false);
  const pdfExportingRef = useRef(false);
  const page = useCoordinationControlPage(user, schools, selectedSchoolId, refreshToken, classKey, amountComparator, amountThreshold, arrearsFilter, returnCount);
  const { rows, loading, error: loadError, classChoices } = page;
  const resultsRef = useRef<HTMLDivElement>(null);
  const [resultsHeight, setResultsHeight] = useState(0);
  useEffect(() => {
    const element = resultsRef.current;
    if (loading || !element) return;
    const observer = new ResizeObserver(() => setResultsHeight(element.getBoundingClientRect().height));
    observer.observe(element);
    return () => observer.disconnect();
  }, [loading, selectedStudentId]);
  const [history, setHistory] = useState<{ students: Student[]; payments: Payment[]; expenses: Expense[]; cashInflows: CashInflow[] }>({ students: [], payments: [], expenses: [], cashInflows: [] });
  const [historyLoading, setHistoryLoading] = useState(false);
  useTrackLoading(loading || historyLoading);
  const historyScope = schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId).map((school) => school.id).sort().join("|");
  const historyOpen = Boolean(historyKind);
  useEffect(() => {
    if (!historyKind || historyKind === "payroll") return;
    let cancelled = false;
    setHistory({ students: [], payments: [], expenses: [], cashInflows: [] }); setHistoryLoading(true); setDocumentErrorLoad("");
    loadCoordinationControlHistory(historyScope ? historyScope.split("|") : [], user.role === "sub_coordination_admin", historyKind)
      .then((value) => { if (!cancelled) setHistory(value); })
      .catch((cause) => {
        // Cause d'origine gardée pour le diagnostic (droits, limite des règles, réseau…).
        console.error("Historique du contrôle : chargement impossible.", cause);
        if (!cancelled) setDocumentErrorLoad(loadErrorMessage(cause));
      })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [historyKind, historyOpen, historyScope, refreshToken, user.role, documentErrorLoadRetry.token]);
  useEffect(() => { setSelectedStudentId(""); }, [page.filterKey]);
  const schoolsById = useMemo(() => new Map(schools.map((school) => [school.id, school])), [schools]);
  const studentsById = useMemo(() => new Map(history.students.map((student) => [student.id, student])), [history.students]);
  const feeTypesById = useMemo(() => new Map(page.fees.map((fee) => [fee.id, fee])), [page.fees]);
  const yearsBySchoolAndId = new Map(page.years.map((year) => [`${year.schoolId}:${year.id}`, year] as const));
  const feeChoices = page.fees.filter((fee) => {
    const school = schoolsById.get(fee.schoolId);
    const year = yearsBySchoolAndId.get(`${fee.schoolId}:${fee.schoolYearId}`);
    return Boolean(school && year && (!selectedSchoolId || fee.schoolId === selectedSchoolId)
      && coordinationYearMatches(year, page.selectedYearId, school.activeSchoolYearId));
  });
  const amountOptions = buildCoordinationAmountOptions(schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId), feeChoices);
  useEffect(() => { setAmountComparator(""); }, [selectedSchoolId]);
  useEffect(() => { if (page.metadataReady && classKey && !classChoices.some((choice) => choice.value === classKey)) setClassKey(""); }, [classChoices, classKey, page.metadataReady]);
  useEffect(() => { if (page.metadataReady && amountComparator && !amountOptions.some((choice) => choice.value === amountComparator)) { setAmountComparator(""); setAmountThreshold(""); } }, [amountComparator, amountOptions, page.metadataReady]);
  const selectedStudent = rows.find((row) => row.student.id === selectedStudentId)?.student;
  const schoolName = (schoolId: string) => schools.find((school) => school.id === schoolId)?.name ?? schoolId;
  const historyFilters = useMemo(() => ({ schoolId: historySchoolId, startDate: historyStart, endDate: historyEnd }), [historySchoolId, historyStart, historyEnd]);
  const historyPayments = useMemo(() => history.payments.filter((payment) => matchesControlHistory(payment, historyFilters)).sort((first, second) => activityTimestamp(second.createdAt ?? second.paidAt) - activityTimestamp(first.createdAt ?? first.paidAt)), [history.payments, historyFilters]);
  const historyExpenses = useMemo(() => history.expenses.filter((expense) => matchesControlHistory(expense, historyFilters)).sort((first, second) => activityTimestamp(second.createdAt ?? second.spentAt) - activityTimestamp(first.createdAt ?? first.spentAt)), [history.expenses, historyFilters]);
  const historyCashInflows = useMemo(() => history.cashInflows.filter((inflow) => matchesControlHistory(inflow, historyFilters)).sort((first, second) => activityTimestamp(second.createdAt ?? second.entryDate) - activityTimestamp(first.createdAt ?? first.entryDate)), [history.cashInflows, historyFilters]);
  const historyMoney = (operation: Payment | Expense | CashInflow) => {
    const currency = controlHistoryCurrency(operation);
    return currency ? formatCurrencyMoney(operation.amount, currency) : "Monnaie inconnue";
  };
  const rowMoney = (student: Student, amount: number) => formatCurrencyMoney(amount, resolveSchoolYearCurrency(
    page.years.find((year) => year.id === student.schoolYearId && year.schoolId === student.schoolId),
    schoolsById.get(student.schoolId) ?? { currency: "USD" },
  ));
  useEffect(() => { setHistorySchoolId(selectedSchoolId); }, [selectedSchoolId]);

  async function runPdfExport(generate: () => Promise<void>) {
    if (pdfExportingRef.current) return;
    pdfExportingRef.current = true;
    setPdfExporting(true); setDocumentError("");
    try { await generate(); }
    catch (cause) { setDocumentError(cause instanceof Error && /^(L'export dépasse 500 opérations|Pagination de l'historique incohérente)/.test(cause.message)
      ? cause.message : "Impossible d’exporter le contrôle en PDF."); }
    finally { pdfExportingRef.current = false; setPdfExporting(false); }
  }

  async function exportHistory() {
    const contextSchool = schools.find((school) => school.id === (historySchoolId || selectedSchoolId)) ?? schools[0];
    if (!contextSchool || historyLoading || historyKind === "payroll") return;
    const title = historyKind === "payments" ? "Paiements" : historyKind === "expenses" ? "Dépenses" : "Autres entrées";
    const reportRows = historyKind === "payments" ? historyPayments.map((payment) => {
      const student = findHistoryPaymentStudent(payment, studentsById);
      return { school: schoolName(payment.schoolId), date: historyDay(payment.paidAt), label: `${controlHistoryStudentLabel(payment, student)} — ${feeTypesById.get(payment.feeTypeId)?.name ?? payment.feeName ?? "Frais"}`, amount: historyMoney(payment) };
    }) : historyKind === "expenses" ? historyExpenses.map((expense) => ({ school: schoolName(expense.schoolId), date: historyDay(expense.spentAt), label: `${expenseCategoryLabel(expense.category)} — ${expense.description}`, amount: historyMoney(expense) }))
      : historyCashInflows.map((inflow) => ({ school: schoolName(inflow.schoolId), date: historyDay(inflow.entryDate), label: `${cashInflowNatureLabel(inflow)} — ${inflow.source} — ${inflow.description}${inflow.reference ? ` · ${inflow.reference}` : ""}`, amount: historyMoney(inflow) }));
    try {
      await renderAcadPdfPreview({ vectorText: true, filename: `historique-controle-${historyKind}.pdf`, title: `Historique du contrôle — ${title}`, school: coordinationPdfInstitution(coordination, contextSchool), subtitle: `École : ${historySchoolId ? schoolName(historySchoolId) : selectedSchoolId ? schoolName(selectedSchoolId) : "Toutes les écoles"} | Période : ${historyDay(historyStart) || "Début"} au ${historyDay(historyEnd) || "Fin"}`, sections: [pdfSection(title, pdfTable([
        { header: "École", render: (row) => row.school }, { header: "Date", render: (row) => row.date }, { header: "Libellé", render: (row) => row.label }, { header: "Montant / devise", render: (row) => row.amount, align: "right" },
      ], reportRows, "Aucune opération pour ces filtres.", { fitContent: true }))] });
    } catch { setDocumentError("Impossible d’exporter l’historique."); }
  }

  async function exportPayrollHistory() {
    const contextSchool = schools.find((school) => school.id === (historySchoolId || selectedSchoolId)) ?? schools[0];
    if (!contextSchool) return;
    const payments = await collectPayrollHistoryForExport(historySchoolId, historyStart, historyEnd);
    await renderAcadPdfPreview({ vectorText: true, filename: "historique-salaire-prime.pdf", title: "HISTORIQUE SALAIRE / PRIME",
      school: coordinationPdfInstitution(coordination, contextSchool),
      subtitle: "École : " + (historySchoolId ? schoolName(historySchoolId) : selectedSchoolId ? schoolName(selectedSchoolId) : "Toutes les écoles") + " | Période : " + (historyDay(historyStart) || "Début") + " au " + (historyDay(historyEnd) || "Fin"),
      sections: personnelPayrollHistoryPdfSections(payments, schools) });
  }

  async function exportPdf() {
    const arrearsCriterion = amountComparator.match(/^school:([^:]+):arrears:(gte|lt)$/);
    const criterionSchoolId = arrearsCriterion ? decodeURIComponent(arrearsCriterion[1]) : "";
    const contextSchool = schools.find((school) => school.id === (criterionSchoolId || selectedSchoolId)) ?? schools[0];
    if (!contextSchool) return;
    const exportRows: ControlRow[] = [];
    let cursor: CoordinationControlCursor | undefined;
    do {
      const result = await loadCoordinationControlPage(page.filters, page.fees, page.amountFilter, cursor, arrearsFilter);
      exportRows.push(...result.rows); cursor = result.nextCursor;
    } while (cursor);
    if (arrearsCriterion) {
      const details: Record<string, HistoricalDebt[]> = {};
      for (let offset = 0; offset < exportRows.length; offset += 50) {
        Object.assign(details, await loadCoordinationStudentArrearsDetailsBatch(exportRows.slice(offset, offset + 50).map((row) => row.student.id)));
      }
      await renderAcadPdfPreview({ vectorText: true, filename: `controle-arrieres-${contextSchool.id}.pdf`, title: "Rapport d'arriérés", school: coordinationPdfInstitution(coordination, contextSchool),
        subtitle: `École : ${contextSchool.name} | Critère : Arriérés ${arrearsCriterion[2] === "gte" ? "≥" : "<"} ${amountThreshold ? formatCurrencyMoney(Number(amountThreshold), resolveSchoolCurrency(contextSchool)) : "tous"}`,
        studentCount: exportRows.length,
        sections: controlArrearsPdfSections(exportRows.map((row) => row.student), details, resolveSchoolCurrency(contextSchool), contextSchool),
      });
      return;
    }
    await renderAcadPdfPreview({ vectorText: true, filename: `controle-coordination-${selectedSchoolId || "toutes"}.pdf`, title: "Contrôle", school: coordinationPdfInstitution(coordination, contextSchool), subtitle: `École : ${selectedSchoolId ? contextSchool.name : "Toutes les écoles"} | Classe : ${classChoices.find((item) => item.value === classKey)?.label ?? "Toutes"} | Montant : ${amountOptions.find((item) => item.value === amountComparator)?.label ?? "Tous"} ${amountThreshold}`.trim(), studentCount: exportRows.length, sections: [pdfSection("Suivi des paiements", pdfTable([
      // pdfTable protège déjà chaque cellule : une seconde protection affichait « &amp; » au lieu de « & » (17/12/2026).
      { header: "Élève", render: (row) => `${row.student.nom} ${row.student.prenom}` },
      { header: "École", render: (row) => schoolName(row.student.schoolId) },
      // Classe et Option séparées, comme le « Rapport d’arriérés » (16/12/2026) ; « — » sans option.
      { header: "Classe", render: (row) => row.student.className },
      { header: "Option", render: (row) => arrearsPdfOption(row.student, schools.find((school) => school.id === row.student.schoolId)) },
      { header: "Prévu", render: (row) => rowMoney(row.student, row.balance.expected), align: "right" },
      { header: "Payé", render: (row) => rowMoney(row.student, row.balance.paid), align: "right" },
      { header: "Solde", render: (row) => rowMoney(row.student, row.balance.remaining), align: "right" },
    ], exportRows, "Aucun élève ne correspond aux filtres.", { fitContent: true }))] });
  }

  function operationSchool(operation: { schoolId: string }) {
    const school = resolveFinancialOperationSchool(operation, schoolsById);
    if (!school) setDocumentError(MISSING_FINANCIAL_OPERATION_SCHOOL_ERROR);
    return school;
  }

  async function downloadPaymentReceipt(payment: Payment) {
    const school = operationSchool(payment);
    if (!school) return;
    const student = findHistoryPaymentStudent(payment, studentsById);
    const feeType = feeTypesById.get(payment.feeTypeId) ?? (payment.feeName ? { name: payment.feeName } : undefined);
    if (!student || !feeType) {
      setDocumentError("Impossible de générer le document : les données liées à ce paiement sont introuvables.");
      return;
    }
    setDocumentError("");
    await generateReceiptPdf(payment, student, feeType, school, resolvePaymentCashierName(payment, []));
  }

  async function downloadExpenseProof(expense: Expense) {
    const school = operationSchool(expense);
    if (!school) return;
    const year = page.years.find((item) => item.id === expense.schoolYearId && item.schoolId === expense.schoolId);
    setDocumentError("");
    await generateExpensePdf(expense, school, year, resolveExpenseCashierName(expense, []));
  }

  if (selectedStudent) return <CoordinationStudentRecord context="control" student={selectedStudent} user={user} coordination={coordination} schools={schools} years={page.years} onBack={() => setSelectedStudentId("")}/>;

  return <section className="grid min-w-0 gap-4">
    <div className="grid min-w-0 grid-cols-2 gap-2 rounded border border-blue-100 bg-blue-50 p-3 text-sm sm:p-4">
      <label className={SCOPE_FILTER_LABEL}><span className="font-bold">École</span><select className={SCOPE_FILTER_SELECT} aria-label="Filtrer par école" value={selectedSchoolId} onChange={(event) => onSchoolChange(event.target.value)}><option value="">{user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"} ({schools.length})</option>{schools.map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, schools)}</option>)}</select></label>
      <label className={SCOPE_FILTER_LABEL}><span className="font-bold">Année scolaire</span><select className={SCOPE_FILTER_SELECT} aria-label="Année scolaire" value={page.selectedYearId} onChange={(event) => page.setSelectedYearId(event.target.value)}><option value={COORDINATION_ACTIVE_YEAR}>{coordinationActiveYearLabel(page.years, schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId))}</option>{coordinationYearChoices(page.years, schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId)).map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></label>
    </div>
    <SectionTitle title="Contrôle" subtitle="Frais, paiements, historique et soldes (lecture seule)." compactSubtitle />
    {/* Téléphone (décision de Pacifique, 24/12/2026) : les 5 champs restent en haut (3 puis 2 par ligne) et les boutons passent dans la barre commune juste dessous. Rien ne change à partir de 640 px. */}
    <div data-barre-haut className="grid w-full min-w-0 max-sm:grid-cols-6 max-sm:gap-x-1 grid-cols-1 items-stretch gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.2fr)_minmax(0,.7fr)_repeat(3,max-content)] xl:grid-cols-[repeat(3,minmax(5rem,1fr))_minmax(7rem,1.2fr)_minmax(4rem,.7fr)_repeat(3,max-content)]">
      <select className="input min-w-0 w-full max-sm:col-span-2 max-sm:h-10 max-sm:!gap-0.5 max-sm:!px-1 max-sm:!text-[11px]" aria-label="Statut des élèves" value={page.status} onChange={(event) => page.setStatus(event.target.value as CoordinationStudentStatus)}><option value="all">Tous</option><option value="active">Actifs</option><option value="archived">Archivés</option></select>
      <select aria-label="Classe" className="input min-w-0 w-full max-sm:col-span-2 max-sm:h-10 max-sm:!gap-0.5 max-sm:!px-1 max-sm:!text-[11px]" value={classKey} disabled={!page.classChoicesReady} onChange={(event) => setClassKey(event.target.value)}><option value="">Toutes</option>{classChoices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select>
      <select className="input min-w-0 w-full max-sm:col-span-2 max-sm:h-10 max-sm:!gap-0.5 max-sm:!px-1 max-sm:!text-[11px]" aria-label="Option" value={page.option} disabled={!page.classChoicesReady} onChange={(event) => page.setOption(event.target.value)}><option value="">{phone ? "Options" : "Toutes les options"}</option>{page.options.map((option) => <option key={option}>{option}</option>)}</select>
      <PaidAmountDropdown value={amountComparator} onChange={setAmountComparator} options={amountOptions} className="max-sm:col-span-3 max-sm:[&>button]:!gap-0.5 max-sm:[&>button]:!px-1 max-sm:[&>button]:!text-[11px] max-[399px]:[&>button>svg]:hidden"/>
      <MoneyInput value={amountThreshold} onChange={setAmountThreshold} className="input min-w-0 w-full max-sm:col-span-3 max-sm:h-10 max-sm:!gap-0.5 max-sm:!px-1 max-sm:!text-[11px]" placeholder="Filtre" ariaLabel="Filtre" />
      <ButtonBar phoneOnly className="col-span-full" data-control-buttons>
      {/* Téléphone : le même bouton « Réinitialiser » que l'Accueil (icône filtre barré seule) ; ordinateur inchangé. */}
      <button type="button" data-compact-hide className="secondary-button min-w-0 w-full justify-center lg:w-auto max-sm:hidden" onClick={() => { setClassKey(""); setAmountComparator(""); setAmountThreshold(""); page.setSelectedYearId(COORDINATION_ACTIVE_YEAR); page.setStatus("all"); page.setOption(""); }}><RotateCcw className="h-4 w-4"/> Réinitialiser</button>
      <ResetFiltersButton onClick={() => { setClassKey(""); setAmountComparator(""); setAmountThreshold(""); page.setSelectedYearId(COORDINATION_ACTIVE_YEAR); page.setStatus("all"); page.setOption(""); }} className="h-10 min-w-0 w-full [--button-min:3rem] sm:hidden" />
      <button type="button" className="secondary-button min-w-0 w-full justify-center lg:w-auto" onClick={() => { const today = defaultControlHistoryDate(); setHistoryStart(today); setHistoryEnd(today); setHistoryKind("payments"); }}>Historique</button>
      <button type="button" className="pdf-export-button min-w-0 w-full lg:w-auto" disabled={pdfExporting || loading || Boolean(loadError)} onClick={() => void runPdfExport(exportPdf)}><Download className="h-4 w-4"/> <ButtonLoading busy={pdfExporting} label="Génération du PDF…" shortLabel="PDF…">{"PDF"}</ButtonLoading></button>
      </ButtonBar>
    </div>
    <div ref={resultsRef} aria-busy={loading} style={loading && resultsHeight ? { minHeight: resultsHeight } : undefined}>
    {loading && <LoadingSkeleton label={amountComparator && amountThreshold ? "Recherche des élèves…" : "Chargement du contrôle…"} shape="rows" />}
    <ErrorNotice error={loadError} onRetry={page.retry} load="Les données du contrôle n'ont pas pu être chargées" />
    {!historyKind && documentError && <ErrorNotice error={documentError} />}
    {!loading && <div className="grid min-w-0 gap-3">{rows.map(({ student, balance, progress, feeSummaries }) => <article key={student.id} className="min-w-0 rounded border border-slate-200 bg-white p-4"><div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:justify-between"><div className="min-w-0"><button type="button" className="break-words text-left font-bold text-ink hover:text-blue-700 hover:underline" onClick={() => setSelectedStudentId(student.id)}>{student.nom} {student.prenom}</button><p className="break-words text-sm text-slate-500"><Matricule value={student.matricule} /> | {formatStudentClassName(student)} | {schoolName(student.schoolId)}</p></div><span className={`w-fit shrink-0 rounded px-2 py-1 text-xs font-semibold ${balance.expected > 0 && balance.remaining === 0 ? "bg-mint/10 text-mint" : "bg-amber-100 text-amber-700"}`}>{balance.expected > 0 && balance.remaining === 0 ? "En ordre" : "Non en ordre"}</span></div><div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3"><Metric label="Prévu" value={rowMoney(student, balance.expected)}/><Metric label="Payé" value={rowMoney(student, balance.paid)}/><Metric label="Solde" value={rowMoney(student, balance.remaining)}/></div><div className="mt-4 h-3 overflow-hidden rounded bg-slate-100"><div className="h-full rounded bg-blue-700" style={{ width: `${progress}%` }}/></div>{feeSummaries.length === 0 && <p className="mt-2 text-xs text-slate-500">Aucun frais défini pour cette classe.</p>}</article>)}{rows.length === 0 && <p className="rounded bg-white p-5 text-sm text-slate-500">Aucune donnée de contrôle dans le périmètre sélectionné.</p>}</div>}
    </div>
    <nav aria-label="Pagination du contrôle" className="flex flex-wrap items-center justify-between gap-2"><span>Page {formatCount(page.pageIndex + 1)} · {formatCount(rows.length)} élèves · 50 maximum par page</span><div className="flex gap-2"><button type="button" className="secondary-button" disabled={loading || page.pageIndex === 0} onClick={page.previous}>Précédente</button><button type="button" className="secondary-button" disabled={loading || !page.hasNext} onClick={page.next}>Suivante</button></div></nav>
    {historyKind && <AdminDrawer width="wide" title="Historique du contrôle" closeLabel="Fermer l’historique" onClose={() => { setHistoryKind(null); setDocumentError(""); }}>
      <DrawerVerticalScrollBar />
      {/* Téléphone : un filtre par ligne, sur toute la largeur. Ordinateur : la liste, École, les dates et l'export sur une seule ligne. */}
      <div className="mb-3 grid min-w-0 grid-cols-1 gap-2 lg:flex lg:items-end lg:pr-2" data-control-history-filters>
        <label className="grid min-w-0 gap-1 text-sm lg:flex-1">Type d'historique<select aria-label="Type d'historique" className="input" value={historyKind} onChange={(event) => setHistoryKind(event.target.value as HistoryKind)}><option value="payments">Paiements</option><option value="expenses">Dépenses</option><option value="cashInflows">Autres entrées</option><option value="payroll">Salaire / Prime</option></select></label>
        <label className="grid min-w-0 gap-1 text-sm lg:flex-1">École<select aria-label="École de l’historique" className="input" value={historySchoolId} onChange={(event) => setHistorySchoolId(event.target.value)}><option value="">Toutes les écoles du périmètre</option>{schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId).map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, schools)}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-sm lg:flex-1">Date début<input type="date" aria-label="Date début historique" className="input min-w-0" value={historyStart} onChange={(event) => setHistoryStart(event.target.value)}/></label>
        <label className="grid min-w-0 gap-1 text-sm lg:flex-1">Date fin<input type="date" aria-label="Date fin historique" className="input min-w-0" value={historyEnd} onChange={(event) => setHistoryEnd(event.target.value)}/></label>
        <button type="button" className="pdf-export-button w-full min-w-0 justify-center lg:w-auto lg:shrink-0" disabled={pdfExporting || historyKind !== "payroll" && (historyLoading || Boolean(documentError))} onClick={() => void runPdfExport(historyKind === "payroll" ? exportPayrollHistory : exportHistory)}><Download className="h-4 w-4"/><ButtonLoading busy={pdfExporting} label="Génération du PDF…" shortLabel="PDF…">{"PDF"}</ButtonLoading></button>
      </div>
      {historyLoading && <LoadingSkeleton label="Chargement de l’historique…" shape="rows" />}
      <ErrorNotice error={documentErrorLoad} onRetry={documentErrorLoadRetry.retry} load="L'historique n'a pas pu être chargé" /><ErrorNotice error={documentError} />
      {historyKind === "payroll" ? <PersonnelPayrollHistory schoolId={historySchoolId} schools={schools} startDate={historyStart} endDate={historyEnd} refreshToken={refreshToken} /> : historyLoading ? null : historyKind === "payments" ? <ReadOnlyTable headers={["Élève", "École", "Montant", "Date", "PDF"]} rows={historyPayments.map((payment) => { const student = findHistoryPaymentStudent(payment, studentsById); return [controlHistoryStudentLabel(payment, student), schoolName(payment.schoolId), historyMoney(payment), historyDay(payment.paidAt), <button type="button" className="rounded bg-slate-100 p-2 text-slate-700" title="Voir le reçu PDF" aria-label={`Voir le reçu PDF du paiement ${payment.receiptNumber ?? `du ${historyDay(payment.paidAt)}`}`} onClick={() => void downloadPaymentReceipt(payment)}><Download className="h-4 w-4"/></button>]; })}/> : historyKind === "cashInflows" ? <ReadOnlyTable headers={["École", "Date", "Nature", "Provenance", "Description", "Montant", "Auteur", "Référence"]} rows={historyCashInflows.map((inflow) => [schoolName(inflow.schoolId), historyDay(inflow.entryDate), cashInflowNatureLabel(inflow), inflow.source, inflow.description, historyMoney(inflow), inflow.cashierName, inflow.reference ?? "—"])} /> : <ReadOnlyTable headers={["École", "Catégorie", "Description", "Montant", "Date", "PDF"]} rows={historyExpenses.map((expense) => [schoolName(expense.schoolId), expenseCategoryLabel(expense.category), expense.description, historyMoney(expense), historyDay(expense.spentAt), <button type="button" className="rounded bg-slate-100 p-2 text-slate-700" title="Voir le justificatif PDF" aria-label={`Voir le justificatif PDF de la dépense ${expense.reference ?? `du ${historyDay(expense.spentAt)}`}`} onClick={() => void downloadExpenseProof(expense)}><Download className="h-4 w-4"/></button>])}/>}</AdminDrawer>}
  </section>;
}

/** Tableau des historiques du Contrôle : il défile de côté avec la barre toujours visible de la « Répartition des frais »,
 * collée en bas du drawer (ordinateur et téléphone). Rendu sans boîte autour, pour que la barre suive tout le drawer. */
function ReadOnlyTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return <StickyScrollGroup><StickyScrollTable><table className="w-full min-w-[620px] text-left text-sm"><thead><tr className="border-b">{headers.map((header) => <th key={header} className="p-2">{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index} className="border-b">{row.map((cell, cellIndex) => <td key={cellIndex} className="break-words p-2">{cell}</td>)}</tr>)}</tbody></table></StickyScrollTable>{rows.length === 0 && <p className="p-4 text-sm text-slate-500">Aucune donnée.</p>}</StickyScrollGroup>;
}
