import { useEffect, useRef, useState, type FormEvent } from "react";
import { PdfButton } from "../ui/PdfButton";
import { MoneyInput, LoadingSkeleton } from "../ui";
import { AllocationRubricSelect, rubricSpendBlockMessage, rubricSpendCheck, useAllocationSpendOptions } from "../AllocationRubricSelect";
import { AllocationSubRubricSelect, subRubricBlocks, subRubricSpendCheck, subRubricSpendError } from "../AllocationSubRubricSelect";
import { createPersonnelPayment, listPayrollAdvances, listPayrollPersonnel, loadPayrollCashBalance, PayrollCashError } from "../../services/personnelPayroll";
import type { PayrollBeneficiary, PayrollCashBalance } from "../../services/personnelPayroll";
import { printPersonnelPaymentPdf } from "../../utils/personnelPayrollPdf";
import { formatCurrencyMoney, resolveSchoolYearCurrency } from "../../utils/currency";
import { fromMoneyMinor, remainingMoney, sumMoney, toMoneyMinor } from "../../utils/money";
import type { PersonnelPayment, School, SchoolYear } from "../../types";
import { historyDay } from "../../utils/auditLabels";
import { payrollJobTitleText } from "../../utils/roleLabels";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../ui/Notice";
import { ButtonLoading } from "../ui";
import { FrenchDateField } from "../ui/FrenchDateField";

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const months = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
function inputMinor(value: string) {
  if (value && !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  try { return toMoneyMinor(Number(value || 0)); } catch { return null; }
}

export function PersonnelPaymentForm({ school, year, onRecorded }: { school: School; year: SchoolYear; onRecorded?: (payment: PersonnelPayment) => void }) {
  const [personnel, setPersonnel] = useState<PayrollBeneficiary[]>([]);
  const [beneficiaryId, setBeneficiaryId] = useState("");
  const [kind, setKind] = useState<PersonnelPayment["kind"]>("salary");
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [periodYear, setPeriodYear] = useState(new Date().getFullYear());
  const [paidAt, setPaidAt] = useState(today());
  const [gross, setGross] = useState("");
  const [deduction, setDeduction] = useState("");
  const [deductionReason, setDeductionReason] = useState("");
  const [cnss, setCnss] = useState("");
  const [tax, setTax] = useState("");
  const [description, setDescription] = useState("");
  const [allocationRubricId, setAllocationRubricId] = useState("");
  // 28/11/2026 (décision de l'utilisateur) : plus de pré-choix selon les « Fonctions concernées » ; le caissier choisit
  // toujours lui-même la rubrique puis la sous-rubrique (les deux obligatoires quand la répartition est activée).
  const spend = useAllocationSpendOptions(school.id, year.id);
  const [allocationSubRubricId, setAllocationSubRubricId] = useState("");
  const [advances, setAdvances] = useState<PersonnelPayment[]>([]);
  const [recoveries, setRecoveries] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const [lastPayment, setLastPayment] = useState<PersonnelPayment>();
  const [cashBalance, setCashBalance] = useState<PayrollCashBalance>();
  const [cashLoading, setCashLoading] = useState(true);
  const [cashError, setCashError] = useState("");
  const attempt = useRef<{ signature: string; id: string } | null>(null);
  const busyRef = useRef(false);
  const currency = resolveSchoolYearCurrency(year, school);
  const format = (value: number) => formatCurrencyMoney(value, currency);
  useEffect(() => {
    let active = true;
    void listPayrollPersonnel().then((items) => { if (active) setPersonnel(items); }).catch((cause) => { if (active) setErrorLoad(loadErrorMessage(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [errorLoadRetry.token]);
  useEffect(() => {
    let active = true;
    setCashBalance(undefined); setCashLoading(true); setCashError("");
    void loadPayrollCashBalance(year.id).then((balance) => {
      if (!active) return;
      if (balance.schoolId !== school.id || balance.currency !== currency) throw new Error("La caisse ne correspond pas à cet établissement ou à cette devise.");
      setCashBalance(balance);
    }).catch((cause) => { if (active) setCashError(loadErrorMessage(cause)); })
      .finally(() => { if (active) setCashLoading(false); });
    return () => { active = false; };
  }, [currency, school.id, year.id]);
  useEffect(() => {
    if (!beneficiaryId) { setAdvances([]); setRecoveries({}); return; }
    let active = true;
    setRecoveries({});
    void listPayrollAdvances(beneficiaryId).then((items) => { if (active) setAdvances(items); }).catch((cause) => { if (active) setErrorLoad(loadErrorMessage(cause)); });
    return () => { active = false; };
  }, [beneficiaryId, errorLoadRetry.token]);

  const grossCents = inputMinor(gross);
  const deductionCents = inputMinor(deduction), cnssCents = inputMinor(cnss), taxCents = inputMinor(tax);
  const recoveryAmounts = Object.values(recoveries).map((value) => value.trim() ? inputMinor(value) : null);
  const validAmounts = grossCents !== null && (kind === "advance" || deductionCents !== null && cnssCents !== null && taxCents !== null
    && recoveryAmounts.every((value) => value !== null));
  const recoveryCents = kind === "advance" ? 0 : recoveryAmounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const recoveryTotal = Number.isSafeInteger(recoveryCents) ? fromMoneyMinor(recoveryCents) : 0;
  const netCents = validAmounts && Number.isSafeInteger(recoveryCents) ? grossCents! - recoveryCents - (kind === "advance" ? 0 : deductionCents! + cnssCents! + taxCents!) : 0;
  const net = fromMoneyMinor(netCents);
  const availableCents = cashBalance?.availableCents;
  const shortfallCents = availableCents === undefined ? 0 : Math.max(netCents - availableCents, 0);
  const cashInsufficient = availableCents !== undefined && (availableCents < 0 || shortfallCents > 0);
  const validNet = validAmounts && Number.isSafeInteger(netCents) && netCents > 0;
  // 28/11/2026 : rubrique obligatoire quand la répartition est activée (aussi pendant la vérification), comme la dépense.
  const rubricCheck = rubricSpendCheck(spend, allocationRubricId, validNet ? netCents : 0);
  const rubricBlockMessage = rubricSpendBlockMessage(rubricCheck);
  const subRubricCheck = subRubricSpendCheck(spend, allocationRubricId, allocationSubRubricId, validNet ? netCents : 0);
  const recoverable = sumMoney(advances.filter((item) => item.currency === currency).map((item) => remainingMoney(item.amount, item.recoveredAmount)));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    setError(""); setLastPayment(undefined);
    if (!beneficiaryId || !paidAt || !gross || !validNet || kind !== "advance" && Number(deduction || 0) > 0 && !deductionReason.trim()) { setError("Complétez le bénéficiaire, la date, le montant et le motif de toute retenue."); return; }
    if (!cashBalance || cashBalance.schoolId !== school.id || cashBalance.currency !== currency) { setError("Solde de caisse indisponible : paiement bloqué."); return; }
    if (cashInsufficient) { setError("Paiement impossible : solde de caisse insuffisant."); return; }
    if (rubricBlockMessage) { setError(rubricBlockMessage); return; }
    const subRubricError = subRubricSpendError(subRubricCheck, spend.options?.currency);
    if (subRubricError) { setError(subRubricError); return; }
    const sendSubRubric = subRubricCheck.kind === "ready" ? subRubricCheck.sub.id : "";
    const lines = kind === "advance" ? [] : Object.entries(recoveries).filter(([, amount]) => Number(amount) > 0).map(([advanceId, amount]) => ({ advanceId, amount: Number(amount) }));
    if (lines.some((line) => { const advance = advances.find((item) => item.id === line.advanceId); return !advance || advance.currency !== currency || toMoneyMinor(line.amount) > toMoneyMinor(remainingMoney(advance.amount, advance.recoveredAmount)); })) { setError("Une récupération dépasse le solde de l'avance ou utilise une autre devise."); return; }
    const draft = { schoolYearId: year.id, beneficiaryId, kind, ...(kind === "advance" ? {} : { periodMonth: month, periodYear }), paidAt, amount: Number(gross), recoveries: lines,
      deduction: kind === "advance" ? 0 : Number(deduction || 0), deductionReason: kind === "advance" ? "" : deductionReason.trim(), cnss: kind === "advance" ? 0 : Number(cnss || 0), tax: kind === "advance" ? 0 : Number(tax || 0), description: description.trim() };
    const signature = JSON.stringify({ ...draft, allocationRubricId, ...(sendSubRubric ? { allocationSubRubricId: sendSubRubric } : {}) });
    const clientRequestId = attempt.current?.signature === signature ? attempt.current.id : crypto.randomUUID();
    attempt.current = { signature, id: clientRequestId };
    busyRef.current = true; setBusy(true);
    try {
      const latestBalance = await loadPayrollCashBalance(year.id);
      if (latestBalance.schoolId !== school.id || latestBalance.currency !== currency) throw new Error("La caisse ne correspond pas à cet établissement ou à cette devise.");
      if (latestBalance.availableCents !== cashBalance.availableCents) {
        setCashBalance(latestBalance);
        setError("Le solde de caisse a changé. Vérifiez les nouveaux montants avant de confirmer à nouveau.");
        return;
      }
      const payment = await createPersonnelPayment({ ...draft, clientRequestId, ...(allocationRubricId ? { allocationRubricId } : {}), ...(sendSubRubric ? { allocationSubRubricId: sendSubRubric } : {}) });
      spend.reload();
      attempt.current = null;
      setCashLoading(true);
      void loadPayrollCashBalance(year.id).then((updated) => { setCashBalance(updated); setCashError(""); })
        .catch(() => { setCashBalance(undefined); setCashError("Solde de caisse indisponible après paiement. Actualisez avant toute nouvelle opération."); })
        .finally(() => setCashLoading(false));
      setLastPayment(onRecorded ? undefined : payment);
      setBeneficiaryId(""); setKind("salary"); setMonth(new Date().getMonth() + 1); setPeriodYear(new Date().getFullYear()); setPaidAt(today());
      setGross(""); setDeduction(""); setDeductionReason(""); setCnss(""); setTax(""); setDescription(""); setAdvances([]); setRecoveries({}); setAllocationSubRubricId("");
      onRecorded?.(payment);
    } catch (cause) {
      if (cause instanceof PayrollCashError && cause.balance && cause.balance.schoolId === school.id && cause.balance.currency === currency) setCashBalance(cause.balance);
      if (cause instanceof PayrollCashError && ["cash-balance-unavailable", "cash-balance-inconsistent"].includes(cause.code)) setCashBalance(undefined);
      if (cause instanceof PayrollCashError && cause.code === "cash-balance-conflict") {
        setCashLoading(true);
        void loadPayrollCashBalance(year.id).then((updated) => { setCashBalance(updated); setCashError(""); })
          .catch(() => { setCashBalance(undefined); setCashError("Solde de caisse indisponible : paiement bloqué."); })
          .finally(() => setCashLoading(false));
      }
      setError(userFacingError(cause, "Paiement impossible."));
    }
    finally { busyRef.current = false; setBusy(false); }
  }

  // 02/01/2027 : le formulaire arrive d'un seul coup, une fois le personnel, la répartition et le solde connus (ou refusés).
  // Avant, leurs blocs d'attente étaient au-dessus des champs : tout remontait quand ils partaient. L'envoi était déjà bloqué jusque-là.
  const ready = shown || !loading && !cashLoading && Boolean(spend.options || spend.error);
  if (ready && !shown) setShown(true);
  if (!ready) return <LoadingSkeleton label="Chargement du personnel…" shape="rows" count={6} />;
  return <form className="grid min-w-0 gap-3 text-sm" data-form-grid onSubmit={(event) => void submit(event)}>
    <AllocationRubricSelect schoolId={school.id} schoolYearId={year.id} value={allocationRubricId} onChange={(value) => { setAllocationRubricId(value); setAllocationSubRubricId(""); }} spend={spend}/>
    <AllocationSubRubricSelect spend={spend} rubricId={allocationRubricId} value={allocationSubRubricId} onChange={setAllocationSubRubricId} debitMinor={validNet ? netCents : 0}/>
    <label className="grid gap-1 font-semibold">Bénéficiaire<select className="input min-w-0" value={beneficiaryId} onChange={(event) => setBeneficiaryId(event.target.value)}><option value="">Choisir un personnel</option>{personnel.map((item) => <option key={item.id} value={item.id}>{item.name} — {payrollJobTitleText(item.jobTitle, item.hasAccount, item.jobTitle === "study_director" ? item.studyFunction ?? "" : undefined)}</option>)}</select></label>
    <label className="grid gap-1 font-semibold">Nature<select className="input" value={kind} onChange={(event) => { setKind(event.target.value as PersonnelPayment["kind"]); setRecoveries({}); }}><option value="salary">Salaire</option><option value="bonus">Prime</option><option value="advance">Versement d'une avance</option></select></label>
    {kind !== "advance" && <div className="grid grid-cols-2 gap-2"><label className="grid gap-1 font-semibold">Mois concerné<select className="input min-w-0" value={month} onChange={(event) => setMonth(Number(event.target.value))}>{months.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select></label><label className="grid gap-1 font-semibold">Année concernée<input className="input min-w-0" type="number" min="2000" max="2200" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))}/></label></div>}
    <label className="grid gap-1 font-semibold">Date réelle du paiement<FrenchDateField value={paidAt} onChange={(value) => setPaidAt(value)} /></label>
    <label className="grid gap-1 font-semibold">{kind === "advance" ? "Avance versée" : kind === "salary" ? "Salaire brut" : "Prime brute"}<MoneyInput value={gross} onChange={setGross}/></label>
    {kind !== "advance" && <>
      <section className="grid gap-2 rounded border border-slate-200 p-3"><h3>Avances récupérables : {format(recoverable)}</h3>{advances.map((advance) => <div key={advance.id} className="grid min-w-0 gap-2 border-t pt-2"><label className="flex items-start gap-2"><input type="checkbox" checked={recoveries[advance.id] !== undefined} disabled={advance.currency !== currency} onChange={(event) => setRecoveries((current) => { const next = { ...current }; if (event.target.checked) next[advance.id] = String(remainingMoney(advance.amount, advance.recoveredAmount)); else delete next[advance.id]; return next; })}/><span>{advance.reference} — {historyDay(advance.paidAt)} — solde {formatCurrencyMoney(remainingMoney(advance.amount, advance.recoveredAmount), advance.currency)}{advance.currency !== currency ? " (devise incompatible)" : ""}</span></label>{recoveries[advance.id] !== undefined && <label className="grid gap-1">Montant à récupérer<MoneyInput value={recoveries[advance.id]} onChange={(value) => setRecoveries((current) => ({ ...current, [advance.id]: value }))}/></label>}</div>)}{advances.length === 0 && <p>Aucune avance récupérable.</p>}</section>
      <label className="grid gap-1 font-semibold">Autre retenue<MoneyInput value={deduction} onChange={setDeduction}/></label>
      {Number(deduction || 0) > 0 && <label className="grid gap-1 font-semibold">Motif de retenue<input className="input" value={deductionReason} onChange={(event) => setDeductionReason(event.target.value)}/></label>}
      <label className="grid gap-1 font-semibold">CNSS (saisie manuelle)<MoneyInput value={cnss} onChange={setCnss}/></label>
      <label className="grid gap-1 font-semibold" data-form-alone={Number(deduction || 0) > 0 ? undefined : ""}>Impôt (saisie manuelle)<MoneyInput value={tax} onChange={setTax}/></label>
      <p>Total des avances récupérées : {format(recoveryTotal)}</p>
    </>}
    <label className="grid gap-1 font-semibold">Description<textarea className="input min-h-20" value={description} onChange={(event) => setDescription(event.target.value)}/></label>
    <strong>Net à payer : {format(net)}</strong>
    <section className="grid min-w-0 gap-2 rounded border border-slate-200 bg-slate-50 p-3" aria-label="Solde de caisse">
      <p className="font-semibold">Caisse de l'établissement · {currency}</p>
      {cashLoading ? <LoadingSkeleton label="Chargement du solde disponible…" shape="line" /> : cashError ? <ErrorNotice error={cashError} /> : cashBalance ? <>
        <p>Solde disponible : <strong>{format(cashBalance.availableCents / 100)}</strong></p>
        <p>Montant net à décaisser : <strong>{format(net)}</strong></p>
        <p>Solde après paiement : <strong>{format((cashBalance.availableCents - netCents) / 100)}</strong></p>
        {cashInsufficient && <Notice tone="error" role="alert">Paiement impossible : solde de caisse insuffisant. Montant manquant : {format(shortfallCents / 100)}. Veuillez approvisionner la caisse ou corriger le paiement.</Notice>}
      </> : <Notice tone="error" role="alert">Solde de caisse indisponible : paiement bloqué.</Notice>}
    </section>
    <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Le personnel et ses avances n'ont pas pu être chargés" /><ErrorNotice error={error} />
    {lastPayment && <div role="status" className="grid gap-2 rounded bg-green-50 p-3 text-green-800"><span>Paiement enregistré : {lastPayment.reference}</span><PdfButton className="pdf-export-button" onClick={() => void printPersonnelPaymentPdf(lastPayment, school)} /></div>}
    <button type="submit" disabled={busy || loading || cashLoading || !cashBalance || cashInsufficient || !beneficiaryId || !validNet || !!rubricBlockMessage || subRubricBlocks(subRubricCheck)} className="primary-button justify-center"><ButtonLoading busy={busy} label="Enregistrement du paiement du personnel…" shortLabel="Enregistrement…">{"Enregistrer le paiement personnel"}</ButtonLoading></button>
  </form>;
}
