import { useEffect, useMemo, useRef, useState } from "react";
import { syncAppBadge } from "../../utils/appBadge";
import { PushNotificationPrompt } from "../notifications/PushNotificationPrompt";
import { Bell, Mail, MapPin, Phone, X } from "lucide-react";
import { MessageDrawerContent } from "../messages/MessageDrawerContent";
import { MessagingDrawerShell } from "../messages/MessagingDrawerShell";
import { usePaginatedNotifications } from "../../hooks/usePaginatedNotifications";
import { useRealtimeMessageFeed } from "../../hooks/useRealtimeMessageFeed";
import type { AppData, AppNotification, AppUser, Message, School, SchoolYear } from "../../types";
import { OfflineQueuePanel } from "../offline/OfflineQueuePanel";
import { offlineAccessEligible } from "../../services/offlineAccess";
import { useSchoolLogo } from "../../hooks/useSchoolLogo";
import { HeaderAdBanner } from "../ads/HeaderAd";
import { useHeaderAd } from "../../hooks/useHeaderAd";
import { isReloadable, userFacingError } from "../../utils/userFacingError";
import { Notice } from "../ui/Notice";
import { useNoticeShown } from "../ui/noticeRegistry";
import { ErrorNotice } from "../ui/ErrorNotice";
import { useLoadFailure } from "../ui/loadFailures";
import { studyFunctionLabel } from "../../utils/studyFunction";
import { requestStaffChildrenRefresh } from "../../services/staffChildren";
import { LoadingSkeleton } from "../ui";
import { HeaderRotation } from "./HeaderRotation";
import { RefreshArrow } from "./RefreshArrow";
import { usePhoneBack } from "../ui/phoneBack";
import { userInitials } from "../../utils/userInitials";
import { ButtonLoading } from "../ui";

type HeaderYearData = Pick<AppData, "auditLogs" | "messages" | "notifications" | "parents" | "students" | "users">;

/** Ce que relit l'actualisation générale, selon le rôle. */
function refreshedData(role: AppUser["role"]) {
  if (role === "school_admin" || role === "cashier") return "Les élèves et les paiements n'ont pas pu être chargés";
  return role === "parent" ? "Les données de vos enfants n'ont pas pu être chargées" : "Les dernières données n'ont pas pu être chargées";
}

type HeaderProps = {
  user: AppUser;
  data: AppData;
  yearData: HeaderYearData;
  school: School;
  year: SchoolYear;
  unreadNotifications: number;
  notificationsOpen: boolean;
  isRefreshing?: boolean;
  refreshError?: string;
  onRefresh: () => void | boolean | Promise<void | boolean>;
  /** Relit seulement ce qui a échoué (absent : `onRefresh`). */
  onRetryFailed?: () => unknown;
  onToggleNotifications: () => void;
  onCloseNotifications?: () => void;
  onRealtimeNotifications?: (notifications: AppNotification[]) => void;
  onRealtimeMessages?: (messages: Message[]) => void;
  roleLabels: Record<AppUser["role"], string>;
  focusedMessageId?: string;
  messagingEnabled?: boolean;
  onOpenClassVisit?: (visitId: string) => void;
  onOpenAvailabilityRequests?: (requestId?: string) => void;
  onOpenSchedule?: () => void;
  onOpenArrivalTime?: () => void;
  onOpenUnregisteredStudents?: () => void;
  onOpenStudentAbsences?: () => void;
  onOpenPublishedGrades?: (studentId: string, slot: NonNullable<AppNotification["slot"]>) => void;
  onOpenDepartures?: () => void;
};

export function Header({
  user,
  data,
  yearData,
  school,
  year,
  unreadNotifications,
  notificationsOpen,
  isRefreshing,
  refreshError,
  onRefresh,
  onRetryFailed,
  onToggleNotifications,
  onCloseNotifications,
  onRealtimeNotifications,
  onRealtimeMessages,
  roleLabels,
  focusedMessageId,
  messagingEnabled = true,
  onOpenClassVisit,
  onOpenAvailabilityRequests,
  onOpenSchedule,
  onOpenArrivalTime,
  onOpenUnregisteredStudents,
  onOpenPublishedGrades,
  onOpenDepartures,
  onOpenStudentAbsences,
}: HeaderProps) {
  const [manualRefreshToken, setManualRefreshToken] = useState(0);
  // Esthétique, point 1 : fiche « École » ouverte en touchant le logo.
  const [schoolCardOpen, setSchoolCardOpen] = useState(false);
  const schoolCardRef = useRef<HTMLDivElement | null>(null);
  usePhoneBack(schoolCardOpen, () => setSchoolCardOpen(false));
  useEffect(() => {
    if (!schoolCardOpen) return undefined;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && schoolCardRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[aria-controls="school-card"]')) return;
      setSchoolCardOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setSchoolCardOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeOnEscape); };
  }, [schoolCardOpen]);
  const schoolLogoUrl = useSchoolLogo(school).trim();
  const userDisplayName = user.name.trim();
  const schoolMotto = school.motto?.trim();
  // Publicité : pendant une campagne qui vise cet utilisateur, une ligne fine
  // (petit logo + nom de l'école) et la bannière remplacent le grand bloc.
  const headerAd = useHeaderAd({ role: user.role, schoolId: school.id, coordinationId: school.activeCoordinationId ?? "", enabled: school.status === "active" });
  // L'icône qui tourne suffit pendant l'actualisation : aucun texte temporaire qui
  // élargit l'en-tête. Seule une vraie erreur est écrite.
  const refreshMessage = refreshError ? userFacingError(refreshError, refreshError) : "";
  // Une carte déjà à l'écran dit la même chose : une seule fois.
  const alreadyShown = useNoticeShown(refreshMessage);
  // Carte non répétée, mais la flèche ↻ relit quand même ces données : un seul appui suffit pour tout.
  useLoadFailure(alreadyShown && isReloadable(refreshMessage) ? refreshMessage : "", onRetryFailed ?? onRefresh);
  const notificationHistory = usePaginatedNotifications({
    user,
    schoolId: school.id,
    schoolYearId: year.id,
    enabled: messagingEnabled && notificationsOpen,
    messages: data.messages,
    refreshToken: manualRefreshToken,
  });
  const realtimeMessages = useRealtimeMessageFeed({
    user,
    schoolId: school.id,
    schoolYearId: year.id,
    enabled: messagingEnabled && notificationsOpen,
    refreshToken: manualRefreshToken,
  });
  async function refreshHeaderData() {
    const refreshed = await onRefresh();
    if (refreshed !== false) { setManualRefreshToken((value) => value + 1); requestStaffChildrenRefresh(); }
  }
  const realtimeHandlersRef = useRef({ onRealtimeNotifications, onRealtimeMessages });
  useEffect(() => {
    realtimeHandlersRef.current = { onRealtimeNotifications, onRealtimeMessages };
  }, [onRealtimeMessages, onRealtimeNotifications]);
  const pushedRealtimeSignatureRef = useRef("");
  const realtimeSignature = useMemo(() => {
    const notificationSignature = notificationHistory.items
      .map((notification) => `${notification.id}:${notification.read ? "1" : "0"}:${notification.createdAt ?? ""}`)
      .join("|");
    const messageSignature = realtimeMessages.messages
      .map((message) => `${message.id}:${message.createdAt ?? ""}`)
      .join("|");
    return `${notificationSignature}::${messageSignature}`;
  }, [notificationHistory.items, realtimeMessages.messages]);

  useEffect(() => {
    if (!realtimeSignature || pushedRealtimeSignatureRef.current === realtimeSignature) return;
    pushedRealtimeSignatureRef.current = realtimeSignature;
    realtimeHandlersRef.current.onRealtimeNotifications?.(notificationHistory.items);
    realtimeHandlersRef.current.onRealtimeMessages?.(realtimeMessages.messages);
  }, [notificationHistory.items, realtimeMessages.messages, realtimeSignature]);
  const displayedUnreadNotifications = user.role === "discipline_director" ? (notificationHistory.unreadCount ?? 0) : (notificationHistory.unreadCount ?? unreadNotifications);
  const markPaginatedNotificationsRead = notificationHistory.markAllRead;
  // Lot 24 : badge de l'icône de l'application = notifications non lues (si le téléphone le permet).
  useEffect(() => { syncAppBadge(displayedUnreadNotifications); }, [displayedUnreadNotifications]);

  useEffect(() => {
    if (user.role !== "discipline_director" && notificationsOpen && unreadNotifications === 0 && notificationHistory.unreadCount === 0) {
      markPaginatedNotificationsRead();
    }
  }, [markPaginatedNotificationsRead, notificationHistory.unreadCount, notificationsOpen, unreadNotifications, user.role]);

  const notificationPagination = (
    <div className="grid gap-2">
      {notificationHistory.isInitialLoading && <LoadingSkeleton label="Chargement des notifications…" shape="rows" />}
      <ErrorNotice error={notificationHistory.loadError} onRetry={notificationHistory.loadFirstPage} load="Les notifications n'ont pas pu être chargées" />
      {realtimeMessages.error && <Notice tone="wait">{userFacingError(realtimeMessages.error, realtimeMessages.error)}</Notice>}
      {notificationHistory.hasMore && (
        <button
          onClick={() => void notificationHistory.loadMore()}
          disabled={notificationHistory.isLoadingMore}
          className="secondary-button w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
          type="button"
        >
          <ButtonLoading busy={notificationHistory.isLoadingMore} label="Chargement des notifications…" shortLabel="Chargement…">{"Charger plus de notifications"}</ButtonLoading>
        </button>
      )}
    </div>
  );

  const roleLabel = studyFunctionLabel(user) ?? roleLabels[user.role];
  // 9/12/2026 (Pacifique) : sans logo d'école, le rond montre les initiales de la personne connectée (« MK »), plus « A ».
  const logoContent = schoolLogoUrl ? <img src={schoolLogoUrl} alt="" className="h-full w-full object-cover" /> : userInitials(user.name);

  // Esthétique, point 1 : outils à droite de la ligne unique (flèche ronde, cloche).
  // L'année est écrite à gauche, dans « rôle · année » : plus de pastille ici.
  const headerTools = () => (
    <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
      {offlineAccessEligible(user)
        && <OfflineQueuePanel scope={{ userId: user.id, schoolId: school.id, schoolYearId: year.id }} role={user.role} autoSync={year.status === "active" && school.status === "active"} />}
      <RefreshArrow onRefresh={refreshHeaderData} refreshing={isRefreshing} className="h-9 w-9 rounded" />
      {messagingEnabled && <button onClick={onToggleNotifications} className="relative inline-flex h-9 w-9 items-center justify-center rounded text-slate-500 transition hover:text-ink" title="Messagerie" aria-label="Messagerie">
        <Bell className="h-5 w-5" />
        {displayedUnreadNotifications > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold text-white">
            {displayedUnreadNotifications}
          </span>
        )}
      </button>}
    </div>
  );

  // Esthétique, point 1 : en-tête compact sur une seule ligne, téléphone et ordinateur :
  // logo (touché = fiche « École ») + informations en alternance, outils à droite.
  const compactRow = (
    <div className="flex min-w-0 items-center gap-2 sm:gap-3" data-testid="compact-header">
      <button
        type="button"
        onClick={() => setSchoolCardOpen((open) => !open)}
        aria-expanded={schoolCardOpen}
        aria-controls="school-card"
        aria-label="Fiche de l'école"
        title="Fiche de l'école"
        className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-ink font-bold text-white ring-offset-2 transition hover:ring-2 hover:ring-slate-300 lg:h-10 lg:w-10"
      >
        {logoContent}
      </button>
      {/* Lot Accueil : les informations reviennent, en alternance (voir HeaderRotation). */}
      <HeaderRotation items={[
        { primary: userDisplayName ? `Bonjour, ${userDisplayName}` : "", secondary: `${roleLabel} · ${year.name}` },
        { primary: school.name, secondary: schoolMotto },
        // 11/12/2026 (Pacifique) : l'adresse seule sur une étape, le(s) téléphone(s) seuls sur une autre.
        { primary: school.address },
        { primary: school.phone },
      ]} />
      {headerTools()}
    </div>
  );

  // Fiche « École » : ce qui chargeait l'en-tête (devise, adresse, téléphones, e-mail).
  const schoolCard = schoolCardOpen && (
    <div
      id="school-card"
      ref={schoolCardRef}
      role="dialog"
      aria-label="École"
      className="absolute left-2 right-2 top-full z-30 mt-1 grid gap-3 rounded border border-slate-200 bg-white p-4 text-sm shadow-lg sm:left-6 sm:right-auto sm:w-96 lg:left-8"
      data-testid="school-card"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded bg-ink text-lg font-bold text-white">{logoContent}</div>
        <div className="min-w-0 flex-1">
          <p className="break-words font-bold text-ink">{school.name}</p>
          {schoolMotto && <p className="break-words text-xs italic text-slate-500">{schoolMotto}</p>}
        </div>
        <button type="button" onClick={() => setSchoolCardOpen(false)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-ink" aria-label="Fermer la fiche de l'école">
          <X className="h-4 w-4" />
        </button>
      </div>
      <dl className="grid gap-2 text-slate-700">
        {school.address && <div className="flex min-w-0 gap-2"><dt className="sr-only">Adresse</dt><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><dd className="min-w-0 break-words">{school.address}</dd></div>}
        {school.phone && <div className="flex min-w-0 gap-2"><dt className="sr-only">Téléphones</dt><Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><dd className="min-w-0 break-words">{school.phone}</dd></div>}
        {school.email && <div className="flex min-w-0 gap-2"><dt className="sr-only">E-mail</dt><Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><dd className="min-w-0 break-all">{school.email}</dd></div>}
        {!school.address && !school.phone && !school.email && <dd className="text-slate-500">Aucune coordonnée enregistrée pour cette école.</dd>}
      </dl>
      <p className="border-t border-slate-100 pt-2 text-xs text-slate-500">{userDisplayName ? `Connecté : ${userDisplayName} · ` : ""}{roleLabel} · Année scolaire {year.name}</p>
    </div>
  );

  return (
    <>
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
      {headerAd ? (
        <div className="flex flex-col gap-1.5 px-3 pb-2 pt-1.5 sm:px-6 lg:px-8" data-testid="header-ad-mode">
          {compactRow}
          <HeaderAdBanner ad={headerAd} />
        </div>
      ) : (
      <div className="px-3 py-2 sm:px-6 lg:px-8">
        {compactRow}
      </div>
      )}
      {schoolCard}
      {messagingEnabled && notificationsOpen && (
        <MessagingDrawerShell onClose={onCloseNotifications ?? onToggleNotifications}>
          <MessageDrawerContent
            user={user}
            data={data}
            yearData={yearData}
            school={school}
            notifications={notificationHistory.items}
            realtimeMessages={realtimeMessages.messages}
            notificationPagination={notificationPagination}
            loading={notificationHistory.isInitialLoading}
            roleLabels={roleLabels}
            focusedMessageId={focusedMessageId}
            onOpenClassVisit={onOpenClassVisit ? (visitId) => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenClassVisit(visitId);
            } : undefined}
            onOpenAvailabilityRequests={onOpenAvailabilityRequests ? (requestId) => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenAvailabilityRequests(requestId);
            } : undefined}
            onOpenSchedule={onOpenSchedule ? () => { (onCloseNotifications ?? onToggleNotifications)(); onOpenSchedule(); } : undefined}
            onOpenArrivalTime={onOpenArrivalTime ? () => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenArrivalTime();
            } : undefined}
            onOpenUnregisteredStudents={onOpenUnregisteredStudents ? () => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenUnregisteredStudents();
            } : undefined}
            onOpenStudentAbsences={onOpenStudentAbsences ? () => { (onCloseNotifications ?? onToggleNotifications)(); onOpenStudentAbsences(); } : undefined}
            onOpenPublishedGrades={onOpenPublishedGrades ? (studentId, slot) => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenPublishedGrades(studentId, slot);
            } : undefined}
            onOpenDepartures={onOpenDepartures ? () => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenDepartures();
            } : undefined}
          />
        </MessagingDrawerShell>
      )}
    </header>
    {/* 14/12/2026 (Pacifique) : aucun message dans l'en-tête ; la carte est en haut du contenu. */}
    {refreshMessage && !alreadyShown && (
      <div className="px-3 pt-5 sm:px-6 lg:px-8" data-testid="refresh-notice">
        <ErrorNotice declare={false} error={refreshMessage} onRetry={onRetryFailed ?? onRefresh} load={refreshedData(user.role)} />
      </div>
    )}
    <PushNotificationPrompt user={user} />
    </>
  );
}
