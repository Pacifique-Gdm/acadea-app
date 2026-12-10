// Lot 3 : onglet (ou tiroir) « Enfants » du personnel. Même présentation que l'onglet « Enfants » du parent :
// frais attendus après la décision de l'administrateur, montant payé, solde, détail par frais et reçus.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMenuToolTrigger, type MenuToolTrigger } from "../ui/MenuFamilies";
import { Baby, Download } from "lucide-react";
import { AdminDrawer, BlockSkeleton, Metric } from "../ui";
import { ErrorNotice } from "../ui/ErrorNotice";
import { PaymentListSkeleton } from "../ui/Skeleton";
import { StudentPhoto } from "../students/StudentPhoto";
import { hasNewStaffPayment, loadStaffChildren, readStaffChildrenRefresh, readStaffPaymentNotificationIds, readStaffSchoolYears, requestStaffChildrenRefresh, staffChildSupportLabel, subscribeStaffChildrenRefresh, subscribeStaffPaymentNotificationIds, subscribeStaffSchoolYears, type StaffChildrenResult } from "../../services/staffChildren";
import { getStudentFeeSummaries } from "../../utils/studentFeeSummary";
import { formatCurrencyMoney } from "../../utils/currency";
import { sumMoney } from "../../utils/money";
import { formatStudentClassName } from "../../utils/studentClasses";
import { generateReceiptPdf } from "../../utils/pdf";
import { userFacingError } from "../../utils/userFacingError";
import { createLoadCache } from "../../utils/loadCache";
import { auth } from "../../firebase";
import type { School } from "../../types";
import { formatFrenchDay } from "../../utils/frenchDay";
import { formatPercentFr } from "../../utils/percentFr";
import { childProgressBarTone, childProgressLabelTone } from "../../utils/childProgressTone";

export const STAFF_NO_CHILDREN_MESSAGE = "Aucun enfant à votre charge n'est enregistré dans cet établissement.";

/** Comme pour l'Année scolaire : la réponse est gardée pendant la session. Rouvrir l'onglet ou le tiroir
 * l'affiche tout de suite, sans nouvel appel. Relecture seulement si un vrai changement arrive (nouvelle
 * notification « Paiement enregistré » pour ce membre du personnel), si l'année active change, ou sur la flèche
 * « Actualiser » de l'en-tête. */
type StaffChildrenCacheEntry = { result: StaffChildrenResult; seenPaymentIds: string[]; refreshSeen: number };
const staffChildrenCache = createLoadCache<StaffChildrenCacheEntry>(10);
const staffChildrenCacheKey = (school: Pick<School, "id" | "activeSchoolYearId">, viewer = auth?.currentUser?.uid ?? "") => `${viewer}:${school.id}:${school.activeSchoolYearId ?? ""}`;

export function StaffChildrenContent({ school }: { school: School }) {
  const cacheKey = staffChildrenCacheKey(school);
  const initial = staffChildrenCache.peek(cacheKey);
  const [data, setData] = useState<StaffChildrenResult | undefined>(() => initial?.result);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(() => !initial);
  const [busyPaymentId, setBusyPaymentId] = useState("");
  const paymentSignal = useSyncExternalStore(subscribeStaffPaymentNotificationIds, readStaffPaymentNotificationIds);
  const paymentSignalRef = useRef(paymentSignal);
  paymentSignalRef.current = paymentSignal;
  const schoolYears = useSyncExternalStore(subscribeStaffSchoolYears, readStaffSchoolYears);
  const yearName = schoolYears.find((year) => year.id === data?.schoolYearId)?.name;
  const headerRefresh = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh);
  useEffect(() => {
    const cached = staffChildrenCache.peek(cacheKey);
    const newPayment = Boolean(cached && hasNewStaffPayment(cached.seenPaymentIds, paymentSignal));
    const refreshAsked = Boolean(cached && cached.refreshSeen !== headerRefresh);
    if (cached && !newPayment && !refreshAsked) { setData(cached.result); setLoading(false); setError(""); return undefined; }
    if (newPayment || refreshAsked) staffChildrenCache.clear();
    let active = true;
    setLoading(true); setError("");
    const seenPaymentIds = paymentSignalRef.current ? paymentSignalRef.current.split("|") : [];
    const refreshSeen = headerRefresh;
    staffChildrenCache.load(cacheKey, () => loadStaffChildren().then((result) => ({ result, seenPaymentIds, refreshSeen })))
      .then((entry) => { if (active) setData(entry.result); })
      .catch((reason) => { if (active) setError(userFacingError(reason, "Chargement de vos enfants impossible.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [cacheKey, paymentSignal, headerRefresh]);

  return <section className="grid min-w-0 gap-4" data-staff-children>
    {loading && !data && <BlockSkeleton className="h-32" label="Chargement de vos enfants" />}
    {loading && !data && <PaymentListSkeleton />}
    <ErrorNotice error={error} onRetry={requestStaffChildrenRefresh} />
    {!error && data && data.children.length === 0 && <p role="status" className="rounded border border-slate-200 bg-white p-6 text-center text-sm font-semibold text-slate-700">{STAFF_NO_CHILDREN_MESSAGE}</p>}
    {data && data.children.map(({ student, decision, payments }) => {
      const currency = data.currency;
      const money = (value: number) => formatCurrencyMoney(value, currency);
      const summaries = getStudentFeeSummaries(student, data.feeTypes, payments);
      const totals = summaries.reduce((sum, item) => ({ expected: sumMoney([sum.expected, item.expected]), paid: sumMoney([sum.paid, item.paid]), remaining: sumMoney([sum.remaining, item.remaining]) }), { expected: 0, paid: 0, remaining: 0 });
      const progress = totals.expected > 0 ? Math.min(100, Math.round((totals.paid / totals.expected) * 100)) : 100;
      const sorted = [...payments].sort((a, b) => String(b.createdAt ?? b.paidAt).localeCompare(String(a.createdAt ?? a.paidAt)));
      return <article key={student.id} className="min-w-0 rounded border border-slate-200 bg-white p-4" data-staff-child={student.id}>
        {/* Même carte que l'onglet « Enfants » du parent (ParentPortal) : photo à gauche du nom, une seule bande remplie au pourcentage. */}
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 text-xl font-bold text-ink sm:h-20 sm:w-20">
            <StudentPhoto student={student} className="h-full w-full object-cover" fallback={student.prenom?.slice(0, 1) || student.nom?.slice(0, 1) || "?"} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-bold leading-tight text-ink min-[360px]:text-base sm:text-xl">{student.nom} {student.postnom} {student.prenom}</p>
            <p className="break-words text-sm text-slate-500">{formatStudentClassName(student)}{yearName && ` | ${yearName}`}</p>
          </div>
        </div>
        <p className="mt-3 inline-block rounded bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800">{staffChildSupportLabel(decision, totals.expected > 0)}</p>
        {summaries.length === 0 && <p className="mt-4 text-sm text-slate-500">Aucun frais défini pour cette classe.</p>}
        {summaries.length > 0 && <>
          <div className={`relative mt-4 overflow-hidden rounded px-2 py-1 text-xs font-semibold ${childProgressLabelTone(progress)}`} data-child-progress={progress}>
            {formatPercentFr(progress)} payé
            <div aria-hidden="true" className={`absolute inset-0 px-2 py-1 text-[#020617] ${childProgressBarTone(progress)}`} style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }}>{formatPercentFr(progress)} payé</div>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <Metric label="Total frais" value={money(totals.expected)} />
            <Metric label="Total payé" value={money(totals.paid)} />
            <Metric label="Solde" value={money(totals.remaining)} />
          </div>
          {summaries.length > 1 && <div className="mt-4 rounded border border-slate-100 bg-slate-50 p-3">
            <p className="mb-3 text-sm font-semibold text-ink">Progression par type de frais</p>
            <div className="grid gap-3">
              {summaries.map((summary) => {
                // Frais entièrement pris en charge : rien à payer, donc barre pleine, comme la grande bande.
                const summaryProgress = summary.expected > 0 ? Math.min(100, Math.round((summary.paid / summary.expected) * 100)) : 100;
                return <div key={summary.feeTypeId} className="min-w-0 rounded bg-white p-3 shadow-sm">
                <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <p className="break-words text-sm font-bold text-ink">{summary.feeName}</p>
                  <p className="break-words text-xs font-semibold text-slate-500">{money(summary.paid)} / {money(summary.expected)}</p>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded bg-slate-100">
                  <div className={`h-full rounded transition-colors ${childProgressBarTone(summaryProgress)}`} style={{ width: `${summaryProgress}%` }} />
                </div>
                <div className="mt-2 grid gap-2 text-xs text-slate-600 sm:grid-cols-3">
                  <span>Attendu : <strong>{money(summary.expected)}</strong></span>
                  <span>Payé : <strong>{money(summary.paid)}</strong></span>
                  <span>Solde : <strong>{money(summary.remaining)}</strong></span>
                </div>
              </div>;
              })}
            </div>
          </div>}
        </>}
        <div className="mt-4 grid gap-2">
          <p className="text-sm font-semibold text-ink">Historique des paiements</p>
          {sorted.length === 0 && (loading ? <PaymentListSkeleton /> : <p className="text-sm text-slate-500">Aucun paiement enregistré.</p>)}
          {sorted.map((payment) => {
            const fee = data.feeTypes.find((item) => item.id === payment.feeTypeId);
            return <div key={payment.id} className="flex min-w-0 flex-col gap-2 rounded bg-slate-50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><span className="font-semibold text-ink">{formatCurrencyMoney(payment.amount, payment.currency ?? currency)}</span><span className="break-words text-slate-500"> | {fee?.name ?? "Frais"} | {formatFrenchDay(payment.paidAt)}</span></div>
              <button type="button" disabled={!fee || busyPaymentId === payment.id} aria-busy={busyPaymentId === payment.id} className="inline-flex w-full items-center justify-center gap-2 rounded bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto" title="Télécharger le reçu PDF"
                onClick={() => { if (!fee) return; setBusyPaymentId(payment.id); void generateReceiptPdf(payment, student, fee, school).finally(() => setBusyPaymentId("")); }}>
                <Download className="h-4 w-4" /> PDF
              </button>
            </div>;
          })}
        </div>
      </article>;
    })}
  </section>;
}

/** Lot 3 : bouton du Menu (modules qui ont déjà 5 onglets) qui ouvre le même contenu dans un tiroir. */
// menu : modèle des cartes voisines. « admin » = Menu de l'administrateur d'école (carré gris, titre et texte) ;
// « secretary » = Menu du secrétariat (carré bleu, titre seul) ; sinon (direction des études, conseillers) : cartes sans carré.
export function StaffChildrenEntry({ school, menu, trigger: triggerProp }: { school: School; menu?: "admin" | "secretary"; trigger?: MenuToolTrigger }) {
  const [open, setOpen] = useState(false);
  const trigger = useMenuToolTrigger(triggerProp);
  return <>
    {trigger ? trigger(() => setOpen(true)) : menu === "admin" ? <button type="button" data-staff-children-entry className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint" onClick={() => setOpen(true)}>
      <span className="flex min-w-0 items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><Baby className="h-5 w-5" /></span><span className="min-w-0"><span className="block break-words font-bold text-ink">Enfants</span><span className="mt-1 block break-words text-sm text-slate-500">Enfants à votre charge dans cet établissement.</span></span></span>
    </button>
    : menu === "secretary" ? <button type="button" data-staff-children-entry className="flex min-w-0 items-center gap-3 rounded border border-slate-200 bg-white p-4 text-left transition hover:border-blue-300 hover:bg-blue-50/40" onClick={() => setOpen(true)}>
      <span className="rounded bg-blue-50 p-2 text-blue-700"><Baby className="h-5 w-5" /></span><span className="font-bold text-ink">Enfants</span>
    </button>
    : <button type="button" data-staff-children-entry className="flex items-center gap-3 rounded border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600" onClick={() => setOpen(true)}>
      <Baby className="h-5 w-5 shrink-0" /><span className="min-w-0"><strong className="block">Enfants</strong><span className="block text-sm text-slate-500">Enfants à votre charge dans cet établissement.</span></span>
    </button>}
    {open && <AdminDrawer title="Enfants" closeLabel="Fermer Enfants" onClose={() => setOpen(false)}><StaffChildrenContent school={school} /></AdminDrawer>}
  </>;
}
