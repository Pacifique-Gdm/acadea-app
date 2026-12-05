import { useEffect, useMemo, useRef, useState } from "react";
import { syncAppBadge } from "../../utils/appBadge";
import { PushNotificationPrompt } from "../notifications/PushNotificationPrompt";
import { Bell, RefreshCw } from "lucide-react";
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
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { studyFunctionLabel } from "../../utils/studyFunction";
import { requestStaffChildrenRefresh } from "../../services/staffChildren";
import { LoadingSkeleton } from "../ui";

type HeaderYearData = Pick<AppData, "auditLogs" | "messages" | "notifications" | "parents" | "students" | "users">;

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
  onToggleNotifications: () => void;
  onCloseNotifications?: () => void;
  onRealtimeNotifications?: (notifications: AppNotification[]) => void;
  onRealtimeMessages?: (messages: Message[]) => void;
  roleLabels: Record<AppUser["role"], string>;
  focusedMessageId?: string;
  messagingEnabled?: boolean;
  onOpenAvailabilityRequests?: (requestId?: string) => void;
  onOpenPublishedGrades?: (studentId: string, slot: NonNullable<AppNotification["slot"]>) => void;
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
  onToggleNotifications,
  onCloseNotifications,
  onRealtimeNotifications,
  onRealtimeMessages,
  roleLabels,
  focusedMessageId,
  messagingEnabled = true,
  onOpenAvailabilityRequests,
  onOpenPublishedGrades,
}: HeaderProps) {
  const [manualRefreshToken, setManualRefreshToken] = useState(0);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const schoolLogoUrl = useSchoolLogo(school).trim();
  const userDisplayName = user.name.trim();
  const schoolMotto = school.motto?.trim();
  // Publicité : pendant une campagne qui vise cet utilisateur, une ligne fine
  // (petit logo + nom de l'école) et la bannière remplacent le grand bloc.
  const headerAd = useHeaderAd({ role: user.role, schoolId: school.id, coordinationId: school.activeCoordinationId ?? "", enabled: school.status === "active" });
  // L'icône qui tourne suffit pendant l'actualisation : aucun texte temporaire qui
  // élargit l'en-tête. Seule une vraie erreur est écrite.
  const refreshStatus = refreshError;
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
    if (manualRefreshing || isRefreshing) return;
    setManualRefreshing(true);
    try {
      const refreshed = await Promise.resolve(onRefresh());
      if (refreshed !== false) { setManualRefreshToken((value) => value + 1); requestStaffChildrenRefresh(); }
    } finally {
      setManualRefreshing(false);
    }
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
      <p className="rounded bg-slate-50 p-3 text-xs font-semibold text-slate-500">
        Notifications chargées par pages de 30 éléments, du plus récent au plus ancien.
      </p>
      {notificationHistory.isInitialLoading && <LoadingSkeleton label="Chargement des notifications..." shape="rows" />}
      <ErrorNotice error={notificationHistory.loadError} onRetry={() => void notificationHistory.loadFirstPage()} />
      {realtimeMessages.error && <p className="rounded border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-700">{userFacingError(realtimeMessages.error, realtimeMessages.error)}</p>}
      {notificationHistory.hasMore && (
        <button
          onClick={() => void notificationHistory.loadMore()}
          disabled={notificationHistory.isLoadingMore}
          className="secondary-button w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
          type="button"
        >
          {notificationHistory.isLoadingMore ? "Chargement..." : "Charger plus de notifications"}
        </button>
      )}
    </div>
  );

  const headerTools = (compact: boolean) => (
    <div className={`flex items-center justify-end ${compact ? "gap-2" : "gap-3"}`}>
      <span className={`rounded bg-slate-100 font-semibold text-slate-600 ${compact ? "hidden px-2 py-1 text-xs sm:inline" : "px-3 py-2 text-sm"}`}>{compact ? year.name : `Année scolaire : ${year.name}`}</span>
      {offlineAccessEligible(user)
        && <OfflineQueuePanel scope={{ userId: user.id, schoolId: school.id, schoolYearId: year.id }} role={user.role} autoSync={year.status === "active" && school.status === "active"} />}
      <button
        onClick={() => void refreshHeaderData()}
        disabled={isRefreshing || manualRefreshing}
        className="inline-flex h-8 w-8 items-center justify-center text-slate-500 transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
        title="Actualiser"
        aria-label="Actualiser"
      >
        <RefreshCw className={`h-4 w-4 ${isRefreshing || manualRefreshing ? "animate-spin" : ""}`} />
        {isRefreshing && <span className="sr-only">Actualisation en cours</span>}
      </button>
      {refreshStatus && (
        <span className={`text-xs font-semibold ${refreshError ? "text-red-600" : "text-slate-500"}`}>
          {userFacingError(refreshStatus, refreshStatus)}
        </span>
      )}
      {messagingEnabled && <button onClick={onToggleNotifications} className="relative inline-flex h-8 w-8 items-center justify-center text-slate-500 transition hover:text-ink" title="Boîte à Messagerie" aria-label="Boîte à Messagerie">
        <Bell className="h-4 w-4" />
        {displayedUnreadNotifications > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold text-white">
            {displayedUnreadNotifications}
          </span>
        )}
      </button>}
    </div>
  );

  return (
    <>
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
      {headerAd ? (
        <div className="mx-auto flex max-w-7xl flex-col gap-1.5 px-4 pb-2 pt-1.5 sm:px-6 lg:px-8" data-testid="header-ad-mode">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded bg-ink text-[11px] font-bold text-white">
                {schoolLogoUrl ? <img src={schoolLogoUrl} alt="" className="h-full w-full object-cover" /> : "A"}
              </div>
              <p className="truncate text-sm font-bold text-ink">{school.name}</p>
              <p className="hidden truncate text-xs text-slate-500 md:block">· {userDisplayName ? `${userDisplayName}, ` : ""}{studyFunctionLabel(user) ?? roleLabels[user.role]}</p>
            </div>
            {headerTools(true)}
          </div>
          <HeaderAdBanner ad={headerAd} />
        </div>
      ) : (
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-ink font-bold text-white">
              {schoolLogoUrl ? <img src={schoolLogoUrl} alt="" className="h-full w-full object-cover" /> : "A"}
            </div>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold text-ink">{userDisplayName ? `Bonjour, ${userDisplayName}` : "Bonjour !"}</p>
              <p className="text-xs text-slate-500">{studyFunctionLabel(user) ?? roleLabels[user.role]}</p>
              <p className="mt-1 truncate text-sm font-semibold text-ink">{school.name}</p>
              {schoolMotto && <p className="truncate text-xs italic text-slate-500">{schoolMotto}</p>}
              <div className="mt-1 flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium leading-4 text-slate-500">
                {school.address && <span className="max-w-full truncate">{school.address}</span>}
                {school.phone && <span className="shrink-0">{school.phone}</span>}
                {school.email && <span className="max-w-full break-all">{school.email}</span>}
              </div>
            </div>
          </div>
          <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center">
            {headerTools(false)}
          </div>
        </div>
      </div>
      )}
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
            onOpenAvailabilityRequests={onOpenAvailabilityRequests ? (requestId) => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenAvailabilityRequests(requestId);
            } : undefined}
            onOpenPublishedGrades={onOpenPublishedGrades ? (studentId, slot) => {
              (onCloseNotifications ?? onToggleNotifications)();
              onOpenPublishedGrades(studentId, slot);
            } : undefined}
          />
        </MessagingDrawerShell>
      )}
    </header>
    <PushNotificationPrompt user={user} />
    </>
  );
}
