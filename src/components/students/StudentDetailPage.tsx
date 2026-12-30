import { useAdSuppression } from "../../services/adSuppression";
import { PdfButton } from "../ui/PdfButton";
import { useMemo, useState, type ReactNode } from "react";
import { Plus, Search, UserMinus, X } from "lucide-react";
import { ActionSnackbar, AdminDrawer, FormPanel, LoadingSkeleton, Metric } from "../ui";
import { linkParentToStudent, unlinkParentFromStudent } from "../../services/provisioning";
import { buildSchoolYearDataIndexes } from "../../utils/dataIndexes";
import { historyDay } from "../../utils/auditLabels";
import { resolvePaymentCashierName } from "../../utils/finance";
import { sumMoney } from "../../utils/money";
import { activityTimestamp } from "../../utils/activityHistory";
import { generateReceiptPdf } from "../../utils/pdf";
import { MISSING_FINANCIAL_OPERATION_SCHOOL_ERROR, resolveFinancialOperationSchool } from "../../utils/financialOperationSchool";
import { getStudentDetachedPaid, getStudentFeeSummaries } from "../../utils/studentFeeSummary";
import { formatStudentClassName } from "../../utils/studentClasses";
import { displayStudentBirthDate } from "../../utils/studentBirthDate";
import { formatCurrencyMoney, resolveSchoolYearCurrency } from "../../utils/currency";
import { schoolOptionDisplayName } from "../../utils/schoolOptions";
import { isArchivedStudent } from "../../utils/studentUtils";
import { applyParentLinkResult, applyParentUnlinkResult, isExactParentLinkConfirmation, isExactParentUnlinkConfirmation, PARENT_LINK_CONFIRMATION, PARENT_UNLINK_CONFIRMATION } from "../../utils/parentStudentLink";
import type { AppData, AppUser, ParentProfile, School, SchoolYear } from "../../types";
import { StudentPhoto } from "./StudentPhoto";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { FinancialWaiting } from "../finance/FinancialReadiness";
import { closeButtonClass } from "../ui/closeButton";
import { usePhoneBack } from "../ui/phoneBack";
import { hasTypedText } from "../ui/typedFields";
import { sexLabel } from "../../utils/sexLabel";
import { Matricule } from "../ui/Matricule";
import { terminalNumber } from "../../utils/terminalNumber";
import { ButtonBar } from "../ui/ButtonBar";

/** Classe · matricule · statut : le point est devant chaque information et disparaît quand elle commence une ligne. */
const FICHE_LIGNE = "-ml-4 flex min-w-0 flex-wrap items-center gap-y-1 text-sm text-slate-600 [&>*]:relative [&>*]:min-w-0 [&>*]:break-words [&>*]:pl-4 [&>*]:before:absolute [&>*]:before:left-1.5 [&>*]:before:content-['·']";
const BACK_LABEL = "Retour à la liste des élèves";
/** À l'écran seulement : la base, les imports et les exports gardent M / F. */

type StudentDetailYearData = Pick<AppData, "students" | "parents" | "feeTypes" | "payments" | "auditLogs">;

export function StudentDetailPage({
  studentId,
  user,
  data,
  yearData,
  year,
  school,
  updateData,
  onBack: leavePage,
  formatArchiveDate,
  canLinkParent = true,
  schoolsById,
  header,
  beforeDetails,
  showPaymentSummary = true,
  showPayments = true,
  showParent = true,
  financialLoading = false,
  financialError = "",
  onFinancialRetry,
  parentLoading = false,
  parentError = "",
}: {
  studentId: string;
  user: AppUser;
  data: AppData;
  yearData: StudentDetailYearData;
  year: SchoolYear;
  school: School;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  onBack: () => void;
  createId: (prefix: string) => string;
  formatArchiveDate: (value?: string) => string;
  canLinkParent?: boolean;
  schoolsById?: ReadonlyMap<string, School>;
  header?: ReactNode;
  beforeDetails?: ReactNode;
  showPaymentSummary?: boolean;
  /** false : compte qui ne charge ni frais ni paiements (Directeurs, Préfet) ; jamais de faux « 0,00 ». */
  showPayments?: boolean;
  /** false : compte qui ne charge pas les parents ; jamais de faux « Non renseigné ». */
  showParent?: boolean;
  financialLoading?: boolean;
  financialError?: string;
  /** Reprise (flèche ↻ de l'en-tête) du message d'échec de lecture des paiements. */
  onFinancialRetry?: () => void;
  parentLoading?: boolean;
  parentError?: string;
}) {
  // Écran financier : jamais de publicité dans l'en-tête.
  useAdSuppression();
  // La croix et le retour du téléphone : même fonction, même question.
  const onBack = usePhoneBack(true, leavePage, "fiche", () => hasTypedText());
  const [parentLinkOpen, setParentLinkOpen] = useState(false);
  const [parentLinkSearch, setParentLinkSearch] = useState("");
  const [parentLinkTarget, setParentLinkTarget] = useState<ParentProfile | null>(null);
  const [parentLinkConfirmation, setParentLinkConfirmation] = useState("");
  const [parentLinkError, setParentLinkError] = useState("");
  const [parentLinkBusy, setParentLinkBusy] = useState(false);
  const [parentUnlinkOpen, setParentUnlinkOpen] = useState(false);
  const [parentUnlinkConfirmation, setParentUnlinkConfirmation] = useState("");
  const [parentUnlinkError, setParentUnlinkError] = useState("");
  const [parentUnlinkBusy, setParentUnlinkBusy] = useState(false);
  const [parentFeedback, setParentFeedback] = useState("");
  const [paymentDocumentError, setPaymentDocumentError] = useState("");
  const detailIndexes = useMemo(() => buildSchoolYearDataIndexes(yearData.students, yearData.feeTypes, yearData.payments), [yearData.students, yearData.feeTypes, yearData.payments]);
  const student = detailIndexes.studentsById.get(studentId);
  const parentLinkResults = useMemo(() => {
    const search = parentLinkSearch.trim().toLocaleLowerCase("fr");
    if (!search) return [];
    return data.parents.filter((parent) => {
      if (parent.schoolId !== school.id) return false;
      const text = `${parent.fullName} ${parent.phone} ${parent.email} ${parent.address}`.toLocaleLowerCase("fr");
      return text.includes(search);
    });
  }, [data.parents, parentLinkSearch, school.id]);

  async function linkStudentToParent(parent: ParentProfile) {
    if (!student || !canManageParentLink || parent.schoolId !== school.id) return;
    setParentLinkBusy(true);
    setParentLinkError("");
    try {
      const result = await linkParentToStudent({
        schoolId: school.id,
        schoolYearId: year.id,
        studentId: student.id,
        parentId: parent.id,
        confirmation: PARENT_LINK_CONFIRMATION,
      });
      updateData(applyParentLinkResult(data, result), { persist: false });
      setParentLinkOpen(false);
      setParentLinkSearch("");
      setParentLinkTarget(null);
      setParentLinkConfirmation("");
      setParentLinkError("");
      setParentFeedback("Le parent a été lié à cet élève.");
    } catch (error) {
      setParentLinkError(userFacingError(error, "Liaison du parent impossible."));
    } finally {
      setParentLinkBusy(false);
    }
  }

  if (!student) {
    return (
      <section className="relative grid gap-4">
        <button onClick={onBack} className={`absolute right-3 top-3 ${closeButtonClass}`} title={BACK_LABEL} aria-label={BACK_LABEL} type="button"><X className="h-4 w-4" /></button>
        <FormPanel title="Élève introuvable">
          <p className="text-sm text-slate-500">Aucun élève ne correspond à ce dossier dans l'année scolaire sélectionnée.</p>
        </FormPanel>
      </section>
    );
  }
  const paymentStudent = student;

  const feeSummaries = getStudentFeeSummaries(student, yearData.feeTypes, yearData.payments, detailIndexes);
  const balance = feeSummaries.reduce(
    (totals, summary) => ({
      expected: sumMoney([totals.expected, summary.expected]),
      paid: sumMoney([totals.paid, summary.paid]),
      remaining: sumMoney([totals.remaining, summary.remaining]),
      overpaid: sumMoney([totals.overpaid, summary.overpaid]),
    }),
    { expected: 0, paid: 0, remaining: 0, overpaid: getStudentDetachedPaid(student, yearData.feeTypes, yearData.payments, detailIndexes) },
  );
  const payments = [...(detailIndexes.paymentsByStudentId.get(student.id) ?? [])].sort(
    (first, second) => activityTimestamp(second.createdAt ?? second.paidAt) - activityTimestamp(first.createdAt ?? first.paidAt),
  );
  const parent = yearData.parents.find((item) => item.id === student.parentId);
  const canManageParentLink = canLinkParent
    && year.status === "active"
    && (user.role === "school_admin" || user.role === "secretary")
    && user.schoolId === school.id;
  const progress = balance.expected > 0 ? Math.min(100, Math.round((balance.paid / balance.expected) * 100)) : 0;
  const archived = isArchivedStudent(student);

  async function generatePaymentReceipt(payment: (typeof payments)[number]) {
    const fee = detailIndexes.feeTypesById.get(payment.feeTypeId);
    const operationSchool = schoolsById
      ? resolveFinancialOperationSchool(payment, schoolsById)
      : (payment.schoolId === school.id ? school : undefined);
    if (!operationSchool) {
      setPaymentDocumentError(MISSING_FINANCIAL_OPERATION_SCHOOL_ERROR);
      return;
    }
    if (!fee) {
      setPaymentDocumentError("Impossible de générer le document : le type de frais lié à ce paiement est introuvable.");
      return;
    }
    setPaymentDocumentError("");
    await generateReceiptPdf(payment, paymentStudent, fee, operationSchool, resolvePaymentCashierName(payment, yearData.auditLogs));
  }

  function openParentUnlink() {
    if (!parent || !canManageParentLink) return;
    setParentUnlinkConfirmation("");
    setParentUnlinkError("");
    setParentUnlinkOpen(true);
  }

  function closeParentLink() {
    setParentLinkOpen(false);
    setParentLinkTarget(null);
    setParentLinkConfirmation("");
    setParentLinkError("");
    setParentLinkSearch("");
  }

  function closeParentUnlink() {
    if (parentUnlinkBusy) return;
    setParentUnlinkOpen(false);
    setParentUnlinkConfirmation("");
    setParentUnlinkError("");
  }

  async function confirmParentUnlink() {
    if (!student || !parent || parentUnlinkBusy) return;
    if (!isExactParentUnlinkConfirmation(parentUnlinkConfirmation)) {
      setParentUnlinkError(`Veuillez saisir exactement ${PARENT_UNLINK_CONFIRMATION}.`);
      return;
    }

    setParentUnlinkBusy(true);
    setParentUnlinkError("");
    const studentIdToUnlink = student.id;
    const parentIdToUnlink = parent.id;
    try {
      const result = await unlinkParentFromStudent({
        schoolId: school.id,
        schoolYearId: year.id,
        studentId: studentIdToUnlink,
        parentId: parentIdToUnlink,
        confirmation: parentUnlinkConfirmation,
      });
      updateData(applyParentUnlinkResult(data, {
        studentId: studentIdToUnlink,
        parentId: parentIdToUnlink,
        parentStudentIds: result.parentStudentIds,
      }), { persist: false });
      setParentUnlinkOpen(false);
      setParentUnlinkConfirmation("");
      setParentFeedback("Le parent a été délié de cet élève.");
    } catch (error) {
      setParentUnlinkError(userFacingError(error, "Déliaison du parent impossible."));
    } finally {
      setParentUnlinkBusy(false);
    }
  }

  return (
    <section className="grid min-w-0 gap-4">
      <ActionSnackbar message={parentFeedback} onClose={() => setParentFeedback("")} />

      <div className="relative min-w-0">
      {/* Croix dans le coin de la carte ; un en-tête fourni (Contrôle de la Coordination) a déjà son propre retour. */}
      {!header && <button onClick={onBack} className={`absolute right-3 top-3 ${closeButtonClass}`} title={BACK_LABEL} aria-label={BACK_LABEL} type="button"><X className="h-4 w-4" /></button>}
      {/* 30/12/2026 (Pacifique) : carte compacte. Tout est à DROITE de la photo, qui prend la hauteur du texte sans être déformée ;
          rien dessous. Nom, puis classe · matricule · statut. L'année n'est écrite que si ce n'est pas l'année en cours.
          La place de la croix est réservée dans le texte : elle ne pousse rien vers le bas. */}
      {header ?? <article className="min-w-0 rounded border border-slate-200 bg-white p-3 shadow-sm" data-fiche-eleve-carte>
        <div className="flex min-w-0 items-stretch gap-3">
          <div className="relative flex w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 text-xl font-bold text-ink sm:w-14" data-fiche-eleve-photo>
            <StudentPhoto student={student} className="absolute inset-0 h-full w-full object-cover" fallback={student.prenom?.slice(0, 1) || student.nom?.slice(0, 1) || "?"} />
          </div>
          <div className="min-w-0 flex-1" data-fiche-eleve-infos>
            <span className="float-right h-7 w-10" aria-hidden="true" />
            <h1 className="titre-fenetre">{student.nom} {student.postnom} {student.prenom}</h1>
            <div className="mt-1 overflow-hidden">
              <div className={FICHE_LIGNE}>
                <p data-fiche-eleve-classe>{formatStudentClassName({ ...student, option: student.option ? schoolOptionDisplayName(school, student.option) : student.option })}</p>
                {student.matricule && <p><Matricule value={student.matricule} /></p>}
                {year.status !== "active" && <p data-fiche-eleve-annee>{year.name}</p>}
                <p><span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${archived ? "bg-slate-200 text-slate-700" : "bg-mint/10 text-mint"}`} data-fiche-eleve-statut>{archived ? "Archivé" : "Actif"}</span></p>
              </div>
            </div>
          </div>
        </div>
      </article>}
      </div>

      {beforeDetails}

      <section className="grid min-w-0 gap-4">
        <FormPanel title="Informations générales">
          <div className="-mx-1 -mb-1 -mt-1 grid min-w-0 grid-cols-2 gap-1.5" data-fiche-eleve-cases>
          <Metric compact label="Sexe" value={sexLabel(student.sexe)} />
          <Metric compact label="Date de naissance" value={displayStudentBirthDate(student.birthDate)} />
          {student.matricule && <p className="col-span-2 rounded bg-slate-50 px-2 py-1.5 text-xs text-slate-500" data-terminal-number data-texte-non>Numéro pour le terminal : <span className="whitespace-nowrap text-sm font-bold text-ink">{terminalNumber(student.matricule)}</span></p>}
          <Metric compact wide label="Adresse" value={student.address?.trim() || "Non renseignée"} />
          {!showParent ? null : parentLoading ? <div className="col-span-2"><LoadingSkeleton label="Chargement du parent…" shape="rows" count={1} /></div> : parentError ? <div className="col-span-2"><ErrorNotice error={parentError} /></div> : parent && canManageParentLink ? (
            <div className="col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1.5" data-fiche-eleve-parent>
              <div className="min-w-0 flex-auto">
                <p className="text-xs text-slate-500">Parent</p>
                <p className="break-words text-sm font-bold text-ink">{parent.fullName}</p>
              </div>
              <button onClick={openParentUnlink} className="ml-auto inline-flex shrink-0 items-center justify-center gap-1.5 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-sm font-semibold text-red-700 transition hover:bg-red-100" type="button">
                <UserMinus className="h-4 w-4" /> Délier le parent
              </button>
            </div>
          ) : parent ? (
            <Metric compact wide label="Parent" value={parent.fullName} />
          ) : canManageParentLink ? (
            <div className="col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1.5" data-fiche-eleve-parent>
              <div className="min-w-0 flex-auto">
                <p className="text-xs text-slate-500">Parent</p>
                <p className="break-words text-sm font-bold text-ink">Non renseigné</p>
              </div>
              <button onClick={() => { closeParentLink(); setParentLinkOpen(true); }} className="primary-button ml-auto shrink-0 gap-1.5 px-2.5 py-1.5" type="button">
                <Plus className="h-4 w-4" /> Lier à un parent
              </button>
            </div>
          ) : <Metric compact wide label="Parent" value="Non renseigné" />}
          {archived && (
            <>
              <Metric compact wide label="Motif d'archivage" value={student.exitReasonDetails ?? student.exitReason ?? "Motif non renseigné"} />
              <Metric compact wide label="Date d'archivage" value={formatArchiveDate(student.deletedAt)} />
            </>
          )}
          </div>
        </FormPanel>

        {showPayments && showPaymentSummary && (financialLoading ? <LoadingSkeleton label="Chargement des paiements…" shape="cards" count={3} /> : financialError ? <FinancialWaiting readiness={{ pending: true, error: financialError, retry: onFinancialRetry }} /> : <FormPanel title="Paiements">
          <Metric label="Total frais" value={formatCurrencyMoney(balance.expected, resolveSchoolYearCurrency(year, school))} />
          <Metric label="Total payé" value={formatCurrencyMoney(balance.paid, resolveSchoolYearCurrency(year, school))} />
          <Metric label="Solde" value={formatCurrencyMoney(balance.remaining, resolveSchoolYearCurrency(year, school))} />
          {balance.overpaid > 0 && <Metric label="Trop-perçu" value={formatCurrencyMoney(balance.overpaid, resolveSchoolYearCurrency(year, school))} />}
          <div className="h-3 overflow-hidden rounded bg-slate-100">
            <div className="h-full rounded bg-mint" style={{ width: `${progress}%` }} />
          </div>
        </FormPanel>)}

        {showPayments && !financialLoading && !financialError && <FormPanel title="Historique des paiements">
          <ErrorNotice error={paymentDocumentError} />
          <div className="max-h-80 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
            {payments.length === 0 && <p className="text-sm text-slate-500">Aucun paiement enregistré.</p>}
            {payments.map((payment) => {
              const fee = detailIndexes.feeTypesById.get(payment.feeTypeId);
              return (
                <div key={payment.id} className="min-w-0 rounded border border-slate-100 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-ink">{fee?.name ?? "Frais"}</p>
                    <PdfButton onClick={() => void generatePaymentReceipt(payment)} className="pdf-export-button shrink-0 px-3" title="Voir le reçu PDF" aria-label={`Voir le reçu PDF du paiement ${payment.receiptNumber ?? `du ${historyDay(payment.paidAt)}`}`} />
                  </div>
                  <p className="break-words text-slate-500">{formatCurrencyMoney(payment.amount, payment.currency ?? resolveSchoolYearCurrency(year, school))} | {historyDay(payment.paidAt)} | {payment.cashierName}</p>
                </div>
              );
            })}
          </div>
        </FormPanel>}
      </section>
      {canManageParentLink && parentLinkOpen && (
        <AdminDrawer title="Lier à un parent" onClose={closeParentLink} closeLabel="Fermer la liaison parent">
          <div className="grid gap-3">
            <label className="flex min-w-0 items-center gap-2 rounded border border-slate-200 bg-white px-3 py-2">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                value={parentLinkSearch}
                onChange={(event) => setParentLinkSearch(event.target.value)}
                className="min-w-0 flex-1 outline-none"
                placeholder="Rechercher un parent"
              />
            </label>
            {!parentLinkSearch.trim() && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Saisissez un nom, téléphone, e-mail ou adresse pour rechercher un parent.</p>}
            {parentLinkSearch.trim() && parentLinkResults.length === 0 && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun parent trouvé.</p>}
            <div className="grid gap-2">
              {parentLinkResults.map((parentItem) => (
                <button
                  key={parentItem.id}
                  onClick={() => {
                    setParentLinkTarget(parentItem);
                    setParentLinkConfirmation("");
                    setParentLinkError("");
                  }}
                  className="min-w-0 rounded border border-slate-200 bg-white p-3 text-left transition hover:border-ink hover:bg-slate-50"
                  type="button"
                >
                  <span className="block break-words font-semibold text-ink">{parentItem.fullName}</span>
                  <span className="mt-1 block break-words text-sm text-slate-500">{parentItem.phone || "Téléphone non renseigné"} · {parentItem.email || "E-mail non renseigné"}</span>
                  {parentItem.address && <span className="mt-1 block break-words text-xs text-slate-400">{parentItem.address}</span>}
                </button>
              ))}
            </div>
            {parentLinkTarget && (
              <div className="grid gap-3 rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="dialog" aria-label="Confirmer la liaison du parent">
                <p>Vous êtes sur le point de lier <strong>{parentLinkTarget.fullName}</strong> à cet élève.</p>
                <p>Pour confirmer, saisissez exactement&nbsp;: <strong>{PARENT_LINK_CONFIRMATION}</strong></p>
                <label className="grid gap-1 font-semibold">
                  Confirmation
                  <input
                    className="input bg-white"
                    value={parentLinkConfirmation}
                    placeholder={PARENT_LINK_CONFIRMATION}
                    onChange={(event) => setParentLinkConfirmation(event.target.value)}
                  />
                </label>
                <ErrorNotice error={parentLinkError} />
                <ButtonBar className="grid grid-cols-2 gap-2">
                  <button type="button" className="secondary-button justify-center" onClick={() => { setParentLinkTarget(null); setParentLinkConfirmation(""); setParentLinkError(""); }}>Annuler</button>
                  <button
                    type="button"
                    className="primary-button justify-center disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={parentLinkBusy || !isExactParentLinkConfirmation(parentLinkConfirmation)}
                    onClick={() => {
                      if (!parentLinkTarget || !isExactParentLinkConfirmation(parentLinkConfirmation)) {
                        setParentLinkError(`Veuillez saisir exactement ${PARENT_LINK_CONFIRMATION}.`);
                        return;
                      }
                      void linkStudentToParent(parentLinkTarget);
                    }}
                  >
                    Confirmer la liaison
                  </button>
                </ButtonBar>
              </div>
            )}
          </div>
        </AdminDrawer>
      )}
      {canManageParentLink && parent && parentUnlinkOpen && (
        <AdminDrawer title="Délier le parent" onClose={closeParentUnlink} closeLabel="Fermer la confirmation de déliaison">
          <div className="grid gap-4">
            <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <p>Vous êtes sur le point de délier <strong>{parent.fullName}</strong> de l’élève <strong>{student.nom} {student.postnom} {student.prenom}</strong>.</p>
              <p className="mt-2">Cette action supprimera uniquement leur relation. Le compte Parent et ses liens avec d’autres enfants seront conservés.</p>
              <p className="mt-2">Pour confirmer, saisissez exactement&nbsp;: <strong>{PARENT_UNLINK_CONFIRMATION}</strong></p>
            </div>
            <label className="grid gap-1 text-sm font-semibold">
              Confirmation
              <input
                className="input"
                value={parentUnlinkConfirmation}
                disabled={parentUnlinkBusy}
                placeholder={PARENT_UNLINK_CONFIRMATION}
                onChange={(event) => setParentUnlinkConfirmation(event.target.value)}
              />
            </label>
            <ErrorNotice error={parentUnlinkError} onRetry={() => void confirmParentUnlink()} />
            <ButtonBar className="grid grid-cols-2 gap-2">
              <button type="button" className="secondary-button justify-center" disabled={parentUnlinkBusy} onClick={closeParentUnlink}>Annuler</button>
              <button
                type="button"
                className="rounded bg-red-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                disabled={parentUnlinkBusy || !isExactParentUnlinkConfirmation(parentUnlinkConfirmation)}
                onClick={() => void confirmParentUnlink()}
              >
                {parentUnlinkBusy ? "Déliaison…" : "Confirmer la déliaison"}
              </button>
            </ButtonBar>
          </div>
        </AdminDrawer>
      )}
    </section>
  );
}
