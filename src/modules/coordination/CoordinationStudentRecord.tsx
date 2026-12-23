import { useEffect, useMemo, useState } from "react";
import { Download, X } from "lucide-react";
import { closeButtonClass } from "../../components/ui/closeButton";
import { StudentDetailPage } from "../../components/students/StudentDetailPage";
import { loadCoordinationStudentArrears, loadCoordinationStudentParent } from "../../services/coordinationService";
import { cachedHistoricalArrears, historicalArrearsFingerprint, historicalArrearsKey, peekHistoricalArrears } from "../../services/historicalArrearsCache";

const COORDINATION_ARREARS_MAX_AGE_MS = 5 * 60 * 1000;
import type { HistoricalDebt } from "../../services/financialTransactions";
import { historicalArrearsPdfSection } from "../control/historicalArrearsPdf";
import { formatCurrencyMoney, resolveSchoolCurrency, resolveSchoolYearCurrency } from "../../utils/currency";
import { getStudentFeeSummaries, getStudentOverpaid } from "../../utils/studentFeeSummary";
import { sumMoney } from "../../utils/money";
import { formatDateAtHour } from "../../utils/roleLabels";
import { pdfSection, pdfTable, renderAcadPdfPreview } from "../../utils/pdf";
import { coordinationPdfInstitution } from "./coordinationPdfInstitution";
import { loadCoordinationStudentFinancialDetails } from "../../services/coordinationStudentPagination";
import type { CoordinationDashboardReadModel } from "../../services/coordinationReadModel";
import type { AppData, AppUser, Coordination, ParentProfile, School, SchoolYear, Student } from "../../types";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { usePhoneBack } from "../../components/ui/phoneBack";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";

function detailData(model: CoordinationDashboardReadModel, parents: ParentProfile[]): AppData {
  return { users: model.personnel, schools: [], schoolYears: model.schoolYears, students: model.students, parents, feeTypes: model.feeTypes, payments: model.payments, expenses: model.expenses, messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] };
}

function fallbackYear(student: Student): SchoolYear {
  return { id: student.schoolYearId, schoolId: student.schoolId, name: "Année scolaire", startsAt: "", endsAt: "", status: "active" };
}

export function CoordinationStudentRecord({ student, user, coordination, schools, years, onBack, context = "students" }: { student: Student; user: AppUser; coordination: Coordination; schools: School[]; years: SchoolYear[]; onBack: () => void; context?: "students" | "control" }) {
  usePhoneBack(true, onBack, "fiche");
  const [parent, setParent] = useState<ParentProfile | null>(null);
  const [financial, setFinancial] = useState<Pick<CoordinationDashboardReadModel, "feeTypes" | "payments">>({ feeTypes: [], payments: [] });
  const [loading, setLoading] = useState(true);
  const [detailError, setDetailError] = useState("");
  const [arrears, setArrears] = useState<HistoricalDebt[]>([]);
  const [arrearsLoading, setArrearsLoading] = useState(true);
  const [arrearsError, setArrearsError] = useState("");
  const [parentLoading, setParentLoading] = useState(true);
  const [parentError, setParentError] = useState("");
  useEffect(() => {
    let cancelled = false;
    // Dettes des années passées : gardées en mémoire. La Coordination ne reçoit pas les paiements en direct,
    // donc le résultat est aussi recalculé au-delà de 5 minutes (un paiement d'arriéré a pu être encaissé entre-temps).
    const arrearsKey = historicalArrearsKey(user.id, "coordination", student.id);
    const arrearsFingerprint = historicalArrearsFingerprint(student, [], student.schoolYearId);
    const knownArrears = peekHistoricalArrears(arrearsKey, arrearsFingerprint, COORDINATION_ARREARS_MAX_AGE_MS);
    setParent(null); setFinancial({ feeTypes: [], payments: [] }); setArrears(knownArrears ? [...knownArrears.debts, ...knownArrears.settled] : []); setLoading(true); setDetailError("");
    setArrearsLoading(!knownArrears); setArrearsError(""); setParentLoading(true); setParentError("");
    loadCoordinationStudentFinancialDetails(student)
      .then((value) => { if (!cancelled) setFinancial(value); })
      .catch(() => { if (!cancelled) setDetailError("Les données financières ne sont pas disponibles."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    if (!knownArrears) cachedHistoricalArrears(arrearsKey, arrearsFingerprint, () => loadCoordinationStudentArrears(student.id), { maxAgeMs: COORDINATION_ARREARS_MAX_AGE_MS })
      .then((historical) => { if (!cancelled) setArrears([...historical.debts, ...historical.settled]); })
      .catch(() => { if (!cancelled) setArrearsError("Les arriérés ne sont pas disponibles."); })
      .finally(() => { if (!cancelled) setArrearsLoading(false); });
    loadCoordinationStudentParent(student.id)
      .then((value) => { if (!cancelled) setParent(value); })
      .catch(() => { if (!cancelled) setParentError("Les informations du parent ne sont pas disponibles."); })
      .finally(() => { if (!cancelled) setParentLoading(false); });
    return () => { cancelled = true; };
  }, [student, user.id]);
  const model = useMemo<CoordinationDashboardReadModel>(() => ({ students: [student], feeTypes: financial.feeTypes, payments: financial.payments, expenses: [], personnel: [], schoolYears: years }), [financial, student, years]);
  const data = useMemo(() => detailData(model, parent ? [parent] : []), [model, parent]);
  const schoolsById = useMemo(() => new Map(schools.map((item) => [item.id, item])), [schools]);
  const school = schools.find((item) => item.id === student.schoolId);
  if (!school) return <Notice tone="error" role="alert">École de l’élève introuvable.</Notice>;
  const year = model.schoolYears.find((item) => item.id === student.schoolYearId) ?? fallbackYear(student);
  async function printPdf() {
    if (!school || loading || arrearsLoading || detailError || arrearsError) return;
    const currency = resolveSchoolCurrency({ ...school, currency: year.currency ?? school.currency });
    try {
      await renderAcadPdfPreview({ vectorText: true, filename: `fiche-financiere-${student.id}.pdf`, title: "Fiche financière individuelle", school: coordinationPdfInstitution(coordination, school), subtitle: `${student.nom} ${student.postnom ?? ""} ${student.prenom} | ${school.name} | ${year.name}`, sections: [
        pdfSection("Frais de l'année sélectionnée", pdfTable([
          { header: "Frais", render: (row) => row.feeName },
          { header: "Attendu", render: (row) => formatCurrencyMoney(row.expected, currency), align: "right" },
          { header: "Payé", render: (row) => formatCurrencyMoney(row.paid, currency), align: "right" },
          { header: "Restant", render: (row) => formatCurrencyMoney(row.remaining, currency), align: "right" },
        ], getStudentFeeSummaries(student, financial.feeTypes, financial.payments), "Aucun frais.", { fitContent: true })),
        historicalArrearsPdfSection(arrears),
      ] });
    } catch { setDetailError("Impossible de générer le PDF."); }
  }
  const arrearsCard = <section className="grid min-w-0 gap-3 rounded border border-amber-200 bg-amber-50 p-4"><h3 className="font-bold">Dettes des années antérieures</h3>{arrearsLoading ? <LoadingSkeleton label="Chargement des arriérés…" shape="rows" count={2} /> : arrearsError ? <ErrorNotice error={arrearsError} /> : <>{arrears.length === 0 && <p>Aucun arriéré pour cet élève.</p>}{arrears.map((debt) => <article key={`${debt.schoolYearId}:${debt.feeTypeId}`} className="min-w-0 rounded border bg-white p-3"><h4 className="break-words font-semibold">{debt.feeName} — {debt.yearName}</h4><div className="grid min-w-0 gap-2 sm:grid-cols-3"><p>Attendu : {formatCurrencyMoney(debt.expected, debt.currency)}</p><p>Payé : {formatCurrencyMoney(debt.paid, debt.currency)}</p><p>Restant : {formatCurrencyMoney(debt.remaining, debt.currency)}</p></div><p>{debt.remaining === 0 ? "Soldée" : "À payer"}</p></article>)}</>}</section>;
  const totals = getStudentFeeSummaries(student, financial.feeTypes, financial.payments).reduce((result, summary) => ({ expected: sumMoney([result.expected, summary.expected]), paid: sumMoney([result.paid, summary.paid]), remaining: sumMoney([result.remaining, summary.remaining]) }), { expected: 0, paid: 0, remaining: 0 });
  const overpaid = getStudentOverpaid(student, financial.feeTypes, financial.payments);
  const financialOverview = <>
    {loading ? <LoadingSkeleton label="Chargement des paiements…" shape="cards" count={3} /> : detailError ? <ErrorNotice error={detailError} /> : <div className="grid min-w-0 grid-cols-3 divide-x divide-slate-200 rounded border border-slate-200 bg-slate-50 shadow-sm" aria-label="Résumé financier">
      {([ ["Total attendu", totals.expected], ["Total payé", totals.paid], ["Total restant", totals.remaining] ] as const).map(([label, amount]) => <div key={label} className="min-w-0 px-1 py-2 text-center sm:px-3 sm:py-3"><p className="break-words text-[10px] leading-tight text-slate-600 sm:text-xs">{label}</p><p className="mt-1 min-w-0 break-words text-[11px] font-bold leading-tight text-ink sm:text-base">{formatCurrencyMoney(amount, resolveSchoolYearCurrency(year, school))}</p></div>)}
    </div>}
    {!loading && !detailError && overpaid > 0 && <Notice tone="wait">Trop-perçu : {formatCurrencyMoney(overpaid, resolveSchoolYearCurrency(year, school))} (payé au-delà des frais de sa classe actuelle)</Notice>}
    {arrearsCard}
  </>;
  return <div className="grid min-w-0 gap-3">
    <StudentDetailPage studentId={student.id} user={user} data={data} yearData={{ students: data.students, parents: data.parents, feeTypes: data.feeTypes, payments: data.payments, auditLogs: [] }} year={year} school={school} schoolsById={schoolsById} updateData={() => undefined} onBack={onBack} createId={() => "read-only"} formatArchiveDate={(value) => value ? formatDateAtHour(value) : "Non renseignée"} canLinkParent={false} financialLoading={loading} financialError={detailError} parentLoading={parentLoading} parentError={parentError} beforeDetails={context === "control" ? financialOverview : undefined} showPaymentSummary={context !== "control"} header={context === "control" ? <header className="flex min-w-0 items-start gap-2 rounded border border-slate-200 bg-white p-3 sm:gap-3 sm:p-4">
      <h1 className="min-w-0 flex-1 break-words text-lg font-bold text-ink sm:text-2xl">{student.nom} {student.postnom} {student.prenom}</h1>
      {/* Croix en haut à droite, bouton « PDF » juste dessous, alignés à droite (16/12/2026). */}
      <div className="flex shrink-0 flex-col items-end gap-2" data-fiche-actions>
        <button type="button" aria-label="Retour au contrôle" title="Retour au contrôle" className={closeButtonClass} onClick={onBack}><X className="h-4 w-4" /></button>
        <button type="button" className="pdf-export-button shrink-0 px-3 text-xs sm:text-sm" disabled={loading || arrearsLoading || Boolean(detailError || arrearsError)} onClick={() => void printPdf()}><Download className="h-4 w-4" />PDF</button>
      </div>
    </header> : undefined}/>
  </div>;
}
