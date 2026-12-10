import { plural } from "../../utils/plural";
import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppVersion } from "../../components/ui/AppVersion";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import type { FormEvent, ReactNode } from "react";
import { BookOpen, CalendarRange, Clock3, Download, GraduationCap, HeartPulse, LogOut, MessageSquare, UserRound, Library, X } from "lucide-react";
import { closeButtonClass } from "../../components/ui/closeButton";
import { AdminDrawer, FormPanel, Metric } from "../../components/ui";
import { ValvesDrawerContent } from "../../components/valves/ValvesDrawerContent";
import { db } from "../../firebase";
import { markConversationUnreadCountRead } from "../../services/conversations";
import { canUseFirestoreData } from "../../services/firestoreData";
import { useAdSuppression } from "../../services/adSuppression";
import { useChildArrears } from "./useChildArrears";
import { markNotificationsReadTargeted } from "../../services/notificationsPagination";
import { fetchParentMessageQuota, sendParentMessageWithQuota } from "../../services/parentMessaging";
import type { ParentMessageQuota } from "../../services/parentMessaging";
import { loadSchoolMessageRecipients, type SchoolMessageRecipient } from "../../services/schoolMessaging";
import { fetchSchoolMessageRecipients, peekSchoolMessageRecipients, recipientsAreFresh, recipientsMemoryKey } from "../../hooks/useSchoolMessageRecipients";
import { readStaffChildrenRefresh as readHeaderRefresh, subscribeStaffChildrenRefresh as subscribeHeaderRefresh } from "../../services/staffChildren";
import { medicalRecordReadErrorMessage, subscribeToParentMedicalRecords } from "../../services/studentMedicalRecords";
import { buildSchoolYearDataIndexes } from "../../utils/dataIndexes";
import { resolvePaymentCashierName } from "../../utils/finance";
import { sumMoney } from "../../utils/money";
import { nextMessageThreadId } from "../../utils/messageThreads";
import { generateReceiptPdf } from "../../utils/pdf";
import { useAsyncAction } from "../../hooks/useAsyncAction";
import { formatCurrencyMoney, formatSchoolMoney, resolveSchoolYearCurrency } from "../../utils/currency";
import { mergeMessagesById, mergeNotificationsById } from "../../utils/realtimeMerges";
import { formatFrenchDay } from "../../utils/frenchDay";
import { getStudentFeeSummaries } from "../../utils/studentFeeSummary";
import { formatStudentClassName } from "../../utils/studentClasses";
import type { AppData, AppNotification, AppUser, AuditLog, FeeType, Message, ParentProfile, Payment, School, SchoolYear, Student, ValvePublication } from "../../types";
import { formatMedicalRecordValue, medicalRecordSections } from "../secretary/medicalRecordFields";
import type { StudentMedicalRecord } from "../secretary/secretaryTypes";
import { AdministrativeRecipientSelector } from "../messages/AdministrativeRecipientSelector";
import { filterRecipientsByDirectoryKind, recipientDirectoryQuestion, resolveAdministrativeRecipientIds, SEND_TO_LABEL, type AdministrativeRecipientMode, type RecipientDirectoryKind } from "../messages/administrativeRecipientSelection";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { ParentPublishedGradesDrawer, prefetchParentPublishedGrades } from "./ParentPublishedGradesDrawer";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import { StudentPhoto } from "../../components/students/StudentPhoto";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { ArrearsSkeleton, PaymentListSkeleton } from "../../components/ui/Skeleton";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { formatPercentFr } from "../../utils/percentFr";
import { parentEmptyChildrenMessage } from "../../utils/parentWithoutChildren";
import { childProgressBarTone, childProgressLabelTone } from "../../utils/childProgressTone";
import { usePhoneBack } from "../../components/ui/phoneBack";

type ParentTab = "children" | "messages" | "menu";

type ParentYearData = {
  students: Student[];
  parents: ParentProfile[];
  feeTypes: FeeType[];
  payments: Payment[];
  notifications: AppNotification[];
  messages: Message[];
  auditLogs: AuditLog[];
  valves: ValvePublication[];
};

type ParentHeaderRenderProps = {
  unreadNotifications: number;
  notificationsOpen: boolean;
  onToggleNotifications: () => void;
  onCloseNotifications: () => void;
  onRealtimeNotifications: (notifications: AppNotification[]) => void;
  onRealtimeMessages: (messages: Message[]) => void;
  onOpenPublishedGrades: (studentId: string, slot: NonNullable<AppNotification["slot"]>) => void;
};

type ParentPortalProps = {
  user: AppUser;
  data: AppData;
  yearData: ParentYearData;
  school: School;
  year: SchoolYear;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  onLogout: () => void;
  renderEnvironmentBanner: () => ReactNode;
  renderHeader: (props: ParentHeaderRenderProps) => ReactNode;
  renderBottomNavigation: (activeTab: ParentTab, onTab: (tab: ParentTab) => void) => ReactNode;
  renderActivityHistory: () => ReactNode;
  createId: (prefix: string) => string;
  maxValveDocumentBytes: number;
  /** Actualisation en cours ou en erreur : la liste des enfants n'est pas confirmée. */
  childrenUnconfirmed?: boolean;
  /** Lecture en cours : une liste de paiements vide n'est pas encore confirmée. */
  paymentsLoading?: boolean;
};

export function ParentPortal({
  user,
  data,
  yearData,
  school,
  year,
  updateData,
  onLogout,
  renderEnvironmentBanner,
  renderHeader,
  renderBottomNavigation,
  renderActivityHistory,
  createId,
  maxValveDocumentBytes,
  childrenUnconfirmed = false,
  paymentsLoading = false,
}: ParentPortalProps) {
  const [activeParentTab, setActiveParentTab] = useState<ParentTab>("children");
  const [parentAccountOpen, setParentAccountOpen] = useState(false);
  const [parentHistoryOpen, setParentHistoryOpen] = useState(false);
  const [parentValvesOpen, setParentValvesOpen] = useState(false);
  const [parentLibraryOpen, setParentLibraryOpen] = useState(false);
  const [parentGradesOpen, setParentGradesOpen] = useState(false);
  const [parentArchiveOpen, setParentArchiveOpen] = useState(false);
  const [gradeNotificationTarget, setGradeNotificationTarget] = useState<{ studentId: string; slot: NonNullable<AppNotification["slot"]> }>();
  const [parentMessageDrawerOpen, setParentMessageDrawerOpen] = useState(false);
  const [messageRecipientIds, setMessageRecipientIds] = useState<string[]>([]);
  const [messageRecipientMode, setMessageRecipientMode] = useState<AdministrativeRecipientMode>("all");
  const [messageRecipientKind, setMessageRecipientKind] = useState<RecipientDirectoryKind>("administrative");
  const [messageRecipientSearch, setMessageRecipientSearch] = useState("");
  // Petit lot « Message » : destinataires gardés en mémoire pendant la session (comme les arriérés) ; relus seulement par ↻.
  const parentRecipientsKey = recipientsMemoryKey(user.id, school.id);
  const headerRefresh = useSyncExternalStore(subscribeHeaderRefresh, readHeaderRefresh, readHeaderRefresh);
  const [messageRecipients, setMessageRecipients] = useState<SchoolMessageRecipient[]>(() => peekSchoolMessageRecipients(parentRecipientsKey) ?? []);
  const [messageRecipientsLoading, setMessageRecipientsLoading] = useState(false);
  const receiptAction = useAsyncAction();
  const [messageRecipientsError, setMessageRecipientsError] = useState("");
  const [messageSubject, setMessageSubject] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [messageFeedback, setMessageFeedback] = useState("");
  const [selectedParentChildId, setSelectedParentChildId] = useState<string | null>(null);
  // Historique des paiements d'un enfant : jamais de publicité.
  useAdSuppression(Boolean(selectedParentChildId));
  const [parentMessageQuota, setParentMessageQuota] = useState<ParentMessageQuota | null>(null);
  const [isParentMessageQuotaLoading, setIsParentMessageQuotaLoading] = useState(false);
  const [isSendingParentMessage, setIsSendingParentMessage] = useState(false);
  const [parentMedicalOpen, setParentMedicalOpen] = useState(false);
  const [parentMedicalRecords, setParentMedicalRecords] = useState<StudentMedicalRecord[]>([]);
  const [parentMedicalError, setParentMedicalError] = useState("");
  const parentMedicalErrorRetry = useLoadRetry(Boolean(parentMedicalError), () => setParentMedicalError(""));
  const parent = yearData.parents.find((item) => item.id === user.parentId);
  const unread = yearData.notifications.filter((notification) => !notification.read).length;
  const scopedMessageRecipients = filterRecipientsByDirectoryKind(messageRecipients, messageRecipientKind);
  const resolvedMessageRecipientIds = resolveAdministrativeRecipientIds(messageRecipientMode, scopedMessageRecipients, messageRecipientIds);
  const isParentMessageFormComplete = resolvedMessageRecipientIds.length > 0 && messageSubject.trim().length > 0 && messageBody.trim().length > 0;
  const parentMessageQuotaReached = parentMessageQuota ? parentMessageQuota.messageCount >= parentMessageQuota.limit : false;
  const parentIndexes = useMemo(() => buildSchoolYearDataIndexes(yearData.students, yearData.feeTypes, yearData.payments), [yearData.students, yearData.feeTypes, yearData.payments]);
  const selectedParentChild = yearData.students.find((student) => student.id === selectedParentChildId);
  usePhoneBack(activeParentTab === "children" && Boolean(selectedParentChild), () => setSelectedParentChildId(null), "fiche");
  const childArrears = useChildArrears({ userId: user.id, schoolYearId: year.id, studentId: year.status === "active" ? selectedParentChild?.id : undefined, notifications: data.notifications });
  const selectedMessageRecipients = scopedMessageRecipients.filter((recipient) => resolvedMessageRecipientIds.includes(recipient.uid));

  useEffect(() => {
    if (!canUseFirestoreData() || !user.parentId || !year.id) {
      setParentMessageQuota(null);
      return undefined;
    }
    let cancelled = false;
    setIsParentMessageQuotaLoading(true);
    fetchParentMessageQuota(year.id)
      .then((quota) => {
        if (!cancelled) setParentMessageQuota(quota);
      })
      .catch((error) => {
        console.warn("Chargement du quota messages parent impossible.", error);
      })
      .finally(() => {
        if (!cancelled) setIsParentMessageQuotaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.parentId, year.id]);

  useEffect(() => {
    if (activeParentTab !== "children") {
      setSelectedParentChildId(null);
    }
  }, [activeParentTab]);

  useEffect(() => {
    if (selectedParentChildId && !yearData.students.some((student) => student.id === selectedParentChildId)) {
      setSelectedParentChildId(null);
    }
  }, [selectedParentChildId, yearData.students]);

  useEffect(() => {
    if (messageFeedback !== "Message envoyé avec succès.") return undefined;
    const timer = window.setTimeout(() => setMessageFeedback(""), 4000);
    return () => window.clearTimeout(timer);
  }, [messageFeedback]);

  useEffect(() => {
    if (activeParentTab !== "messages" || !canUseFirestoreData()) return undefined;
    let cancelled = false;
    const kept = peekSchoolMessageRecipients(parentRecipientsKey);
    // Blocs flous seulement au tout premier chargement ; une liste gardée s'affiche tout de suite, sans lecture.
    if (kept) { setMessageRecipients(kept); setMessageRecipientsLoading(false); if (recipientsAreFresh(parentRecipientsKey, headerRefresh)) return undefined; }
    else setMessageRecipientsLoading(true);
    setMessageRecipientsError("");
    fetchSchoolMessageRecipients(parentRecipientsKey, undefined, () => loadSchoolMessageRecipients())
      .then((recipients) => {
        if (cancelled) return;
        setMessageRecipients(recipients);
        setMessageRecipientIds((current) => current.filter((id) => recipients.some((recipient) => recipient.uid === id)));
      })
      .catch((error) => { if (!cancelled) setMessageRecipientsError(userFacingError(error, "Destinataires indisponibles.")); })
      .finally(() => { if (!cancelled) setMessageRecipientsLoading(false); });
    return () => { cancelled = true; };
  }, [activeParentTab, parentRecipientsKey, headerRefresh]);

  // Lot 26b : « Cotes de mes enfants » préparé dès l'affichage du Menu.
  useEffect(() => { if (activeParentTab === "menu") prefetchParentPublishedGrades(school.id, year.id); }, [activeParentTab, school.id, year.id]);

  useEffect(() => {
    if (!parentMedicalOpen) return undefined;
    setParentMedicalError("");
    return subscribeToParentMedicalRecords({
      user, schoolId: school.id, schoolYearId: year.id, students: yearData.students,
      onData: setParentMedicalRecords,
      onError: (error) => setParentMedicalError(medicalRecordReadErrorMessage(error)),
    });
  }, [parentMedicalOpen, school.id, user, year.id, yearData.students, parentMedicalErrorRetry.token]);

  useEffect(() => {
    if (!parentMessageQuota?.windowExpiresAt || !user.parentId || !year.id) return undefined;
    const expiresAt = new Date(parentMessageQuota.windowExpiresAt).getTime();
    const delay = expiresAt - Date.now();
    if (!Number.isFinite(delay) || delay <= 0) {
      void fetchParentMessageQuota(year.id).then(setParentMessageQuota).catch(() => undefined);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      void fetchParentMessageQuota(year.id).then(setParentMessageQuota).catch(() => undefined);
    }, delay + 1000);
    return () => window.clearTimeout(timer);
  }, [parentMessageQuota?.windowExpiresAt, user.parentId, year.id]);

  function markNotificationsRead() {
    updateData(
      {
        notifications: data.notifications.map((notification) =>
          notification.parentId === user.parentId && notification.schoolYearId === year.id ? { ...notification, read: true } : notification,
        ),
      },
      { persist: false },
    );
    void markNotificationsReadTargeted(user, school.id, year.id).catch((error) => {
      console.warn("Marquage ciblé des notifications parent impossible.", error);
    });
    void markConversationUnreadCountRead(user, school.id, year.id).catch((error) => {
      console.warn("Remise à zéro des compteurs de conversation impossible.", error);
    });
  }

  function openParentMessagesDrawer() {
    setParentMessageDrawerOpen(true);
  }

  function closeParentMessagesDrawer() {
    setParentMessageDrawerOpen(false);
    markNotificationsRead();
  }

  function toggleParentMessagesDrawer() {
    if (parentMessageDrawerOpen) {
      closeParentMessagesDrawer();
      return;
    }
    openParentMessagesDrawer();
  }

  async function sendParentMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSendingParentMessage) return;
    setMessageFeedback("");
    const subject = messageSubject.trim();
    const body = messageBody.trim();

    if (!user.parentId || !resolvedMessageRecipientIds.length) {
      setMessageFeedback("Veuillez renseigner le destinataire, l'objet et le message.");
      return;
    }
    if (!subject) {
      setMessageFeedback("L'objet du message est obligatoire. Veuillez le renseigner avant l'envoi.");
      return;
    }
    if (!body) {
      setMessageFeedback("Veuillez renseigner le contenu du message.");
      return;
    }
    if (parentMessageQuotaReached) {
      setMessageFeedback("Vous avez atteint la limite de 3 messages pour 12 heures.");
      return;
    }

    const recipientLabel = selectedMessageRecipients.map((recipient) => recipient.name).join(", ");
    const recipientRoles = [...new Set(selectedMessageRecipients.map((recipient) => recipient.role))];
    const schoolRecipient = recipientRoles.includes("school_admin") && recipientRoles.includes("cashier")
      ? "both"
      : recipientRoles.includes("cashier") ? "cashier" : recipientRoles.includes("discipline_director") ? "discipline" : "admin";
    const createdAt = new Date().toISOString();
    const threadId = nextMessageThreadId(yearData.messages, user.id, "school", user.parentId, undefined, createId) ?? createId("thread");
    const message: Message = {
      id: createId("msg"),
      schoolId: school.id,
      schoolYearId: year.id,
      senderId: user.id,
      recipientParentId: "school",
      schoolRecipient,
      recipientIds: resolvedMessageRecipientIds,
      participantIds: [user.id, ...resolvedMessageRecipientIds],
      threadParentId: user.parentId,
      threadId,
      subject,
      body,
      createdAt,
    };
    const notification: AppNotification = {
      id: createId("notif"),
      schoolId: school.id,
      schoolYearId: year.id,
      recipientRole: "school",
      schoolRecipient,
      messageId: message.id,
      type: "message",
      title: `Nouveau message parent - ${recipientLabel}`,
      body: `${parent?.fullName ?? user.name} : ${subject}`,
      createdAt,
      read: false,
    };

    if (canUseFirestoreData()) {
      if (!db) {
        setMessageFeedback("Message non envoyé. Veuillez réessayer.");
        return;
      }
      setIsSendingParentMessage(true);
      try {
        const result = await sendParentMessageWithQuota({
          schoolYearId: year.id,
          recipientIds: resolvedMessageRecipientIds,
          subject,
          body,
        });

        updateData(
          { messages: [result.message, ...data.messages], notifications: [result.notification, ...data.notifications] },
          { persist: false },
        );
        setParentMessageQuota(result.quota);
      } catch (error) {
        console.warn("Envoi du message parent impossible.", error);
        const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code) : "";
        if (code === "quota-exceeded") {
          setMessageFeedback("Vous avez atteint la limite de 3 messages pour 12 heures.");
          void fetchParentMessageQuota(year.id).then(setParentMessageQuota).catch(() => undefined);
        } else if (code === "api-unavailable") {
          setMessageFeedback("Service d'envoi indisponible dans cet environnement. Lancez Acadéa avec npx vercel dev.");
        } else if (code === "not-authorized") {
          setMessageFeedback("Votre session ou vos permissions ne permettent pas cet envoi. Reconnectez-vous.");
        } else if (code === "server-error") {
          setMessageFeedback("Une erreur serveur empêche l'envoi. Veuillez réessayer.");
        } else if (code === "network-error") {
          setMessageFeedback("Connexion indisponible. Veuillez réessayer.");
        } else {
          setMessageFeedback("Message non envoyé. Veuillez réessayer.");
        }
        return;
      } finally {
        setIsSendingParentMessage(false);
      }
    } else {
      updateData({ messages: [message, ...data.messages], notifications: [notification, ...data.notifications] });
    }
    setMessageSubject("");
    setMessageBody("");
    setMessageRecipientIds([]);
    setMessageFeedback("Message envoyé avec succès.");
  }

  const emptyChildrenMessage = parentEmptyChildrenMessage(data, yearData.students.length, user.parentId, childrenUnconfirmed);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">
      {renderEnvironmentBanner()}
      <ErrorNotice error={receiptAction.error} />
      {receiptAction.pending.length > 0 && <p role="status">Préparation du reçu PDF…</p>}
      {renderHeader({
        unreadNotifications: unread,
        notificationsOpen: parentMessageDrawerOpen,
        onToggleNotifications: toggleParentMessagesDrawer,
        onCloseNotifications: closeParentMessagesDrawer,
        onRealtimeNotifications: (notifications: AppNotification[]) => {
          if (notifications.length === 0) return;
          updateData({ notifications: mergeNotificationsById(data.notifications, notifications) }, { persist: false });
        },
        onRealtimeMessages: (messages: Message[]) => {
          if (messages.length === 0) return;
          updateData({ messages: mergeMessagesById(data.messages, messages) }, { persist: false });
        },
        onOpenPublishedGrades: (studentId, slot) => {
          closeParentMessagesDrawer();
          setGradeNotificationTarget({ studentId, slot });
          setActiveParentTab("menu");
          setParentGradesOpen(true);
        },
      })}
      <main className="grid w-full min-w-0 flex-1 gap-4 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
        {activeParentTab === "children" && !selectedParentChild && (
          // Titre gardé seulement pour les lecteurs d'écran : la liste commence sous l'en-tête.
          <h1 className="sr-only">Mes enfants</h1>
        )}

        <section className="grid min-w-0 gap-4">
          {activeParentTab === "children" && (
          <div className="grid min-w-0 gap-4">
            {emptyChildrenMessage && <p role="status" className="self-start rounded border border-slate-200 bg-white p-6 text-center text-sm font-semibold text-slate-700">{emptyChildrenMessage}</p>}
            {(selectedParentChild ? [selectedParentChild] : yearData.students).map((student) => {
              const feeSummaries = getStudentFeeSummaries(student, yearData.feeTypes, yearData.payments, parentIndexes);
              const feeTotals = feeSummaries.reduce(
                (totals, summary) => ({
                  expected: sumMoney([totals.expected, summary.expected]),
                  paid: sumMoney([totals.paid, summary.paid]),
                  remaining: sumMoney([totals.remaining, summary.remaining]),
                }),
                { expected: 0, paid: 0, remaining: 0 },
              );
              const progress = feeTotals.expected > 0 ? Math.min(100, Math.round((feeTotals.paid / feeTotals.expected) * 100)) : 0;
              const progressTone = childProgressBarTone(progress);
              const payments = [...(parentIndexes.paymentsByStudentId.get(student.id) ?? [])].sort((first, second) => {
                const firstTime = new Date(first.createdAt ?? first.paidAt).getTime();
                const secondTime = new Date(second.createdAt ?? second.paidAt).getTime();
                return (Number.isNaN(secondTime) ? 0 : secondTime) - (Number.isNaN(firstTime) ? 0 : firstTime);
              });
              if (selectedParentChild) {
                return (
                  <article key={student.id} className="min-w-0 rounded border border-slate-200 bg-white p-4">
                    <div className="mb-4 flex min-w-0 items-center gap-3">
                      <button onClick={() => setSelectedParentChildId(null)} className={`order-last shrink-0 self-start ${closeButtonClass}`} type="button" aria-label="Retour aux enfants" title="Retour aux enfants"><X className="h-4 w-4" /></button>
                      <div className="min-w-0 flex-1"><h2 className="text-lg font-bold text-ink">Historique des paiements</h2><p className="break-words text-sm text-slate-500">{student.nom} {student.postnom} {student.prenom}</p></div>
                    </div>
                    {childArrears.loading && <ArrearsSkeleton />}
                    {/* Aucun arriéré : pas de cadre du tout. */}
                    {(childArrears.debts.length > 0 || childArrears.error || year.status !== "active") && <div className="mb-4 min-w-0 rounded border border-amber-200 bg-amber-50 p-3">
                      <h3 className="font-semibold text-ink">Arriérés des années antérieures</h3>
                      <ErrorNotice error={childArrears.error} onRetry={childArrears.retry} />
                      {year.status !== "active" && <p className="mt-2 text-sm">Consultation disponible depuis l'année scolaire active.</p>}
                      {childArrears.debts.length > 0 && <div className="mt-2 grid gap-2">
                        {childArrears.debts.map((debt) => <div key={`${debt.schoolYearId}:${debt.feeTypeId}`} className="min-w-0 rounded bg-white p-3 text-sm">
                          <p className="break-words font-semibold">{debt.yearName} · {debt.feeName}</p>
                          <p className="break-words">Attendu : {formatCurrencyMoney(debt.expected, debt.currency)} · Payé : {formatCurrencyMoney(debt.paid, debt.currency)} · Restant : {formatCurrencyMoney(debt.remaining, debt.currency)}</p>
                        </div>)}
                      </div>}
                    </div>}
                    <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                      {payments.length === 0 && (paymentsLoading ? <PaymentListSkeleton /> : <p className="text-sm text-slate-500">Aucun paiement enregistré.</p>)}
                      {payments.map((payment) => {
                        const fee = parentIndexes.feeTypesById.get(payment.feeTypeId);
                        return (
                          <div key={payment.id} className="min-w-0 rounded bg-slate-50 p-3 text-sm">
                            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0">
                                <span className="font-semibold text-ink">{formatCurrencyMoney(payment.amount, payment.currency ?? resolveSchoolYearCurrency(year, school))}</span>
                                <span className="break-words text-slate-500"> | {fee?.name ?? "Frais"} | {formatFrenchDay(payment.paidAt)}</span>
                              </div>
                              <button
                                aria-busy={receiptAction.isPending(payment.id)}
                                onClick={() => fee && void receiptAction.run(payment.id, () => generateReceiptPdf(payment, student, fee, school, resolvePaymentCashierName(payment, yearData.auditLogs)))}
                                disabled={!fee || receiptAction.isPending(payment.id)}
                                className="inline-flex w-full items-center justify-center gap-2 rounded bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                                title="Télécharger le reçu PDF"
                                type="button"
                              >
                                <Download className="h-4 w-4" /> PDF
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </article>
                );
              }
              return (
                <article key={student.id} className="min-w-0 rounded border border-slate-200 bg-white p-4">
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 text-xl font-bold text-ink sm:h-20 sm:w-20">
                        <StudentPhoto student={student} className="h-full w-full object-cover" fallback={student.prenom?.slice(0, 1) || student.nom?.slice(0, 1) || "?"} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <button
                          onClick={() => setSelectedParentChildId(student.id)}
                          className="max-w-full break-words text-left text-sm font-bold leading-tight text-ink transition hover:text-mint min-[360px]:text-base sm:text-xl"
                          type="button"
                        >
                          {student.nom} {student.postnom} {student.prenom}
                        </button>
                        <p className="break-words text-sm text-slate-500">{formatStudentClassName(student)} | {year.name}</p>
                      </div>
                    </div>
                    {feeSummaries.length === 0 && <p className="mt-4 text-sm text-slate-500">Aucun frais défini pour cette classe.</p>}
                    {feeSummaries.length > 0 && <div className="min-w-0">
                      {/* La bande est la barre : fond pâle entier, partie foncée découpée au pourcentage.
                          Le texte y est répété en presque noir : il reste lisible sur les deux parties, en clair et en sombre. */}
                      <div className={`relative mt-4 overflow-hidden rounded px-2 py-1 text-xs font-semibold ${childProgressLabelTone(progress)}`} data-child-progress={progress}>
                        {formatPercentFr(progress)} payé
                        <div aria-hidden="true" className={`absolute inset-0 px-2 py-1 text-[#020617] ${progressTone}`} style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }}>{formatPercentFr(progress)} payé</div>
                      </div>
                      <div className="mt-4 grid gap-2 sm:grid-cols-3">
                        <Metric label="Total frais" value={formatSchoolMoney(feeTotals.expected, school)} />
                        <Metric label="Total payé" value={formatSchoolMoney(feeTotals.paid, school)} />
                        <Metric label="Solde" value={formatSchoolMoney(feeTotals.remaining, school)} />
                      </div>
                      {/* Un seul type de frais : ce détail répéterait les trois cartes. */}
                      {feeSummaries.length > 1 && <div className="mt-4 rounded border border-slate-100 bg-slate-50 p-3">
                        <p className="mb-3 text-sm font-semibold text-ink">Progression par type de frais</p>
                        <div className="grid gap-3">
                          {feeSummaries.map((summary) => {
                            const summaryProgress = summary.expected > 0 ? Math.min(100, Math.round((summary.paid / summary.expected) * 100)) : 0;
                            const summaryProgressTone = childProgressBarTone(summaryProgress);
                            return (
                              <div key={summary.feeTypeId} className="min-w-0 rounded bg-white p-3 shadow-sm">
                                <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                                  <p className="break-words text-sm font-bold text-ink">{summary.feeName}</p>
                                  <p className="break-words text-xs font-semibold text-slate-500">
                                    {formatSchoolMoney(summary.paid, school)} / {formatSchoolMoney(summary.expected, school)}
                                  </p>
                                </div>
                                <div className="mt-2 h-2 overflow-hidden rounded bg-slate-100">
                                  <div className={`h-full rounded transition-colors ${summaryProgressTone}`} style={{ width: `${summaryProgress}%` }} />
                                </div>
                                <div className="mt-2 grid gap-2 text-xs text-slate-600 sm:grid-cols-3">
                                  <span>Attendu : <strong>{formatSchoolMoney(summary.expected, school)}</strong></span>
                                  <span>Payé : <strong>{formatSchoolMoney(summary.paid, school)}</strong></span>
                                  <span>Solde : <strong>{formatSchoolMoney(summary.remaining, school)}</strong></span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>}
                    </div>}
                  </div>
                </article>
              );
            })}
          </div>
          )}

          {activeParentTab === "messages" && (
            <FormPanel title="Message">
              <form onSubmit={sendParentMessage} className="grid min-w-0 gap-4">
                <div className="grid min-w-0 gap-2"><label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">{SEND_TO_LABEL}
                  <select aria-label={SEND_TO_LABEL} value={messageRecipientKind} onChange={(event) => { setMessageRecipientKind(event.target.value as RecipientDirectoryKind); setMessageRecipientIds([]); setMessageRecipientSearch(""); setMessageRecipientMode("all"); }} className="input">
                    <option value="administrative">Administratifs</option>
                    <option value="teacher">Enseignants</option>
                  </select></label>
                  <p className="text-sm font-semibold text-slate-700">{recipientDirectoryQuestion(messageRecipientKind)}</p>
                  <AdministrativeRecipientSelector kind={messageRecipientKind} showLabel={false} mode={messageRecipientMode} onModeChange={setMessageRecipientMode} search={messageRecipientSearch} onSearchChange={setMessageRecipientSearch} recipients={messageRecipients} selectedIds={messageRecipientIds} onSelectedIdsChange={setMessageRecipientIds} isLoading={messageRecipientsLoading} error={messageRecipientsError} />
                </div>
                <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
                  Objet
                  <input
                    value={messageSubject}
                    onChange={(event) => setMessageSubject(event.target.value)}
                    className="min-w-0 rounded border border-slate-200 px-3 py-2 text-sm"
                    placeholder="Objet du message"
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
                  Message
                  <textarea
                    value={messageBody}
                    onChange={(event) => setMessageBody(event.target.value)}
                    className="min-h-36 min-w-0 rounded border border-slate-200 px-3 py-2 text-sm"
                    placeholder="Rédigez votre message"
                  />
                </label>
                {messageFeedback && (
                  <p
                    className={`rounded px-3 py-2 text-sm font-semibold ${
                      messageFeedback === "Message envoyé avec succès." ? "bg-mint/10 text-mint" : "border border-red-200 bg-red-50 text-red-700"
                    }`}
                  >
                    {messageFeedback}
                  </p>
                )}
                <div className="grid gap-1 rounded bg-slate-50 p-3 text-sm text-slate-600">
                  <p className="font-semibold">
                    Messages envoyés sur 12 heures : {parentMessageQuota ? parentMessageQuota.messageCount : 0}/3
                    {isParentMessageQuotaLoading ? " · Chargement..." : ""}
                  </p>
                  {parentMessageQuotaReached && (
                    <p className="text-red-600">Vous avez atteint la limite de 3 messages pour 12 heures. L'envoi sera de nouveau possible à la fin de cette période.</p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={!isParentMessageFormComplete || parentMessageQuotaReached || isSendingParentMessage}
                  className="primary-button transition disabled:cursor-not-allowed disabled:opacity-50 disabled:blur-[0.2px]"
                >
                  <MessageSquare className="h-4 w-4" /> {isSendingParentMessage ? "Envoi..." : "Envoyer"}
                </button>
              </form>
            </FormPanel>
          )}
        </section>

        {activeParentTab === "menu" && (
          <section className="grid min-w-0 gap-4">
            <div className="mt-2 grid gap-3">
              <button
                onClick={() => setParentValvesOpen(true)}
                className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint"
                type="button"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="break-words font-bold text-ink">Valves</h2>
                    <p className="mt-1 break-words text-sm text-slate-500">Consulter les communiqués et documents publiés par l'école.</p>
                  </div>
                </div>
              </button>
              <button
                onClick={() => setParentLibraryOpen(true)}
                className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint"
                type="button"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><Library className="h-5 w-5" /></div>
                  <div className="min-w-0"><h2 className="break-words font-bold text-ink">Bibliothèque</h2><p className="mt-1 break-words text-sm text-slate-500">Ressources pour aider votre enfant à apprendre et à réviser.</p></div>
                </div>
              </button>
              <button type="button" onClick={() => setParentGradesOpen(true)} className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint">
                <div className="flex min-w-0 items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><GraduationCap className="h-5 w-5" /></div><div className="min-w-0"><h2 className="break-words font-bold text-ink">Côtes de mes enfants</h2><p className="mt-1 break-words text-sm text-slate-500">Consulter uniquement les résultats publiés par la Direction des études.</p></div></div>
              </button>
              <button
                onClick={() => setParentAccountOpen(true)}
                className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint"
                type="button"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink">
                    <UserRound className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="break-words font-bold text-ink">Compte parent</h2>
                    <p className="mt-1 break-words text-sm text-slate-500">Consulter les informations du compte parent.</p>
                  </div>
                </div>
              </button>
              <button onClick={() => setParentMedicalOpen(true)} className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint" type="button">
                <div className="flex min-w-0 items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><HeartPulse className="h-5 w-5" /></div><div className="min-w-0"><h2 className="break-words font-bold text-ink">Fiche médicale</h2><p className="mt-1 break-words text-sm text-slate-500">Consulter les informations médicales disponibles pour vos enfants.</p></div></div>
              </button>
              <button
                onClick={() => setParentHistoryOpen(true)}
                className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint"
                type="button"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink">
                    <Clock3 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="break-words font-bold text-ink">Historique</h2>
                    <p className="mt-1 break-words text-sm text-slate-500">Activités et messages liés à ce compte parent.</p>
                  </div>
                </div>
              </button>
              <button type="button" onClick={() => setParentArchiveOpen(true)} className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint">
                <div className="flex min-w-0 items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><CalendarRange className="h-5 w-5" /></div><div className="min-w-0"><h2 className="break-words font-bold text-ink">Année scolaire</h2><p className="mt-1 break-words text-sm text-slate-500">Archives de mes enfants en lecture seule.</p></div></div>
              </button>
              <PushNotificationSettings user={user} />
              <OwnPasswordEntry email={user.email} /><AppearanceSettings />
              <button onClick={onLogout} className="inline-flex w-full items-center justify-center gap-2 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100" type="button">
                <LogOut className="h-4 w-4" /> Déconnexion
              </button>
              <AppVersion />
            </div>
          </section>
        )}
      </main>

      {parentAccountOpen && (
        <AdminDrawer title="Compte parent" onClose={() => setParentAccountOpen(false)} closeLabel="Fermer le compte parent">
          <div className="rounded border border-slate-200 bg-white p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Metric label="Parent" value={parent?.fullName ?? user.name} />
              <Metric label="E-mail" value={user.email} />
              <Metric label="École" value={school.name} />
              <Metric label="Année scolaire" value={year.name} />
              <Metric label={plural(yearData.students.length, "Enfant")} value={String(yearData.students.length)} />
              <Metric label={plural(unread, "Notification")} value={String(unread)} />
            </div>
          </div>
        </AdminDrawer>
      )}
      {parentMedicalOpen && (
        <AdminDrawer title="Fiche médicale" onClose={() => setParentMedicalOpen(false)} closeLabel="Fermer les fiches médicales">
          <div className="grid min-w-0 gap-4">
            <ErrorNotice error={parentMedicalError} onRetry={parentMedicalErrorRetry.retry} />
            {yearData.students.map((student) => {
              const record = parentMedicalRecords.find((item) => item.studentId === student.id && item.schoolId === school.id && item.schoolYearId === year.id);
              return <section key={student.id} className="grid min-w-0 gap-3 rounded border border-slate-200 bg-slate-50 p-4"><div><h3 className="break-words text-lg font-bold text-ink">{student.nom} {student.postnom} {student.prenom}</h3><p className="text-sm text-slate-500">{formatStudentClassName(student)}</p></div>{record ? medicalRecordSections.map((section) => <section className="rounded border bg-white p-4" key={section.title}><h4 className="font-bold">{section.title}</h4><dl className="mt-3 grid gap-3 sm:grid-cols-2">{section.fields.map((field) => <div className="min-w-0" key={field.key}><dt className="text-xs font-semibold uppercase text-slate-500">{field.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-slate-700">{formatMedicalRecordValue(record[field.key])}</dd></div>)}</dl></section>) : <p className="rounded border border-dashed bg-white p-4 text-sm text-slate-500">Aucune fiche médicale disponible pour cet enfant.</p>}</section>;
            })}
          </div>
        </AdminDrawer>
      )}
      {parentHistoryOpen && (
        <AdminDrawer title="Historique" onClose={() => setParentHistoryOpen(false)} closeLabel="Fermer l'historique">
          {renderActivityHistory()}
        </AdminDrawer>
      )}
      {parentValvesOpen && (
        <AdminDrawer title="Valves" onClose={() => setParentValvesOpen(false)} closeLabel="Fermer les valves">
          <ValvesDrawerContent
            user={user}
            data={data}
            yearData={yearData}
            school={school}
            year={year}
            updateData={updateData}
            canManage={false}
            createId={createId}
            maxValveDocumentBytes={maxValveDocumentBytes}
          />
        </AdminDrawer>
      )}
      {parentLibraryOpen && <LibraryDrawer audience="parent" onClose={() => setParentLibraryOpen(false)} />}
      {parentGradesOpen && <ParentPublishedGradesDrawer school={school} year={year} initialStudentId={gradeNotificationTarget?.studentId} initialSlot={gradeNotificationTarget?.slot} onClose={() => { setParentGradesOpen(false); setGradeNotificationTarget(undefined); }} />}
      {parentArchiveOpen && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} onClose={() => setParentArchiveOpen(false)} />}

      {renderBottomNavigation(activeParentTab, (tab: ParentTab) => {
          closeParentMessagesDrawer();
          setActiveParentTab(tab);
        })}
    </div>
  );
}
