import { usePrefetchSchoolMessageRecipients } from "./hooks/useSchoolMessageRecipients";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePrefetchAllocation } from "./services/feeAllocationStore";
import { PushNotificationSettings } from "./components/notifications/PushNotificationPrompt";
import { ARCHIVED_TEACHER_LOGIN_MARKER, getCurrentFirebaseIdToken, getDefaultRoute, signIn, signOutUser, subscribeToFirebaseUser, validateCoordinator, validateDisciplineDirector, validateParent, validatePlatformAdmin, validateSchoolStaff, validateSecretary, validateStudyDirector, validateTeacher, validateAdvisor } from "./services/auth";
import { ADVISOR_ROUTE } from "./utils/advisorRoles";
import { auth } from "./firebase";
import { randomId } from "./utils/randomId";
import { clearOfflineAccess, offlineAccessEligible, readOfflineAccess, readOfflineAccessForCurrentDevice, rememberOfflineAccess, type OfflineAccess } from "./services/offlineAccess";
import { OfflineAccessScreen } from "./components/auth/OfflineAccessScreen";
import { confirmLogoutWithDrafts } from "./components/auth/LogoutDraftsDialog";
import { countUnsentOfflineOperations } from "./services/offlineQueue";
import { cleanDeviceAfterSession, purgeExpiredOfflineData, shouldReloadAfterLogout } from "./services/deviceCleanup";
import { afterSessionCleanup, classifyAuthTransition, cleanAfterAccountSwitch, cleanAfterSignedOut, decideSessionErrorCleanup, decideSignedOutCleanup } from "./services/sessionTransition";
import { prepareOfflineContext } from "./services/offlineContext";
import { prepareOfflineShell } from "./services/offlineShell";
import { AccessDenied } from "./components/auth/AccessDenied";
import { NO_SECTION_ASSIGNED_MESSAGE, noSectionAssigned } from "./utils/sectionRoles";
import { SuspendedSchool } from "./components/auth/SuspendedSchool";
import { ActivityHistoryContent } from "./components/history/ActivityHistoryContent";
import { LoginScreen } from "./components/auth/LoginScreen";
import { Header } from "./components/layout/Header";
import { BottomNavigation } from "./components/layout/BottomNavigation";
import { setOfficialLogoUrl } from "./components/layout/officialLogo";
import { DisciplineBottomNavigation } from "./components/layout/DisciplineBottomNavigation";
import { EnvironmentBanner } from "./components/layout/EnvironmentBanner";
import { trackPersistence } from "./services/persistenceStatus";
import { patchIdentities, previousWithConfirmedBase, rememberUnconfirmedBases, type PersistableRecord } from "./utils/persistencePlan";
import { reuseShallow, reuseUnchanged } from "./utils/structuralSharing";
import { loadScreen } from "./utils/lazyScreen";
import { InstallPwaNavButton } from "./components/layout/InstallPwaNavButton";
import { ParentBottomNavigation } from "./components/layout/ParentBottomNavigation";
import { SecretaryBottomNavigation } from "./components/layout/SecretaryBottomNavigation";
import type { SecretaryTab } from "./components/layout/SecretaryBottomNavigation";
import { PlatformLogoSlot } from "./components/layout/PlatformLogoSlot";
import { loadLoginImage, readCachedLoginImage, readCachedLoginImageBlur, writeCachedLoginImage, writeCachedLoginImageBlur } from "./services/loginImage";
import { YearScreen } from "./components/school/YearScreen";
import { ParentFormEditor } from "./components/parents/ParentFormEditor";
import { StudentDetailPage } from "./components/students/StudentDetailPage";
import { StudentsModule } from "./modules/students/StudentsModule";
import { PublishedTimetableDrawerEntry } from "./modules/studies/PublishedTimetableReadOnly";
import { canReadPublishedTimetable } from "./modules/studies/publishedTimetableService";
import { Dashboard } from "./modules/dashboard/Dashboard";
// Menu et rapport financier gardés au démarrage : un rapport financier toujours complet
// (chargés à la demande, ils recevaient leurs données au mauvais moment).
import { MenuModule } from "./modules/menu/MenuModule";
import { ReportsModule } from "./modules/reports/ReportsModule";
import { FinancialReportPage } from "./modules/reports/FinancialReportPage";
import { AcadeaSplash, AdminDrawer, LoadingSkeleton, StatusLoading } from "./components/ui";
import { useBillingControls } from "./hooks/useBillingControls";
import { reconcileRealtimeValves, useRealtimeValves } from "./hooks/useRealtimeValves";
import { reconcileRealtimeFeeTypes, useRealtimeFeeTypes } from "./hooks/useRealtimeFeeTypes";
import { reconcileFinancialSnapshot, useRealtimeFinancialTransactions } from "./hooks/useRealtimeFinancialTransactions";
import { useRealtimeSchoolRecords, type RealtimeSchoolRecordsReceipt } from "./hooks/useRealtimeSchoolRecords";
import { EMPTY_FINANCIAL_RECEIPT, FINANCIAL_KEYS, FinancialGate, FinancialReadinessProvider, financialDataReady, financialScope, markFinancialReceipt, waitsForFinancialData, type FinancialKey, type FinancialReadiness, type FinancialReceipt } from "./components/finance/FinancialReadiness";
import { useRealtimeSchoolSettings } from "./hooks/useRealtimeSchoolSettings";
import { useRealtimeSchoolUsers } from "./hooks/useRealtimeSchoolUsers";
import { markNotificationsReadTargeted } from "./services/notificationsPagination";
import { restorePaymentPushNotifications, stopPaymentPushForegroundListener } from "./services/pushNotifications";
import { canUseFirestoreData, loadDisciplineYearData, loadFirestoreBootstrapData, loadFirestoreData, loadFirestoreYearData, loadParentPortalData, loadPlatformSettings, persistFirestorePatch, realtimeManagedCollections, SchoolSuspendedError, startSchoolRefresh, type SchoolRefreshSection, type SecondarySchoolSection } from "./services/firestoreData";
import { loadSuperAdminInitialData } from "./services/superAdminData";
import { loadPlatformStats, type PlatformStats } from "./services/platformStats";
import { isSessionAuditAction } from "./utils/audit";
import { mergeMessagesById, mergeNotificationsById } from "./utils/realtimeMerges";
import { orderSchoolYears, resolveDefaultSchoolYear } from "./utils/schoolYears";
import { useCoordinatedSchoolYears } from "./hooks/useCoordinatedSchoolYears";
import { attendanceSettingsId } from "./utils/attendance";
import { canOpenMessageDeepLink, canOpenOperationalDeepLink } from "./utils/pushNotificationRoutes";
import { feeTargetHasOption, formatFeeTargetValue } from "./utils/feeTargets";
import { schoolEducationLevelChoices } from "./utils/schoolConfig";
import { loadingPhrase, publishLoadingPhrase } from "./utils/loadingPhrase";
import { markAuthStep, measureAuthStep } from "./utils/authPerformance";
import { getPlatformSchoolStats } from "./utils/platformSchoolStats";
import { ErrorNotice } from "./components/ui/ErrorNotice";
import { loadErrorMessage, firebaseErrorCode, logRefreshError, refreshErrorMessage, retryableRefreshError, setLoadMessageReader } from "./utils/refreshErrors";
import { userFacingError } from "./utils/userFacingError";
import { RECONNECT_EVENT } from "./components/ui/reconnect";
import { runRefreshTask } from "./utils/refreshTask";
import { resolveSchoolCurrency, schoolWithYearCurrency } from "./utils/currency";
import { filterByAllowedSections } from "./utils/userSections";
import { getStudentSection } from "./utils/studentClasses";
import type { SchoolLevelChoice } from "./utils/schoolConfig";
import { StaffChildrenContent, StaffChildrenEntry } from "./components/personnel/StaffChildrenContent";
import { useStudentsToPlace } from "./hooks/useStudentsToPlace";
import { YearPassageCardEntry } from "./components/students/YearPassageCard";
import { StudentsToPlaceReminder } from "./components/students/StudentsToPlaceReminder";
import { StudentsToPlaceEntry } from "./components/students/StudentsToPlaceEntry";
import { ImportStudentsEntry } from "./components/students/ImportStudentsEntry";
import { MENU_OPEN_EVENT, requestMenuFamily, requestStaffAttendanceSheet } from "./utils/menuIntent";
import { publishStaffPaymentNotificationIds, publishStaffSchoolYears, staffPaymentNotificationIds } from "./services/staffChildren";
import { useInstallPwa } from "./pwaInstallContext";
import { formatDateAtHour } from "./utils/roleLabels";
import { phoneBack } from "./components/ui/phoneBack";
import type {
  AppData,
  AppNotification,
  AppUser,
  AttendanceSettings,
  FeeType,
  School,
  SchoolYear,
} from "./types";
import { Notice } from "./components/ui/Notice";
import { ButtonBar } from "./components/ui/ButtonBar";

// Lot 12 : écrans chargés à la demande (portails par rôle et écrans secondaires).
const PlatformModule = lazy(loadScreen(() => import("./modules/platform/PlatformModule").then((module) => ({ default: module.PlatformModule }))));
const DisciplinePortal = lazy(loadScreen(() => import("./modules/discipline/DisciplinePortal").then((module) => ({ default: module.DisciplinePortal }))));
const ControlModule = lazy(loadScreen(() => import("./modules/control/ControlModule").then((module) => ({ default: module.ControlModule }))));

const ParentsModule = lazy(loadScreen(() => import("./modules/parents/ParentsModule").then((module) => ({ default: module.ParentsModule }))));
const ParentPortal = lazy(loadScreen(() => import("./modules/parent/ParentPortal").then((module) => ({ default: module.ParentPortal }))));
const SecretaryPortal = lazy(loadScreen(() => import("./modules/secretary/SecretaryPortal").then((module) => ({ default: module.SecretaryPortal }))));
const OrientationAdvisorPortal = lazy(loadScreen(() => import("./modules/advisors/OrientationAdvisorPortal").then((module) => ({ default: module.OrientationAdvisorPortal }))));
const PedagogicalAdvisorPortal = lazy(loadScreen(() => import("./modules/advisors/PedagogicalAdvisorPortal").then((module) => ({ default: module.PedagogicalAdvisorPortal }))));
const StudyDirectorPortal = lazy(loadScreen(() => import("./modules/studies/StudyDirectorPortal").then((module) => ({ default: module.StudyDirectorPortal }))));
const TeacherPortal = lazy(loadScreen(() => import("./modules/teacher/TeacherPortal").then((module) => ({ default: module.TeacherPortal }))));
const CoordinationPortal = lazy(loadScreen(() => import("./modules/coordination/CoordinationPortal").then((module) => ({ default: module.CoordinationPortal }))));
const SecretaryCorrespondenceModule = lazy(loadScreen(() => import("./modules/secretary/SecretaryCorrespondenceModule").then((module) => ({ default: module.SecretaryCorrespondenceModule }))));
const SecretaryReportsModule = lazy(loadScreen(() => import("./modules/secretary/SecretaryReportsModule").then((module) => ({ default: module.SecretaryReportsModule }))));
const SecretaryMenuModule = lazy(loadScreen(() => import("./modules/secretary/SecretaryMenuModule").then((module) => ({ default: module.SecretaryMenuModule }))));


const MessagesModule = lazy(loadScreen(() => import("./modules/messages/MessagesModule").then((module) => ({ default: module.MessagesModule }))));
const BiometricStudentsPage = lazy(loadScreen(() => import("./modules/biometrics/BiometricStudentsPage").then((module) => ({ default: module.BiometricStudentsPage }))));
// Un écran à la demande affiché À L'INTÉRIEUR d'un autre écran (panneau du Menu,
// onglets du secrétariat) attend sur place : sans cela, toute l'application était
// masquée le temps du chargement et le panneau ouvert se refermait.
const NestedScreen = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={<LoadingSkeleton label="Chargement de l'écran…" shape="screen" />}>{children}</Suspense>
);

type Tab = "dashboard" | "students" | "parents" | "control" | "reports" | "messages" | "children" | "menu";
const roleLabels: Record<AppUser["role"], string> = {
  super_admin: "Super Administrateur",
  coordination_admin: "Coordinateur",
  sub_coordination_admin: "Sous-coordinateur",
  school_admin: "Administrateur d'école",
  cashier: "Caissier",
  discipline_director: "Directeur de discipline",
  study_director: "Directeur des études",
  secretary: "Secrétaire",
  teacher: "Enseignant",
  parent: "Parent",
  pedagogical_advisor: "Conseiller pédagogique",
  orientation_advisor: "Conseiller d'orientation",
};

const appEnvironment = import.meta.env.VITE_APP_ENV ?? "development";
const showStagingBanner = import.meta.env.VITE_STAGING_BANNER === "true" || appEnvironment === "staging" || appEnvironment === "preview";
const defaultManifestHref = "/manifest.webmanifest";
const emptyAppData: AppData = {
  users: [],
  schools: [],
  schoolYears: [],
  students: [],
  parents: [],
  feeTypes: [],
  payments: [],
  expenses: [],
  cashInflows: [],
  messages: [],
  notifications: [],
  auditLogs: [],
  valves: [],
  disciplineSanctions: [],
  attendance: [],
  attendanceSettings: [],
  biometricTerminals: [],
};

const uid = randomId;

function nextSchoolYearDefaults(year: SchoolYear) {
  const startYear = Number(year.startsAt.slice(0, 4));
  const fallbackStartYear = new Date().getFullYear();
  const nextStartYear = Number.isFinite(startYear) ? startYear + 1 : fallbackStartYear;
  const nextEndYear = nextStartYear + 1;
  return {
    name: `${nextStartYear}-${nextEndYear}`,
    startsAt: `${nextStartYear}-09-01`,
    endsAt: `${nextEndYear}-07-31`,
  };
}

function loadInitialData() {
  return emptyAppData;
}

function getOrCreateHeadLink(selector: string, rel: string) {
  let link = document.head.querySelector<HTMLLinkElement>(selector);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }
  return link;
}

async function applyPlatformLogoAssets() {
  if (typeof document === "undefined") return;
  const manifestLink = getOrCreateHeadLink('link[rel="manifest"]', "manifest");
  manifestLink.href = defaultManifestHref;
  const appleIcon = getOrCreateHeadLink('link[rel="apple-touch-icon"]', "apple-touch-icon");
  appleIcon.href = "/icons/apple-touch-icon.png";
  const iconLink = getOrCreateHeadLink('link[rel="icon"]', "icon");
  iconLink.href = "/favicon.png";
  iconLink.type = "image/png";
  delete iconLink.dataset.platformLogo;
}

function getInitialRoute() {
  if (typeof window === "undefined") return "/login";
  const path = window.location.pathname;
  return path === "/platform" || path === "/coordination" ? path : "/login";
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadInitialData());
  const unconfirmedCreations = useRef(new Set<string>());
  const unconfirmedBases = useRef(new Map<string, PersistableRecord>());
  const [user, setUser] = useState<AppUser | null>(null);
  const readerRole = user?.role;
  useEffect(() => { setLoadMessageReader(readerRole); }, [readerRole]);
  const [selectedYearId, setSelectedYearId] = useState("");
  const yearRequestVersion = useRef(0);
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  const [, setSecretaryActiveTab] = useState<SecretaryTab>("students");
  const [parentFormRequest, setParentFormRequest] = useState<{ parentId?: string; requestId: number } | null>(null);
  const [route, setRoute] = useState(() => getInitialRoute());
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [offlineAccess, setOfflineAccess] = useState<OfflineAccess | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [bootstrapError, setBootstrapError] = useState("");
  const [schoolSuspended, setSchoolSuspended] = useState(false);
  const suspendedSchoolRef = useRef(false);
  const [bootstrapRetry, setBootstrapRetry] = useState(0);
  // Lot SA-3 : chiffres du Dashboard calculés par le serveur ; « — » tant qu'ils ne sont pas arrivés.
  const [platformStats, setPlatformStats] = useState<PlatformStats | null>(null);
  const platformStatsForceRef = useRef(false);
  const platformStatsRequestRef = useRef(0);
  const reloadPlatformStats = useCallback((force = false) => {
    const requestId = ++platformStatsRequestRef.current;
    return loadPlatformStats({ force }).then((stats) => {
      if (platformStatsRequestRef.current !== requestId) return;
      setPlatformStats(stats);
      setPlatformLoadError("");
    }).catch((error) => {
      if (platformStatsRequestRef.current !== requestId || logoutInProgressRef.current) return;
      console.warn("Chargement des compteurs globaux indisponible.", error);
      setPlatformStats(null);
      setPlatformLoadError(loadErrorMessage(error, "platform-stats"));
    });
  }, []);
  const [platformLoadError, setPlatformLoadError] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [secondaryRefreshIssues, setSecondaryRefreshIssues] = useState<Partial<Record<SecondarySchoolSection, string>>>({});
  const secondaryRefreshVersion = useRef(0);
  const applySecondaryRefreshResult = useCallback((section: SecondarySchoolSection, message: string) => {
    setSecondaryRefreshIssues(previous => {
      if (message) return { ...previous, [section]: message };
      if (!(section in previous)) return previous;
      const next = { ...previous };
      delete next[section];
      return next;
    });
  }, []);
  const [dataRefreshToken, setDataRefreshToken] = useState(0);
  // Écran « Enfants » du personnel : nouvelles notifications « Paiement enregistré » = vrai changement (relecture).
  useEffect(() => { publishStaffPaymentNotificationIds(staffPaymentNotificationIds(data.notifications, user?.id ?? "")); }, [data.notifications, user?.id]);
  useEffect(() => { publishStaffSchoolYears(data.schoolYears); }, [data.schoolYears]);
  const refreshInFlightRef = useRef(false);
  const schoolRefreshRef = useRef<ReturnType<typeof startSchoolRefresh> | null>(null);
  const realtimeReadRevisions = useRef<Partial<Record<keyof AppData, number>>>({});
  const [financialRefreshing, setFinancialRefreshing] = useState(true);
  // Signal unique : paiements, frais et élèves de cette école et de cette année reçus du serveur.
  const [financialReceipt, setFinancialReceipt] = useState<FinancialReceipt>(EMPTY_FINANCIAL_RECEIPT);
  const markFinancialReceived = useCallback((schoolId: string | undefined, yearId: string | undefined, keys: readonly FinancialKey[]) => {
    setFinancialReceipt((previous) => markFinancialReceipt(previous, financialScope(schoolId, yearId), keys));
  }, []);
  const startScopedSchoolRefresh = useCallback((refreshUser: AppUser, yearId: string, only?: readonly SchoolRefreshSection[]) => {
    schoolRefreshRef.current?.stop();
    const requestVersion = yearRequestVersion.current;
    const version = ++secondaryRefreshVersion.current;
    const revisionsAtStart = { ...realtimeReadRevisions.current };
    refreshInFlightRef.current = true;
    setIsRefreshing(true);
    if (!only || only.includes("financial")) setFinancialRefreshing(true);
    const task = startSchoolRefresh(refreshUser, yearId, ({ section, data: next, error, durationMs }) => {
      if (requestVersion !== yearRequestVersion.current || version !== secondaryRefreshVersion.current) return;
      if (error) logRefreshError({ module: section, error });
      else if (durationMs >= 15000) console.info("[Acadéa refresh] Confirmation serveur tardive", { section, durationMs });
      if (section === "financial") {
        setFinancialRefreshing(false);
        setRefreshError(error ? refreshErrorMessage(error) : "");
        if (next) setDataRefreshToken(value => value + 1);
        if (next) markFinancialReceived(refreshUser.schoolId, yearId, FINANCIAL_KEYS);
      } else applySecondaryRefreshResult(section, error ? refreshErrorMessage(error) : "");
      // Only a complete, server-confirmed group may replace the previous data.
      if (next) setData(previous => {
        const merged = { ...previous };
        for (const key of Object.keys(next) as Array<keyof typeof next>) {
          // A slow one-shot read must not overwrite a newer realtime snapshot.
          if ((realtimeReadRevisions.current[key] ?? 0) !== (revisionsAtStart[key] ?? 0)) continue;
          merged[key] = next[key] as never;
        }
        return merged;
      });
    }, only);
    schoolRefreshRef.current = task;
    void task.done.then(() => {
      if (version !== secondaryRefreshVersion.current) return;
      refreshInFlightRef.current = false;
      setIsRefreshing(false);
    });
    return task.done;
  }, [applySecondaryRefreshResult, markFinancialReceived]);
  useEffect(() => () => schoolRefreshRef.current?.stop(), []);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pendingPushMessageId, setPendingPushMessageId] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return params.get("push") === "message" ? params.get("messageId") ?? "" : "";
  });
  const [pendingOperationalPush, setPendingOperationalPush] = useState(() => {
    if (typeof window === "undefined") return { kind: "", id: "" };
    const params = new URLSearchParams(window.location.search);
    const kind = params.get("push") ?? "";
    const id = kind === "attendance" ? params.get("attendanceId") : kind === "discipline" ? params.get("disciplineSanctionId") : kind === "announcement" ? params.get("announcementId") : "";
    return { kind, id: id ?? "" };
  });
  const logoutInProgressRef = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  // P4, lot 2 : ménage des copies hors ligne périmées à l'ouverture (jamais les brouillons non envoyés).
  useEffect(() => { void purgeExpiredOfflineData(); }, []);
  const renderedSessionRef = useRef("");
  const [platformLogoUrl, setPlatformLogoUrl] = useState("");
  // Lot 9 : image de l'écran de connexion (vide = photo d'origine). Dernière image connue affichée tout de suite.
  const [loginImageUrl, setLoginImageUrl] = useState(() => readCachedLoginImage());
  // Fond flou : copie floue de l'image choisie (vide = fond d'aujourd'hui, ou copie floue fixe de l'image d'origine).
  const [loginImageBlurUrl, setLoginImageBlurUrl] = useState(() => readCachedLoginImageBlur());
  // Bouton « Installer Acadéa » : règles dans InstallPwaProvider.
  const { showInstallButton: showInstallPwaButton, installPwa } = useInstallPwa();
  const billingControls = useBillingControls(Boolean(user));
  // Bootstrap/year loading replaces the initial data object. Start the annual
  // listeners only after that replacement, otherwise an early snapshot can
  // be erased and never re-emitted when no document changes (empty cashier).
  const realtimeYearId = dataLoading ? "" : selectedYearId;
  const applyRealtimeValves = useCallback((valves: AppData["valves"], scope: { schoolId: string; schoolYearId: string }) => {
    realtimeReadRevisions.current.valves = (realtimeReadRevisions.current.valves ?? 0) + 1;
    setData((current) => ({
      ...current,
      valves: reconcileRealtimeValves(current.valves, valves, scope),
    }));
  }, []);
  useRealtimeValves({
    user,
    schoolId: user?.schoolId ?? "",
    schoolYearId: realtimeYearId,
    onValves: applyRealtimeValves,
  });
  const handleFinancialRealtimeError = useCallback((error: Error) => {
    logRefreshError({ module: "financial-realtime", error });
    setRefreshError(refreshErrorMessage(error));
  }, []);
  const applyRealtimeFeeTypes = useCallback((fees: AppData["feeTypes"]) => {
    realtimeReadRevisions.current.feeTypes = (realtimeReadRevisions.current.feeTypes ?? 0) + 1;
    if (!user?.schoolId || !selectedYearId) return;
    setData((current) => ({
      ...current,
      feeTypes: reconcileRealtimeFeeTypes(current.feeTypes, fees, user.schoolId ?? "", selectedYearId),
    }));
    markFinancialReceived(user.schoolId, selectedYearId, ["feeTypes"]);
  }, [markFinancialReceived, selectedYearId, user?.schoolId]);
  useRealtimeFeeTypes({
    user,
    schoolId: user?.schoolId ?? "",
    schoolYearId: realtimeYearId,
    onFees: applyRealtimeFeeTypes,
    onError: handleFinancialRealtimeError,
  });
  const applyRealtimePayments = useCallback((payments: AppData["payments"]) => {
    realtimeReadRevisions.current.payments = (realtimeReadRevisions.current.payments ?? 0) + 1;
    if (!user?.schoolId || !selectedYearId) return;
    const schoolId = user.schoolId;
    setData((current) => ({
      ...current,
      payments: reconcileFinancialSnapshot(current.payments, payments, { schoolId, schoolYearId: selectedYearId }),
    }));
    markFinancialReceived(schoolId, selectedYearId, ["payments"]);
  }, [markFinancialReceived, selectedYearId, user?.schoolId]);
  const applyRealtimeExpenses = useCallback((expenses: AppData["expenses"]) => {
    realtimeReadRevisions.current.expenses = (realtimeReadRevisions.current.expenses ?? 0) + 1;
    if (!user?.schoolId || !selectedYearId) return;
    const schoolId = user.schoolId;
    setData((current) => ({
      ...current,
      expenses: reconcileFinancialSnapshot(current.expenses, expenses, { schoolId, schoolYearId: selectedYearId }),
    }));
  }, [selectedYearId, user?.schoolId]);
  const applyRealtimeCashInflows = useCallback((cashInflows: NonNullable<AppData["cashInflows"]>) => {
    realtimeReadRevisions.current.cashInflows = (realtimeReadRevisions.current.cashInflows ?? 0) + 1;
    if (!user?.schoolId || !selectedYearId) return;
    const schoolId = user.schoolId;
    setData((current) => ({
      ...current,
      cashInflows: reconcileFinancialSnapshot(current.cashInflows ?? [], cashInflows, { schoolId, schoolYearId: selectedYearId }),
    }));
  }, [selectedYearId, user?.schoolId]);
  useRealtimeFinancialTransactions({
    enabled: user?.role === "school_admin" || user?.role === "cashier",
    schoolId: user?.schoolId ?? "",
    schoolYearId: realtimeYearId,
    onPayments: applyRealtimePayments,
    onExpenses: applyRealtimeExpenses,
    onCashInflows: applyRealtimeCashInflows,
    onError: handleFinancialRealtimeError,
  });
  const applyRealtimeSchoolRecords = useCallback((next: Partial<Pick<AppData, "students" | "parents" | "disciplineSanctions">>) => {
    for (const key of Object.keys(next) as Array<keyof typeof next>) realtimeReadRevisions.current[key] = (realtimeReadRevisions.current[key] ?? 0) + 1;
    setData((current) => ({ ...current, ...next }));
  }, []);
  // Élèves comptés « reçus » seulement sur une réponse confirmée par le serveur (pas une copie locale).
  const applyRealtimeStudentsReceipt = useCallback((receipt: RealtimeSchoolRecordsReceipt) => {
    if (receipt.serverConfirmed) markFinancialReceived(receipt.schoolId, receipt.schoolYearId, ["students"]);
  }, [markFinancialReceived]);
  const handleSchoolRecordsRealtimeError = useCallback((source: "students" | "parents" | "disciplineSanctions", error: Error) => {
    logRefreshError({ module: source, error });
    if (source !== "disciplineSanctions" && (user?.role === "school_admin" || user?.role === "cashier")) setRefreshError(refreshErrorMessage(error));
  }, [user?.role]);
  useRealtimeSchoolRecords({
    user,
    schoolId: user?.schoolId ?? "",
    schoolYearId: realtimeYearId,
    // L'écoute globale reste active sur l'onglet Élèves : la couper puis la
    // rouvrir retéléchargeait toutes les fiches à chaque sortie de l'onglet.
    includeStudents: true,
    onData: applyRealtimeSchoolRecords,
    onStudentsReceipt: applyRealtimeStudentsReceipt,
    onError: handleSchoolRecordsRealtimeError,
  });
  const applyRealtimeSchoolSettings = useCallback((incomingSchool: AppData["schools"][number]) => {
    setData((current) => ({
      ...current,
      schools: current.schools.some((item) => item.id === incomingSchool.id)
        ? current.schools.map((item) => (item.id === incomingSchool.id ? incomingSchool : item))
        : [...current.schools, incomingSchool],
    }));
    if (incomingSchool.status === "suspended") {
      suspendedSchoolRef.current = true;
      setSchoolSuspended(true);
    } else if (suspendedSchoolRef.current) {
      suspendedSchoolRef.current = false;
      setSchoolSuspended(false);
      setBootstrapRetry((value) => value + 1);
    }
  }, []);
  const handleRealtimeSchoolSettingsError = useCallback((error: Error) => {
    console.warn("Actualisation temps réel des paramètres école indisponible.", error);
  }, []);
  useRealtimeSchoolSettings({
    user,
    schoolId: user?.schoolId ?? "",
    onSchool: applyRealtimeSchoolSettings,
    onError: handleRealtimeSchoolSettingsError,
  });

  useEffect(() => {
    if (!user) {
      stopPaymentPushForegroundListener();
      return undefined;
    }
    void restorePaymentPushNotifications(user).catch((error) => {
      console.warn("Restauration des notifications push indisponible.", error);
    });
    return stopPaymentPushForegroundListener;
  }, [user]);

  useEffect(() => {
    void applyPlatformLogoAssets();
  }, []);

  useEffect(() => {
    if (!canUseFirestoreData()) return;
    let cancelled = false;
    loadPlatformSettings()
      .then((settings) => {
        if (cancelled || !settings) return;
        const officialLogoUrl = settings.loginLogoUrl ?? "";
        setPlatformLogoUrl(officialLogoUrl);
        setOfficialLogoUrl(officialLogoUrl);
      })
      .catch((error) => {
        console.warn("Logo officiel Acadéa indisponible.", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const showingLoginScreen = !user || route === "/login";
  useEffect(() => {
    if (!showingLoginScreen || !canUseFirestoreData()) return;
    setLoginImageUrl(readCachedLoginImage());
    setLoginImageBlurUrl(readCachedLoginImageBlur());
    let cancelled = false;
    loadLoginImage()
      .then((image) => {
        if (cancelled) return;
        writeCachedLoginImage(image.imageDataUrl);
        writeCachedLoginImageBlur(image.blurDataUrl ?? "");
        setLoginImageUrl(image.imageDataUrl);
        setLoginImageBlurUrl(image.blurDataUrl ?? "");
      })
      .catch(() => {
        // Serveur indisponible : l'écran garde l'image déjà affichée.
      });
    return () => {
      cancelled = true;
    };
  }, [showingLoginScreen]);

  const school = data.schools.find((item) => item.id === user?.schoolId);
  // Lot « répartition rapide » : « Répartition des frais » préparée dès la connexion (Administrateur, Caissier).
  usePrefetchAllocation(user, school?.id ? [school.id] : []);
  // Correction « Messages » : la liste des destinataires de l'Administrateur est préparée discrètement après la connexion.
  usePrefetchSchoolMessageRecipients(user, school?.id, selectedYearId);
  const schoolYears = useMemo(() => (school ? orderSchoolYears(data.schoolYears.filter((year) => year.schoolId === school.id), school.activeSchoolYearId) : []), [data.schoolYears, school]);
  const selectedYear = schoolYears.find((year) => year.id === selectedYearId);
  useEffect(() => {
    if (!user || !school || !selectedYear || dataLoading || offlineAccess || !offlineAccessEligible(user)
      || school.status !== "active" || selectedYear.status !== "active") return;
    let busy = false;
    const prepare = () => {
      if (busy || navigator.onLine === false) return;
      busy = true;
      void afterSessionCleanup(() => prepareOfflineContext(user, school, selectedYear)).catch(() => {
        /* The online portal remains usable if optional local preparation fails. */
      }).finally(() => { busy = false; });
    };
    prepare();
    window.addEventListener("online", prepare);
    return () => window.removeEventListener("online", prepare);
  }, [user, school, selectedYear, dataLoading, offlineAccess]);
  // « Élèves à placer » (12/12/2026) : Administrateur et Secrétaire de l'école, année active seulement.
  const studentsToPlace = useStudentsToPlace({
    enabled: Boolean(user && school && selectedYear?.status === "active" && (user.role === "school_admin" || user.role === "secretary") && user.schoolId === school.id && user.status !== "inactive" && user.active !== false),
    schoolId: school?.id ?? "",
    schoolYearId: selectedYear?.id ?? "",
    students: data.students,
  });
  useEffect(() => {
    const openMenu = () => setActiveTab("menu");
    window.addEventListener(MENU_OPEN_EVENT, openMenu);
    return () => window.removeEventListener(MENU_OPEN_EVENT, openMenu);
  }, []);
  const realtimeDashboardSchoolId = user && (user.role === "school_admin" || user.role === "cashier") ? school?.id ?? "" : "";
  const [realtimeDashboardUsers, setRealtimeDashboardUsers] = useState<AppUser[]>([]);
  useRealtimeSchoolUsers({ user, schoolId: realtimeDashboardSchoolId, onUsers: setRealtimeDashboardUsers });
  const applyCoordinatedYears = useCallback((years: SchoolYear[]) => {
    setData((previous) => ({ ...previous, schoolYears: years }));
  }, []);
  const yearGovernance = useCoordinatedSchoolYears(user, school, applyCoordinatedYears);
  const firestoreBootstrapIdentity = user ? `${user.id}:${user.role}:${user.schoolId ?? ""}` : "";
  const firestoreBootstrapUserRef = useRef(user);
  firestoreBootstrapUserRef.current = user;

  const navigate = useCallback((nextRoute: string) => {
    setNotificationsOpen(false);
    phoneBack.setAddress(nextRoute);
    setRoute(nextRoute);
  }, []);

  const authenticatedUserIdRef = useRef("");

  const applyAuthenticatedUser = useCallback((nextUser: AppUser | null) => {
    setAuthError((current) => !nextUser && current.includes(ARCHIVED_TEACHER_LOGIN_MARKER) ? current : "");
    setBootstrapError("");

    const transition = classifyAuthTransition(authenticatedUserIdRef.current, nextUser?.id);
    if (!nextUser) {
      // P4, lot 3 (correction 4) : fin de session automatique (session expirée, compte désactivé, profil introuvable)
      // => nettoyage central, SEULEMENT en ligne : hors ligne, la reprise hors ligne doit continuer à marcher.
      void cleanAfterSignedOut(decideSignedOutCleanup({
        previousUserId: authenticatedUserIdRef.current,
        online: typeof navigator === "undefined" ? undefined : navigator.onLine,
        logoutInProgress: logoutInProgressRef.current,
      }));
      suspendedSchoolRef.current = false;
      setSchoolSuspended(false);
      authenticatedUserIdRef.current = "";
      setUser(null);
      setSelectedYearId("");
      setActiveTab("dashboard");
      setDataLoading(false);
      setPlatformStats(null);
      setPlatformLoadError("");
      setData(loadInitialData());
      navigate("/login");
      return;
    }

    // A users/{uid} snapshot is a profile update, not a new authentication.
    // Keep the current route/year while propagating sectionIds immediately.
    if (transition === "same-account") {
      setUser(nextUser);
      return;
    }

    if (transition === "account-switch") {
      // P4, lot 3 (correction 5) : un autre compte s'est connecté dans un autre onglet. L'écran repart de zéro
      // (aucune donnée du compte précédent), les caches sont vidés et l'écran reste masqué jusqu'au chargement.
      schoolRefreshRef.current?.stop();
      yearRequestVersion.current += 1;
      secondaryRefreshVersion.current++;
      setSecondaryRefreshIssues({});
      setRefreshError("");
      setOfflineAccess(null);
      setPlatformStats(null);
      setPlatformLoadError("");
      setData(loadInitialData());
      void cleanAfterAccountSwitch();
    }

    authenticatedUserIdRef.current = nextUser.id;
    suspendedSchoolRef.current = false;
    setSchoolSuspended(false);
    setDataLoading(nextUser.role !== "super_admin");
    setUser(nextUser);
    setSelectedYearId("");
    setActiveTab("dashboard");
    navigate(getDefaultRoute(nextUser.role));
    markAuthStep("auth:redirect-complete");
    measureAuthStep("auth:firebase-to-redirect", "auth:firebase-complete", "auth:redirect-complete");
  }, [navigate]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    subscribeToFirebaseUser(
      (nextUser) => {
        if (cancelled) return;
        if (!nextUser && navigator.onLine === false) {
          void readOfflineAccessForCurrentDevice().then((ticket) => {
            if (cancelled) return;
            setAuthReady(true);
            if (ticket) {
              setUser(null);
              setData(loadInitialData());
              setOfflineAccess(ticket);
            } else applyAuthenticatedUser(null);
          }).catch(() => { if (!cancelled) { setAuthReady(true); applyAuthenticatedUser(null); } });
          return;
        }
        setOfflineAccess(null);
        setAuthReady(true);
        applyAuthenticatedUser(nextUser);
      },
      (error) => {
        if (cancelled) return;
        console.error("[Acadéa auth] Session Firebase invalide.", { code: firebaseErrorCode(error) });
        const offlineUid = auth?.currentUser?.uid;
        const networkFailure = navigator.onLine === false && (firebaseErrorCode(error) === "unavailable"
          || firebaseErrorCode(error) === "auth/network-request-failed"
          || (error instanceof Error && error.message.includes("session a expiré")));
        if (networkFailure && offlineUid) {
          void readOfflineAccess(offlineUid).then((ticket) => {
            if (cancelled) return;
            if (ticket) {
              setUser(null);
              setData(loadInitialData());
              setOfflineAccess(ticket);
              setAuthReady(true);
              return;
            }
            setAuthError("Accès hors connexion indisponible ou expiré. Reconnectez cet appareil à Internet.");
            setAuthReady(true);
            navigate("/login");
          }).catch(() => {
            if (!cancelled) { setAuthReady(true); navigate("/login"); }
          });
          return;
        }
        // P4, lot 3 (correction 4) : compte désactivé, profil introuvable ou droits retirés => nettoyage
        // central, seulement en ligne et pour une erreur définitive (jamais pour un souci de réseau).
        void cleanAfterSignedOut(decideSessionErrorCleanup({
          error,
          online: typeof navigator === "undefined" ? undefined : navigator.onLine,
          logoutInProgress: logoutInProgressRef.current,
        }));
        if (!logoutInProgressRef.current) {
          setAuthError(userFacingError(error, "Session invalide."));
        }
        setOfflineAccess(null);
        setUser(null);
        setSelectedYearId("");
        setActiveTab("dashboard");
        setPlatformStats(null);
        setData(loadInitialData());
        setAuthReady(true);
        navigate("/login");
      },
    )
      .then((nextUnsubscribe) => {
        unsubscribe = nextUnsubscribe;
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("[Acadéa auth] Firebase indisponible.", { code: firebaseErrorCode(error) });
        setAuthError(userFacingError(error, "Service Acadéa indisponible pour le moment."));
        setAuthReady(true);
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [applyAuthenticatedUser, navigate]);

  useEffect(() => {
    if (!offlineAccess) return;
    const remaining = Date.parse(offlineAccess.expiresAt) - Date.now();
    if (remaining <= 0) { setOfflineAccess(null); navigate("/login"); return; }
    const timeout = window.setTimeout(() => { setOfflineAccess(null); navigate("/login"); }, remaining);
    return () => window.clearTimeout(timeout);
  }, [offlineAccess, navigate]);

  useEffect(() => {
    const bootstrapUser = firestoreBootstrapUserRef.current;
    schoolRefreshRef.current?.stop();
    if (!bootstrapUser || !canUseFirestoreData()) return;

    let cancelled = false;
    const requestVersion = ++yearRequestVersion.current;

    void (async () => {
      if (bootstrapUser.role === "super_admin") {
        setPlatformStats(null);
        setPlatformLoadError("");
        const forcePlatformStats = platformStatsForceRef.current;
        platformStatsForceRef.current = false;
        void reloadPlatformStats(forcePlatformStats);
        try {
          const { data: firestoreData } = await loadSuperAdminInitialData(bootstrapUser.id, bootstrapUser);
          if (cancelled) return;
          setData(firestoreData);
        } catch (error) {
          if (cancelled || logoutInProgressRef.current) return;
          console.warn("Chargement des données indisponible.", error);
          setData({ ...loadInitialData(), users: [bootstrapUser] });
          setPlatformLoadError(loadErrorMessage(error, "platform-schools"));
          setAuthError(refreshErrorMessage(error));
        }
        return;
      }

      setDataLoading(true);
      setBootstrapError("");
      let bootstrapResolved = false;
      let secondaryVersion = secondaryRefreshVersion.current;
      try {
        const bootstrap = await loadFirestoreBootstrapData(bootstrapUser);
        if (!bootstrap || cancelled) {
          if (!cancelled && navigator.onLine === false) {
            const ticket = await readOfflineAccess(bootstrapUser.id).catch(() => null);
            if (!cancelled && ticket && ticket.schoolId === bootstrapUser.schoolId && ticket.role === bootstrapUser.role) {
              setUser(null); setData(loadInitialData()); setOfflineAccess(ticket); setBootstrapError("");
            }
          }
          return;
        }
        bootstrapResolved = true;
        const nextSchool = bootstrap.schools.find((item) => item.id === bootstrapUser.schoolId);
        const nextSchoolYears = nextSchool ? bootstrap.schoolYears.filter((year) => year.schoolId === nextSchool.id) : [];
        const nextYearId = resolveDefaultSchoolYear(nextSchool, nextSchoolYears)?.id ?? "";
        const nextYear = nextSchoolYears.find((item) => item.id === nextYearId);
        if (offlineAccessEligible(bootstrapUser) && nextSchool?.status === "active" && nextYear?.status === "active" && navigator.onLine !== false) {
          void getCurrentFirebaseIdToken().then(() => {
            if (cancelled || auth?.currentUser?.uid !== bootstrapUser.id) return;
            // P4, lot 3 : le billet du nouveau compte est écrit APRÈS le nettoyage du compte précédent.
            return prepareOfflineShell().then(() => afterSessionCleanup(() => rememberOfflineAccess({ userId: bootstrapUser.id, role: bootstrapUser.role,
              schoolId: nextSchool.id, schoolName: nextSchool.name,
              schoolYearId: nextYear.id, schoolYearName: nextYear.name })));
          }).catch(() => { /* An unavailable local store must not interrupt normal online access. */ });
        }
        secondaryVersion = ++secondaryRefreshVersion.current;
        setSecondaryRefreshIssues({});
        setRefreshError("");
        setData({ ...loadInitialData(), ...bootstrap });
        setSelectedYearId(nextYearId);
        setDataLoading(false);
        markAuthStep("auth:school-loaded");
        measureAuthStep("auth:redirect-to-shell", "auth:redirect-complete", "auth:school-loaded");

        if (bootstrapUser.role === "school_admin" || bootstrapUser.role === "cashier") {
          if (nextYearId) await startScopedSchoolRefresh(bootstrapUser, nextYearId);
          return;
        }

        const bootstrapSecondaryFailed = new Set<SecondarySchoolSection>();
        const firestoreData = await loadFirestoreData(bootstrapUser, nextYearId, bootstrap, {
          omitRealtimeManagedCollections: true,
          onSecondaryResult: (section, error) => {
            if (error) bootstrapSecondaryFailed.add(section);
            if (cancelled || requestVersion !== yearRequestVersion.current || secondaryVersion !== secondaryRefreshVersion.current) return;
            applySecondaryRefreshResult(section, error ? refreshErrorMessage(error) : "");
            if (error) logRefreshError({ module: section, error });
          },
        });
        if (!firestoreData || cancelled) return;
        if (requestVersion !== yearRequestVersion.current) return;
        const realtimeKeys = realtimeManagedCollections(bootstrapUser.role);
        setData((current) => {
          const merged = { ...current, ...firestoreData };
          realtimeKeys.forEach((key) => { merged[key] = current[key] as never; });
          const superseded = secondaryVersion !== secondaryRefreshVersion.current;
          if (superseded || bootstrapSecondaryFailed.has("messages")) merged.messages = current.messages;
          if (superseded || bootstrapSecondaryFailed.has("auditLogs")) merged.auditLogs = current.auditLogs;
          if (superseded || bootstrapSecondaryFailed.has("attendance")) {
            merged.attendance = current.attendance;
            merged.attendanceSettings = current.attendanceSettings;
          }
          return merged;
        });
        // Les collections suivies en direct (élèves de la Secrétaire) sont comptées à leur arrivée.
        markFinancialReceived(bootstrapUser.schoolId, nextYearId, FINANCIAL_KEYS.filter((key) => !realtimeKeys.includes(key)));
        if (secondaryVersion === secondaryRefreshVersion.current) setRefreshError("");
      } catch (error) {
        if (cancelled || logoutInProgressRef.current) return;
        if (requestVersion !== yearRequestVersion.current) return;
        if (error instanceof SchoolSuspendedError) {
          suspendedSchoolRef.current = true;
          setSchoolSuspended(true);
          return;
        }
        if (bootstrapResolved) {
          if (secondaryVersion !== secondaryRefreshVersion.current) return;
          logRefreshError({ module: "school-bootstrap", error });
          setRefreshError(refreshErrorMessage(error));
          return;
        }
        if (navigator.onLine === false) {
          const ticket = await readOfflineAccess(bootstrapUser.id).catch(() => null);
          if (!cancelled && ticket && ticket.schoolId === bootstrapUser.schoolId && ticket.role === bootstrapUser.role) {
            setUser(null); setData(loadInitialData()); setOfflineAccess(ticket); setBootstrapError("");
            return;
          }
        }
        console.warn("[Acadéa auth] Chargement initial Firestore indisponible sans invalidation de session.", {
          code: firebaseErrorCode(error),
          uid: bootstrapUser.id,
          role: bootstrapUser.role,
          schoolId: bootstrapUser.schoolId,
        });
        setBootstrapError(refreshErrorMessage(error));
      } finally {
        if (!cancelled && requestVersion === yearRequestVersion.current) setDataLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      setDataLoading(false);
    };
  }, [bootstrapRetry, firestoreBootstrapIdentity, applySecondaryRefreshResult, startScopedSchoolRefresh, reloadPlatformStats, markFinancialReceived]);

  useEffect(() => {
    if (!user) {
      renderedSessionRef.current = "";
      return;
    }
    const platformReady = route === "/platform" && validatePlatformAdmin(user);
    const schoolPortalReady = route !== "/login" && !dataLoading && Boolean(school) && (Boolean(selectedYear) || schoolYears.length === 0);
    if ((!platformReady && !schoolPortalReady) || renderedSessionRef.current === user.id) return;
    renderedSessionRef.current = user.id;
    markAuthStep("auth:guard-complete");
    markAuthStep("auth:dashboard-rendered");
    measureAuthStep("auth:firebase-to-dashboard", "auth:firebase-complete", "auth:dashboard-rendered");
    measureAuthStep("auth:login-total", "auth:login-start", "auth:dashboard-rendered");
  }, [dataLoading, route, school, schoolYears.length, selectedYear, user]);

  useEffect(() => {
    if (!user || !school || selectedYearId) return;
    setSelectedYearId(resolveDefaultSchoolYear(school, schoolYears)?.id ?? "");
  }, [school, schoolYears, selectedYearId, user]);

  function enterSchoolYear(yearId: string) {
    if (!user || !schoolYears.some((item) => item.id === yearId && item.schoolId === user.schoolId)) return;
    const requestVersion = ++yearRequestVersion.current;
    secondaryRefreshVersion.current++;
    setSecondaryRefreshIssues({});
    setRefreshError("");
    setSelectedYearId(yearId);
    setUser((currentUser) => (currentUser ? { ...currentUser, activeSchoolYearId: yearId } : currentUser));
    setData((prev) => {
      const updated = {
        ...prev,
        users: prev.users.map((item) => (item.id === user?.id ? { ...item, activeSchoolYearId: yearId } : item)),
      };
      return updated;
    });
    if (user && canUseFirestoreData()) {
      if (user.role === "school_admin" || user.role === "cashier") {
        void startScopedSchoolRefresh(user, yearId);
        return;
      }
      setDataLoading(true);
      loadFirestoreData(user, yearId)
        .then((firestoreData) => {
          if (!firestoreData) return;
          if (requestVersion !== yearRequestVersion.current) return;
          setData({
            ...firestoreData,
            users: firestoreData.users.map((item) => (item.id === user.id ? { ...item, activeSchoolYearId: yearId } : item)),
          });
          markFinancialReceived(user.schoolId, yearId, FINANCIAL_KEYS);
          setRefreshError("");
        })
        .catch((error) => {
          if (requestVersion !== yearRequestVersion.current) return;
          console.warn("Chargement des données indisponible pour cette année scolaire.", error);
          setRefreshError(refreshErrorMessage(error));
        })
        .finally(() => {
          if (requestVersion === yearRequestVersion.current) setDataLoading(false);
        });
    }
  }

  async function loginWithCredentials(email: string, password: string) {
    setAuthError("");
    await signIn(email, password);
    markAuthStep("auth:firebase-complete");
    measureAuthStep("auth:firebase-response", "auth:login-start", "auth:firebase-complete");
  }

  async function logout() {
    // P4, lot 1 : prévenir s'il reste des brouillons non envoyés (ils ne sont jamais supprimés ici).
    const leavingUserId = user?.id ?? offlineAccess?.userId ?? "";
    const unsentDrafts = leavingUserId ? await countUnsentOfflineOperations(leavingUserId).catch(() => 0) : 0;
    if (unsentDrafts > 0 && !(await confirmLogoutWithDrafts(unsentDrafts, leavingUserId))) return;
    const online = typeof navigator === "undefined" ? undefined : navigator.onLine;
    const reloadAfter = shouldReloadAfterLogout(online);
    if (reloadAfter) setLoggingOut(true);
    schoolRefreshRef.current?.stop();
    yearRequestVersion.current += 1;
    secondaryRefreshVersion.current++;
    setSecondaryRefreshIssues({});
    logoutInProgressRef.current = true;
    suspendedSchoolRef.current = false;
    setSchoolSuspended(false);
    setUser(null);
    setSelectedYearId("");
    setActiveTab("dashboard");
    setPlatformStats(null);
    setData(loadInitialData());
    setDataLoading(false);
    setAuthError("");
    setRefreshError("");
    setOfflineAccess(null);
    navigate("/login");
    try { await clearOfflineAccess(); }
    catch { setAuthError("Le nettoyage du stockage local a échoué. Effacez les données de ce site avant de partager l'appareil."); }
    let signedOut = false;
    try {
      await signOutUser();
      signedOut = true;
    } catch (error) {
      setAuthError(userFacingError(error, "Déconnexion impossible."));
    } finally {
      logoutInProgressRef.current = false;
    }
    // P4, lot 2 : nettoyage central de l'appareil (les brouillons non envoyés ne sont jamais touchés).
    await cleanDeviceAfterSession().catch(() => undefined);
    // En ligne : rechargement complet sur /login pour vider aussi la mémoire de Firestore et de l'onglet.
    // Retour du téléphone : les étapes de ce compte sont quittées avant le rechargement.
    if (signedOut && reloadAfter) await phoneBack.leaveSteps();
    if (signedOut && reloadAfter && typeof window !== "undefined") { window.location.replace("/login"); return; }
    setLoggingOut(false);
  }

  function updateData(next: Partial<AppData>, options: { persist?: boolean } = {}) {
    // Keep network effects outside React's replayable state updater.
    if (options.persist !== false) {
        const createIds: Partial<Record<keyof AppData, string[]>> = {};
        for (const key of Object.keys(next) as Array<keyof AppData>) {
          const items = next[key];
          const previous = data[key];
          if (Array.isArray(items) && Array.isArray(previous)) {
            const known = new Set((previous as Array<{ id: string }>).map((item) => item.id));
            createIds[key] = (items as Array<{ id: string }>).filter((item) => {
              const identity = `${key}/${item.id}`;
              if (!known.has(item.id)) unconfirmedCreations.current.add(identity);
              return unconfirmedCreations.current.has(identity);
            }).map((item) => item.id);
          }
        }
        // Seules les fiches modifiées sont écrites (champ par champ quand c'est sans risque).
        const previousData = previousWithConfirmedBase(data, next, unconfirmedBases.current);
        const identities = patchIdentities(next);
        const confirmedBefore = data;
        void trackPersistence(() => persistFirestorePatch(next, { createIds, throwOnError: true, previous: previousData })).then((confirmed) => {
          // Échec : garder la dernière version confirmée ; succès : l'oublier.
          if (confirmed) for (const identity of identities) unconfirmedBases.current.delete(identity);
          else rememberUnconfirmedBases(unconfirmedBases.current, confirmedBefore, next);
          if (confirmed) for (const [key, ids] of Object.entries(createIds)) {
            for (const id of ids) unconfirmedCreations.current.delete(`${key}/${id}`);
          }
        });
    }
    setData((prev) => ({ ...prev, ...next }));
  }

  const refreshCurrentYearData = useCallback(async () => {
    if (refreshInFlightRef.current || !user || !selectedYearId || !canUseFirestoreData()) return false;
    if (user.role === "school_admin" || user.role === "cashier") {
      await startScopedSchoolRefresh(user, selectedYearId);
      return true;
    }
    const requestVersion = yearRequestVersion.current;
    return runRefreshTask({ lock: refreshInFlightRef, setRefreshing: setIsRefreshing, retryOnError: retryableRefreshError, load: async () => {
      const secondaryVersion = ++secondaryRefreshVersion.current;
      const next = await loadFirestoreYearData(user, selectedYearId, (section, error) => {
        if (requestVersion !== yearRequestVersion.current || secondaryVersion !== secondaryRefreshVersion.current) return;
        applySecondaryRefreshResult(section, error ? refreshErrorMessage(error) : "");
        if (error) logRefreshError({ module: section, error });
      });
      if (!next) throw new Error("Actualisation des données indisponible.");
      return next;
    }, apply: (next) => { if (requestVersion !== yearRequestVersion.current) return; setData((previous) => ({ ...previous, ...next })); markFinancialReceived(user.schoolId, selectedYearId, FINANCIAL_KEYS.filter((key) => next[key] !== undefined)); setDataRefreshToken((value) => value + 1); setRefreshError(""); }, onError: (error) => {
      if (requestVersion !== yearRequestVersion.current) return;
      logRefreshError({ module: "school-portal", error });
      setRefreshError(refreshErrorMessage(error));
    } });
  }, [user, selectedYearId, applySecondaryRefreshResult, startScopedSchoolRefresh, markFinancialReceived]);

  const hasSchoolRefreshIssue = Boolean(refreshError || Object.keys(secondaryRefreshIssues).length);
  // Tant que paiements, frais et élèves de cette école et de cette année ne sont pas tous reçus :
  // attente à la place des montants (jamais 0,00 ni un solde) ; échec = message, repris par la flèche ↻ de l'en-tête.
  const currentFinancialScope = financialScope(user?.schoolId, selectedYearId);
  const financialPending = waitsForFinancialData(user?.role) && Boolean(currentFinancialScope) && !financialDataReady(financialReceipt, currentFinancialScope);
  // Flèche ↻ après un échec : seuls les groupes en échec sont relus (Administrateur, Caissier).
  const retryFailedData = useCallback(async () => {
    if (!user || !selectedYearId || (user.role !== "school_admin" && user.role !== "cashier")) return refreshCurrentYearData();
    if (refreshInFlightRef.current || !canUseFirestoreData()) return false;
    const failed: SchoolRefreshSection[] = [...(refreshError ? ["financial" as const] : []), ...(Object.keys(secondaryRefreshIssues) as SecondarySchoolSection[])];
    await startScopedSchoolRefresh(user, selectedYearId, failed.length ? failed : undefined);
    return true;
  }, [user, selectedYearId, refreshError, secondaryRefreshIssues, refreshCurrentYearData, startScopedSchoolRefresh]);
  const financialReadiness = useMemo<FinancialReadiness>(() => ({
    pending: financialPending,
    error: financialPending ? refreshError : "",
    retry: retryFailedData,
  }), [financialPending, refreshError, retryFailedData]);
  useEffect(() => {
    if (!hasSchoolRefreshIssue || (user?.role !== "school_admin" && user?.role !== "cashier")) return;
    // Revalidate on a genuine reconnect, without a polling loop or a write.
    const retry = () => { void refreshCurrentYearData(); };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [hasSchoolRefreshIssue, user?.role, refreshCurrentYearData]);

  // Bouton « Se reconnecter » d'un message d'erreur (session expirée) : même
  // chemin que « Déconnexion », puis écran de connexion.
  const reconnectRef = useRef(logout);
  useEffect(() => { reconnectRef.current = logout; });
  useEffect(() => {
    const onReconnect = () => { void reconnectRef.current(); };
    window.addEventListener(RECONNECT_EVENT, onReconnect);
    return () => window.removeEventListener(RECONNECT_EVENT, onReconnect);
  }, []);

  async function refreshDisciplineData() {
    if (refreshInFlightRef.current || !user || !selectedYearId || !canUseFirestoreData()) return;
    const requestVersion = yearRequestVersion.current;
    return runRefreshTask({ lock: refreshInFlightRef, setRefreshing: setIsRefreshing, retryOnError: retryableRefreshError, load: async () => {
      const next = await loadDisciplineYearData(user, selectedYearId);
      if (!next) throw new Error("Actualisation des données indisponible.");
      return next;
    }, apply: (next) => { if (requestVersion !== yearRequestVersion.current) return; setData((previous) => ({ ...previous, ...next })); setDataRefreshToken((value) => value + 1); setRefreshError(""); }, onError: (error) => {
      if (requestVersion !== yearRequestVersion.current) return;
      logRefreshError({ module: "discipline", error });
      setRefreshError(refreshErrorMessage(error));
    } });
  }

  async function refreshParentPortalData() {
    if (refreshInFlightRef.current || !user || !canUseFirestoreData()) return;
    return runRefreshTask({ lock: refreshInFlightRef, setRefreshing: setIsRefreshing, retryOnError: retryableRefreshError, load: async () => {
      const next = await loadParentPortalData(user);
      if (!next) throw new Error("Actualisation des données indisponible.");
      return next;
    }, apply: (next) => { setData((previous) => ({ ...previous, ...next })); setDataRefreshToken((value) => value + 1); setRefreshError(""); }, onError: (error) => {
      logRefreshError({ module: "parent", error });
      setRefreshError(refreshErrorMessage(error));
    } });
  }

  const focusedPushMessage = useMemo(() => {
    if (!user || !pendingPushMessageId || dataLoading) return undefined;
    const message = data.messages.find((item) => item.id === pendingPushMessageId);
    const sender = message ? data.users.find((item) => item.id === message.senderId) : undefined;
    return message && canOpenMessageDeepLink(user, message, sender) ? message : null;
  }, [data.messages, data.users, dataLoading, pendingPushMessageId, user]);
  const focusedOperationalNotification = useMemo(() => {
    if (!user || !pendingOperationalPush.id || dataLoading) return undefined;
    if (pendingOperationalPush.kind === "attendance") {
      const resource = data.attendance.find((item) => item.id === pendingOperationalPush.id);
      const notification = data.notifications.find((item) => item.attendanceId === pendingOperationalPush.id);
      const student = resource ? data.students.find((item) => item.id === resource.studentId) : undefined;
      return resource && notification && canOpenOperationalDeepLink(user, notification, resource, student) ? notification : null;
    }
    if (pendingOperationalPush.kind === "discipline") {
      const resource = data.disciplineSanctions.find((item) => item.id === pendingOperationalPush.id);
      const notification = data.notifications.find((item) => item.disciplineSanctionId === pendingOperationalPush.id && item.module === "discipline");
      const student = resource ? data.students.find((item) => item.id === resource.studentId) : undefined;
      return resource && notification && canOpenOperationalDeepLink(user, notification, resource, student) ? notification : null;
    }
    if (pendingOperationalPush.kind === "announcement") {
      const resource = data.valves.find((item) => item.id === pendingOperationalPush.id);
      const notification = data.notifications.find((item) => item.announcementId === pendingOperationalPush.id);
      return resource && notification && canOpenOperationalDeepLink(user, notification, resource) ? notification : null;
    }
    return null;
  }, [data.attendance, data.disciplineSanctions, data.notifications, data.students, data.valves, dataLoading, pendingOperationalPush, user]);

  useEffect(() => {
    if (!pendingPushMessageId || focusedPushMessage === undefined) return;
    phoneBack.setAddress("/dashboard");
    setRoute("/dashboard");
    if (focusedPushMessage === null) setPendingPushMessageId("");
  }, [focusedPushMessage, pendingPushMessageId]);
  useEffect(() => {
    if (!pendingOperationalPush.id || focusedOperationalNotification === undefined) return;
    phoneBack.setAddress("/dashboard");
    setRoute("/dashboard");
    if (focusedOperationalNotification === null) setPendingOperationalPush({ kind: "", id: "" });
  }, [focusedOperationalNotification, pendingOperationalPush.id]);

  const dismissPushMessage = useCallback(() => {
    setPendingPushMessageId("");
    phoneBack.setAddress("/dashboard");
    setRoute("/dashboard");
  }, []);
  const dismissOperationalPush = useCallback(() => {
    setPendingOperationalPush({ kind: "", id: "" });
    phoneBack.setAddress("/dashboard");
    setRoute("/dashboard");
  }, []);

  // Écran de chargement : la phrase dit ce qui va s'afficher, aussi pendant l'arrivée du code d'une page (main.tsx).
  publishLoadingPhrase(loadingPhrase({ route, role: user?.role, tab: activeTab, push: pendingPushMessageId ? "message" : pendingOperationalPush.id ? pendingOperationalPush.kind : "" }));

  if (!authReady) {
    // Esthétique, point 2 : même écran de chargement qu'avant le code (index.html), sans saut.
    return <main><AcadeaSplash /></main>;
  }

  if (loggingOut) {
    // P4, lot 2 : écran neutre pendant la déconnexion et le nettoyage (au plus quelques secondes), puis page rechargée.
    return (
      <main className="grid min-h-screen place-items-center bg-[#F5F7FB] px-4 text-center">
        <div>
          <PlatformLogoSlot logoUrl={platformLogoUrl} compact />
          <StatusLoading label="Déconnexion en cours…" className="justify-center font-semibold text-ink" />
        </div>
      </main>
    );
  }

  if (offlineAccess) {
    return <OfflineAccessScreen access={offlineAccess} onLogout={() => { void logout(); }} />;
  }

  if (!user || route === "/login") {
    return <LoginScreen onLogin={loginWithCredentials} onDismissError={() => setAuthError("")} initialError={authError} platformLogoUrl={platformLogoUrl} loginImageUrl={loginImageUrl} loginImageBlurUrl={loginImageBlurUrl} />;
  }

  if (schoolSuspended || school?.status === "suspended") {
    return <SuspendedSchool logoUrl={platformLogoUrl} onLogout={logout} />;
  }

  if (route === "/platform") {
    if (!validatePlatformAdmin(user)) {
      return <AccessDenied onLogout={logout} />;
    }

    return (
      <PlatformModule
        user={user}
        data={data}
        updateData={updateData}
        platformStats={platformStats}
        onSchoolsChanged={() => void reloadPlatformStats()}
        platformLoadError={platformLoadError}
        platformLogoUrl={platformLogoUrl}
        onPlatformLogoSaved={setPlatformLogoUrl}
        onLogout={logout}
        onRefresh={() => { platformStatsForceRef.current = true; setBootstrapRetry((value) => value + 1); }}
        showInstallButton={showInstallPwaButton}
        onInstallPwa={installPwa}
        billingControls={billingControls}
        uid={uid}
        schoolLevelChoices={schoolLevelChoices}
        defaultSchoolOptions={defaultSchoolOptions}
        getPlatformSchoolStats={getPlatformSchoolStats}
        applyPlatformLogoAssets={applyPlatformLogoAssets}
        EnvironmentBanner={EnvironmentBanner}
        InstallPwaNavButton={InstallPwaNavButton}
        showStagingBanner={showStagingBanner}
        roleLabels={roleLabels}
        schoolTabLabel={schoolTabLabel}
      />
    );
  }

  if (route === "/coordination") {
    if (!validateCoordinator(user)) return <AccessDenied onLogout={logout} />;
    return <CoordinationPortal user={user} onLogout={logout} />;
  }

  if (dataLoading) {
    return <main><AcadeaSplash /></main>;
  }

  if (bootstrapError) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#F5F7FB] px-4 text-center">
        <div className="w-full max-w-lg rounded border border-orange-200 bg-white p-6 shadow-sm">
          <PlatformLogoSlot logoUrl={platformLogoUrl} compact />
          <h1>Votre session reste active</h1>
          <Notice tone="error" role="alert" className="mt-2">Les données de votre établissement n’ont pas pu être chargées. Réessayez sans vous reconnecter.</Notice>
          <ButtonBar className="mt-5 grid gap-2 sm:grid-cols-2">
            <button type="button" className="secondary-button justify-center" onClick={logout}>Déconnexion</button>
            <button type="button" className="primary-button justify-center" onClick={() => setBootstrapRetry((value) => value + 1)}>Réessayer</button>
          </ButtonBar>
        </div>
      </main>
    );
  }

  if ((!validateSchoolStaff(user) && !validateParent(user) && !validateDisciplineDirector(user) && !validateStudyDirector(user) && !validateSecretary(user) && !validateTeacher(user) && !validateAdvisor(user)) || !school) {
    return <AccessDenied onLogout={logout} />;
  }

  // 13/12/2026 (décision de Pacifique) : un ancien compte d'un rôle à sections sans aucune section ne voit rien.
  if (noSectionAssigned(user)) {
    return <AccessDenied onLogout={logout} title="Aucune section" message={NO_SECTION_ASSIGNED_MESSAGE} />;
  }

  if (!selectedYear) {
    return (
      <YearScreen
        user={user}
        years={schoolYears}
        activeYearId={school.activeSchoolYearId}
        governance={yearGovernance}
        onSelect={enterSchoolYear}
        onLogout={logout}
        onCreate={(year) => setData((prev) => ({ ...prev, schoolYears: [...prev.schoolYears, year] }))}
        createId={uid}
        currency={resolveSchoolCurrency(school)}
      />
    );
  }

  // Mêmes objets tant que le contenu ne change pas : les écrans (Dashboard…)
  // ne recalculent ni ne réinterrogent le serveur pour un simple rafraîchissement.
  const currentSchool = lastCurrentSchool = reuseShallow(schoolWithYearCurrency(school, selectedYear), lastCurrentSchool);
  const currentYear = selectedYear;
  const yearData = lastYearData = reuseUnchanged(scopeData(data, currentSchool.id, currentYear.id, user), lastYearData);
  const studentDetailMatch = route.match(/^\/admin\/eleves\/(.+)$/);
  const secretaryStudentDetailMatch = route.match(/^\/secretariat\/eleves\/(.+)$/);
  const biometricRoute = route === "/admin/empreintes" ? "fingerprints" : route === "/admin/cartes" ? "cards" : null;
  const biometricParentRoute = route === "/admin/empreintes-cartes";
  const secretaryBiometricView = route === "/secretariat/empreintes" ? "fingerprints" : route === "/secretariat/cartes" ? "cards" : route === "/secretariat/empreintes-cartes" ? "menu" : undefined;
  const standaloneAdminRoute = Boolean(studentDetailMatch) || route === "/admin/rapport-financier";
  const unreadNotifications = yearData.notifications.filter((notification) => !notification.read).length;

  if ((route === "/studies" && !validateStudyDirector(user)) || (validateStudyDirector(user) && route !== "/studies")) {
    return <AccessDenied onLogout={logout} />;
  }

  if ((route === "/teacher" && !validateTeacher(user)) || (validateTeacher(user) && route !== "/teacher")) {
    return <AccessDenied onLogout={logout} />;
  }

  // Lots 10 et 11 : un conseiller n'entre que dans son propre module.
  if ((route === ADVISOR_ROUTE && !validateAdvisor(user)) || (validateAdvisor(user) && route !== ADVISOR_ROUTE)) {
    return <AccessDenied onLogout={logout} />;
  }

  if ((biometricRoute || biometricParentRoute) && user.role !== "school_admin") {
    return <AccessDenied onLogout={logout} />;
  }

  function markNotificationsRead(notificationId?: string) {
    if (!user || currentYear.status !== "active") return;
    updateData(
      {
        notifications: data.notifications.map((notification) =>
          notification.schoolId === currentSchool.id &&
          notification.schoolYearId === currentYear.id &&
          (notificationId ? notification.id === notificationId : true)
            ? { ...notification, read: true }
            : notification,
        ),
      },
      { persist: false },
    );
    void markNotificationsReadTargeted(user, currentSchool.id, currentYear.id, notificationId).catch((error) => {
      console.warn("Marquage ciblé des notifications impossible.", error);
    });
  }

  function openNotifications() {
    if (notificationsOpen) {
      closeNotifications();
      return;
    }
    setNotificationsOpen(true);
  }

  function closeNotifications() {
    setNotificationsOpen(false);
    markNotificationsRead();
  }

  function openParentFormFromDirectory(parentId?: string) {
    setParentFormRequest({ parentId, requestId: Date.now() });
  }

  if (validateStudyDirector(user)) {
    return <StudyDirectorPortal
      user={user}
      school={currentSchool}
      year={currentYear}
      appData={data}
      refreshToken={dataRefreshToken}
      updateData={updateData}
      createId={uid}
      formatArchiveDate={formatArchiveDate}
      onLogout={logout}
      renderEnvironmentBanner={() => <EnvironmentBanner />}
      renderHeader={({ isRefreshing: studyRefreshing, refreshError: studyRefreshError, retryFailed, onOpenAvailabilityRequests }) => <Header user={user} data={data} yearData={yearData} school={currentSchool} year={currentYear} unreadNotifications={yearData.notifications.filter((item) => !item.read && item.recipientUserId === user.id).length} notificationsOpen={notificationsOpen} isRefreshing={studyRefreshing} refreshError={studyRefreshError} onRefresh={refreshCurrentYearData} onRetryFailed={retryFailed} onToggleNotifications={openNotifications} onCloseNotifications={closeNotifications} onOpenAvailabilityRequests={onOpenAvailabilityRequests} onRealtimeNotifications={(items) => setData((current) => ({ ...current, notifications: items }))} onRealtimeMessages={(items) => setData((current) => ({ ...current, messages: items }))} roleLabels={roleLabels} messagingEnabled />}
    />;
  }

  if (validateAdvisor(user)) {
    const AdvisorPortal = user.role === "orientation_advisor" ? OrientationAdvisorPortal : PedagogicalAdvisorPortal;
    return <AdvisorPortal
      user={user}
      school={currentSchool}
      year={currentYear}
      appData={data}
      updateData={updateData}
      createId={uid}
      onLogout={logout}
      renderEnvironmentBanner={() => <EnvironmentBanner />}
      renderHeader={() => <Header user={user} data={data} yearData={yearData} school={currentSchool} year={currentYear} unreadNotifications={yearData.notifications.filter((item) => !item.read && item.recipientUserId === user.id).length} notificationsOpen={notificationsOpen} isRefreshing={isRefreshing} refreshError={refreshError} onRefresh={refreshCurrentYearData} onToggleNotifications={openNotifications} onCloseNotifications={closeNotifications} onRealtimeNotifications={(items) => setData((current) => ({ ...current, notifications: items }))} onRealtimeMessages={(items) => setData((current) => ({ ...current, messages: items }))} roleLabels={roleLabels} messagingEnabled={true} />}
    />;
  }

  if (validateTeacher(user)) {
    return <TeacherPortal
      user={user}
      school={currentSchool}
      year={currentYear}
      appData={data}
      refreshToken={dataRefreshToken}
      onLogout={logout}
      renderEnvironmentBanner={() => <EnvironmentBanner />}
      renderHeader={({ isRefreshing: teacherRefreshing, refreshError: teacherRefreshError, retryFailed, onOpenAvailabilityRequests, onOpenSchedule, onOpenClassVisit }) => <Header onOpenClassVisit={onOpenClassVisit} user={user} data={data} yearData={yearData} school={currentSchool} year={currentYear} unreadNotifications={yearData.notifications.filter((item) => !item.read && item.recipientUserId === user.id).length} notificationsOpen={notificationsOpen} isRefreshing={isRefreshing || teacherRefreshing} refreshError={refreshError || teacherRefreshError} onRefresh={refreshCurrentYearData} onRetryFailed={teacherRefreshError ? retryFailed : undefined} onToggleNotifications={openNotifications} onCloseNotifications={closeNotifications} onOpenAvailabilityRequests={onOpenAvailabilityRequests} onOpenSchedule={onOpenSchedule} onRealtimeNotifications={(items) => setData((current) => ({ ...current, notifications: items }))} onRealtimeMessages={(items) => setData((current) => ({ ...current, messages: items }))} roleLabels={roleLabels} messagingEnabled />}
    />;
  }

  if (validateParent(user)) {
    return (
      <ParentPortal
        user={user}
        data={data}
        yearData={yearData}
        school={currentSchool}
        year={selectedYear}
        updateData={updateData}
        onLogout={logout}
        renderEnvironmentBanner={() => <EnvironmentBanner />}
        renderHeader={({ unreadNotifications, notificationsOpen, onToggleNotifications, onCloseNotifications, onRealtimeNotifications, onRealtimeMessages, onOpenPublishedGrades, onOpenStudentAbsences }) => (
          <Header
            user={user}
            data={data}
            yearData={yearData}
            school={currentSchool}
            year={selectedYear}
            unreadNotifications={unreadNotifications}
            notificationsOpen={Boolean(focusedPushMessage || focusedOperationalNotification) || notificationsOpen}
            isRefreshing={isRefreshing}
            refreshError={refreshError}
            onRefresh={refreshParentPortalData}
            onToggleNotifications={onToggleNotifications}
            onCloseNotifications={() => {
              onCloseNotifications();
              dismissPushMessage();
              dismissOperationalPush();
            }}
            onRealtimeNotifications={onRealtimeNotifications}
            onRealtimeMessages={onRealtimeMessages}
            onOpenPublishedGrades={onOpenPublishedGrades}
            onOpenStudentAbsences={onOpenStudentAbsences}
            roleLabels={roleLabels}
            focusedMessageId={focusedPushMessage?.id}
          />
        )}
        renderBottomNavigation={(activeTab, onTab) => (
          <ParentBottomNavigation activeTab={activeTab} showInstallButton={showInstallPwaButton} onInstallPwa={installPwa} onTab={onTab} />
        )}
        renderActivityHistory={() => <ActivityHistoryContent user={user} data={data} yearData={yearData} role="parent" />}
        createId={uid}
        maxValveDocumentBytes={MAX_VALVE_DOCUMENT_BYTES}
        childrenUnconfirmed={isRefreshing || Boolean(refreshError)}
        paymentsLoading={isRefreshing}
      />
    );
  }

  if (validateDisciplineDirector(user)) {
    return (
      <DisciplinePortal
        user={user}
        data={data}
        yearData={yearData}
        school={currentSchool}
        year={selectedYear}
        updateData={updateData}
        onRefresh={refreshDisciplineData}
        isRefreshing={isRefreshing}
        refreshError={refreshError}
        onLogout={logout}
        showInstallButton={showInstallPwaButton}
        onInstallPwa={installPwa}
        EnvironmentBannerComponent={EnvironmentBanner}
        renderHeader={(props) => (
          <Header
            {...props}
            notificationsOpen={Boolean(focusedPushMessage || focusedOperationalNotification) || props.notificationsOpen}
            onCloseNotifications={() => {
              props.onCloseNotifications?.();
              dismissPushMessage();
              dismissOperationalPush();
            }}
            focusedMessageId={focusedPushMessage?.id}
            roleLabels={roleLabels}
          />
        )}
        DisciplineBottomNavigationComponent={DisciplineBottomNavigation}
        // Correction « Messages » : composant stable (une fonction recréée à chaque rendu faisait remonter tout l'écran).
        MessagesModuleComponent={MessagesModule}
        createId={uid}
        selectAttendanceSettingsForYear={selectAttendanceSettingsForYear}
        startWithArrivalTime={pendingOperationalPush.kind === "arrival-time"}
        onArrivalTimeOpened={dismissOperationalPush}
        maxValveDocumentBytes={MAX_VALVE_DOCUMENT_BYTES}
        renderPublishedTimetable={() => <PublishedTimetableDrawerEntry user={user} school={currentSchool} year={selectedYear} />}
      />
    );
  }

  if (validateSecretary(user)) {
    return (
      <FinancialReadinessProvider value={financialReadiness}><SecretaryPortal
        user={user}
        initialTab={secretaryBiometricView ? "menu" : "students"}
        onActiveTabChange={setSecretaryActiveTab}
        renderHeader={() => (
          <>
            <EnvironmentBanner />
            <Header
              user={user}
              data={data}
              yearData={yearData}
              school={school}
              year={selectedYear}
              unreadNotifications={unreadNotifications}
              notificationsOpen={notificationsOpen}
              isRefreshing={isRefreshing}
              refreshError={refreshError}
              onRefresh={refreshCurrentYearData}
              onRetryFailed={retryFailedData}
              onToggleNotifications={openNotifications}
              onCloseNotifications={closeNotifications}
              onRealtimeNotifications={(notifications) => {
                if (notifications.length > 0) updateData({ notifications: mergeNotificationsById(data.notifications, notifications) }, { persist: false });
              }}
              onRealtimeMessages={(messages) => {
                if (messages.length > 0) updateData({ messages: mergeMessagesById(data.messages, messages) }, { persist: false });
              }}
              roleLabels={roleLabels}
            />
          </>
        )}
        renderBottomNavigation={(tab, onTab) => (
          <SecretaryBottomNavigation activeTab={tab} showInstallButton={showInstallPwaButton} onInstallPwa={installPwa} onTab={onTab} />
        )}
        renderCorrespondence={() => <NestedScreen><SecretaryCorrespondenceModule user={user} users={data.users} school={school} year={selectedYear} people={yearData} /></NestedScreen>}
        renderReports={() => <NestedScreen><SecretaryReportsModule user={user} school={school} year={selectedYear} people={yearData} /></NestedScreen>}
        renderMessages={() => (
          <NestedScreen><MessagesModule
            user={user}
            data={data}
            yearData={yearData}
            school={school}
            year={selectedYear}
            updateData={updateData}
            createId={uid}
            canAttachFiles
          /></NestedScreen>
        )}
        renderMenu={() => <div className="grid gap-6"><NestedScreen><SecretaryMenuModule user={user} data={data} yearData={yearData} school={school} year={selectedYear} onYearChange={enterSchoolYear} updateData={updateData} createId={uid} onLogout={logout} valvesUploadsEnabled={billingControls.controls.valvesUploadsEnabled} maxValveDocumentBytes={MAX_VALVE_DOCUMENT_BYTES} initialBiometricView={secretaryBiometricView} onBiometricViewChange={(view) => navigate(view === "fingerprints" ? "/secretariat/empreintes" : view === "cards" ? "/secretariat/cartes" : view === "menu" ? "/secretariat/empreintes-cartes" : "/dashboard")} renderPublishedTimetable={() => <PublishedTimetableDrawerEntry user={user} school={school} year={selectedYear} />} renderStaffChildren={() => <StaffChildrenEntry school={school} menu="secretary" />} studentsToPlaceTool={studentsToPlace.enabled ? { count: studentsToPlace.count, render: (trigger) => <StudentsToPlaceEntry school={currentSchool} schoolYearId={selectedYear.id} placement={studentsToPlace} trigger={trigger} /> } : undefined} studentsImportTool={studentsToPlace.enabled ? { render: (trigger) => <ImportStudentsEntry school={currentSchool} year={selectedYear} userName={user.name || user.email || ""} students={data.students} placement={studentsToPlace} uid={uid} updateData={updateData} trigger={trigger} /> } : undefined} /></NestedScreen><PushNotificationSettings user={user} /></div>}
        renderStudents={() => secretaryStudentDetailMatch ? (
          <StudentDetailPage
            studentId={secretaryStudentDetailMatch[1]}
            user={user}
            data={data}
            yearData={yearData}
            year={selectedYear}
            school={school}
            updateData={updateData}
            onBack={() => navigate("/dashboard")}
            createId={uid}
            formatArchiveDate={formatArchiveDate}
            canLinkParent
            financialLoading={financialReadiness.pending && !financialReadiness.error}
            financialError={financialReadiness.error}
            onFinancialRetry={financialReadiness.retry}
          />
        ) : (<>
          {/* Le Secrétaire n'a pas d'Accueil : le rappel est en tête de son premier écran, « Élèves ». */}
          <YearPassageCardEntry user={user} data={data} school={currentSchool} year={selectedYear} updateData={updateData} />
          {studentsToPlace.enabled && <StudentsToPlaceReminder count={studentsToPlace.count} onOpen={() => requestMenuFamily("personnes")} />}
          <StudentsModule
            user={user}
            data={data}
            yearData={yearData}
            school={school}
            year={selectedYear}
            updateData={updateData}
            onOpenStudent={(studentId) => navigate(`/secretariat/eleves/${studentId}`)}
            uid={uid}
            formatArchiveDate={formatArchiveDate}
            capabilities={{
              canCreate: true,
              canEdit: true,
              canArchive: false,
              canReactivate: false,
              canCreateParent: true,
              canManageOptions: true,
            }}
          />
        </>)}
      /></FinancialReadinessProvider>
    );
  }

  return (
    <FinancialReadinessProvider value={financialReadiness}><div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">
      <EnvironmentBanner />
      <Header
        user={user}
        data={data}
        yearData={yearData}
        school={currentSchool}
        year={selectedYear}
        unreadNotifications={unreadNotifications}
        notificationsOpen={Boolean(focusedPushMessage || focusedOperationalNotification) || notificationsOpen}
        isRefreshing={isRefreshing}
        refreshError={activeTab === "messages" || activeTab === "menu" && route !== "/admin/rapport-financier" ? "" : refreshError}
        onRefresh={refreshCurrentYearData}
        onRetryFailed={retryFailedData}
        onToggleNotifications={openNotifications}
        onCloseNotifications={() => {
          closeNotifications();
          dismissPushMessage();
          dismissOperationalPush();
        }}
        onRealtimeNotifications={(notifications) => {
          if (notifications.length === 0) return;
          updateData({ notifications: mergeNotificationsById(data.notifications, notifications) }, { persist: false });
        }}
        onRealtimeMessages={(messages) => {
          if (messages.length === 0) return;
          updateData({ messages: mergeMessagesById(data.messages, messages) }, { persist: false });
        }}
        roleLabels={roleLabels}
        focusedMessageId={focusedPushMessage?.id}
        onOpenDepartures={user.role === "school_admin" ? () => { if (route !== "/dashboard") navigate("/dashboard"); requestStaffAttendanceSheet(); } : undefined}
      />

      <main className={`w-full min-w-0 flex-1 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8 ${user.role === "school_admin" ? "acadea-mobile-tables" : ""}`}>
        {/* Contrôle, Parents, Message : premier chargement sur place, l'en-tête, la barre et les données restent. */}
        <NestedScreen>
        {studentDetailMatch ? (
          <StudentDetailPage
            studentId={studentDetailMatch[1]}
            user={user}
            data={data}
            yearData={yearData}
            year={selectedYear}
            school={currentSchool}
            updateData={updateData}
            onBack={() => {
              setActiveTab("students");
              navigate("/dashboard");
            }}
            createId={uid}
            formatArchiveDate={formatArchiveDate}
            financialLoading={financialReadiness.pending && !financialReadiness.error}
            financialError={financialReadiness.error}
            onFinancialRetry={financialReadiness.retry}
          />
        ) : route === "/admin/rapport-financier" ? (
          <FinancialGate readiness={financialReadiness}><FinancialReportPage
            yearData={yearData}
            school={currentSchool}
            year={selectedYear}
            refreshing={financialRefreshing}
            refreshError={refreshError}
            onBack={() => {
              setActiveTab("menu");
              navigate("/dashboard");
            }}
          /></FinancialGate>
        ) : activeTab === "dashboard" && <>{user.role === "school_admin" && <YearPassageCardEntry user={user} data={data} school={currentSchool} year={selectedYear} updateData={updateData} />}{studentsToPlace.enabled && user.role === "school_admin" && <StudentsToPlaceReminder count={studentsToPlace.count} onOpen={() => requestMenuFamily("personnes")} />}<FinancialGate readiness={financialReadiness}><Dashboard data={{ ...yearData, users: realtimeDashboardUsers.length > 0 ? realtimeDashboardUsers : yearData.users }} school={currentSchool} year={selectedYear} refreshing={financialRefreshing} refreshError={refreshError} /></FinancialGate></>}
        {!standaloneAdminRoute && activeTab === "students" && (
          <StudentsModule
            user={user}
            data={data}
            yearData={yearData}
            school={school}
            year={selectedYear}
            updateData={updateData}
            onOpenStudent={(studentId) => navigate(`/admin/eleves/${studentId}`)}
            uid={uid}
            formatArchiveDate={formatArchiveDate}
          />
        )}
        {!standaloneAdminRoute && activeTab === "parents" && (
          <ParentsModule
            data={data}
            yearData={yearData}
            school={currentSchool}
            year={selectedYear}
            updateData={updateData}
            createId={uid}
          />
        )}
        {!standaloneAdminRoute && activeTab === "control" && (
          <FinancialGate readiness={financialReadiness}><ControlModule
            user={user}
            data={data}
            yearData={yearData}
            school={currentSchool}
            year={selectedYear}
            refreshing={financialRefreshing}
            refreshError={refreshError}
            updateData={updateData}
            createId={uid}
          /></FinancialGate>
        )}
        {!standaloneAdminRoute && activeTab === "reports" && (
          <FinancialGate readiness={financialReadiness}><ReportsModule yearData={yearData} school={currentSchool} year={selectedYear} refreshing={financialRefreshing} refreshError={refreshError} /></FinancialGate>
        )}
        {!standaloneAdminRoute && activeTab === "messages" && (
          <>
            <ErrorNotice className="mb-3" error={secondaryRefreshIssues.messages} onRetry={retryFailedData} load="Les messages n'ont pas pu être chargés" />
            <MessagesModule user={user} data={data} yearData={yearData} school={school} year={selectedYear} updateData={updateData} createId={uid} />
          </>
        )}
        {!standaloneAdminRoute && activeTab === "children" && user.role === "cashier" && <StaffChildrenContent school={school} />}
        {!standaloneAdminRoute && activeTab === "menu" && (
          <div className="grid gap-6">
            <PushNotificationSettings user={user} />
            <ErrorNotice error={secondaryRefreshIssues.valves} onRetry={retryFailedData} load="Les valves n'ont pas pu être chargées" />
            <ErrorNotice error={secondaryRefreshIssues.attendance} onRetry={retryFailedData} load="Les présences n'ont pas pu être chargées" />
            {/* Administrateur et Caissier : « Horaire publié » est dans la famille « École et organisation » du Menu. */}{canReadPublishedTimetable(user) && user.role !== "school_admin" && user.role !== "cashier" && <PublishedTimetableDrawerEntry user={user} school={school} year={selectedYear} />}<MenuModule
            user={user}
            data={data}
            yearData={yearData}
            school={school}
            years={schoolYears}
            selectedYear={selectedYear}
            onYearChange={enterSchoolYear}
            updateData={updateData}
            onLogout={logout}
            valvesUploadsEnabled={billingControls.controls.valvesUploadsEnabled}
            renderStaffChildren={() => <>{user.role === "school_admin" && <StaffChildrenEntry school={school} menu="admin" />}</>}
            onCreateParentFromDirectory={() => openParentFormFromDirectory()}
            onEditParentFromDirectory={(parent) => openParentFormFromDirectory(parent.id)}
            createId={uid}
            nextSchoolYearDefaults={nextSchoolYearDefaults}
            schoolEducationLevelChoices={schoolEducationLevelChoices}
            feeTargetHasOption={feeTargetHasOption}
            formatFeeTargetLabel={formatFeeTargetLabel}
            renderFinancialReport={() => <ReportsModule yearData={yearData} school={currentSchool} year={selectedYear} refreshing={financialRefreshing} refreshError={refreshError} />}
            renderActivityHistory={(role) => <ActivityHistoryContent user={user} data={data} yearData={yearData} role={role} schoolYearId={selectedYear.id} loading={isRefreshing} error={secondaryRefreshIssues.auditLogs ?? refreshError} onRetry={retryFailedData} />}
            maxValveDocumentBytes={MAX_VALVE_DOCUMENT_BYTES}
            onOpenBiometrics={(mode) => navigate(mode === "fingerprints" ? "/admin/empreintes" : "/admin/cartes")}
            initialBiometricsOpen={biometricParentRoute}
            studentsToPlaceTool={studentsToPlace.enabled && user.role === "school_admin" ? { count: studentsToPlace.count, render: (trigger) => <StudentsToPlaceEntry school={currentSchool} schoolYearId={selectedYear.id} placement={studentsToPlace} trigger={trigger} /> } : undefined}
            studentsImportTool={studentsToPlace.enabled && user.role === "school_admin" ? { render: (trigger) => <ImportStudentsEntry school={currentSchool} year={selectedYear} userName={user.name || user.email || ""} students={data.students} placement={studentsToPlace} uid={uid} updateData={updateData} trigger={trigger} /> } : undefined}
          /></div>
        )}
        </NestedScreen>
      </main>
      {biometricRoute && (
        <AdminDrawer
          title={biometricRoute === "fingerprints" ? "Empreintes" : "Cartes"}
          onClose={() => navigate("/admin/empreintes-cartes")}
          closeLabel={biometricRoute === "fingerprints" ? "Fermer le drawer Empreintes" : "Fermer le drawer Cartes"}
        >
          <BiometricStudentsPage
            mode={biometricRoute}
            school={currentSchool}
            schoolYearId={selectedYear.id}
            students={yearData.students}
            loading={isRefreshing}
            error={refreshError}
            onBack={() => navigate("/admin/empreintes-cartes")}
          />
        </AdminDrawer>
      )}
      {parentFormRequest && (
        <AdminDrawer
          title={parentFormRequest.parentId ? "Modifier le parent" : "Créer un parent"}
          onClose={() => setParentFormRequest(null)}
          closeLabel="Fermer le formulaire parent"
        >
          <ParentFormEditor
            data={data}
            yearData={yearData}
            school={currentSchool}
            year={selectedYear}
            updateData={updateData}
            initialParentId={parentFormRequest.parentId}
            requestId={parentFormRequest.requestId}
            createId={uid}
          />
        </AdminDrawer>
      )}
      <BottomNavigation
        user={user}
        activeTab={activeTab}
        showInstallButton={showInstallPwaButton}
        onInstallPwa={installPwa}
        onTab={(tab) => {
          closeNotifications();
          setActiveTab(tab);
          navigate("/dashboard");
        }}
      />
    </div></FinancialReadinessProvider>
  );
}

let lastYearData: ReturnType<typeof scopeData> | undefined;
let lastCurrentSchool: School | undefined;

function scopeData(data: AppData, schoolId: string, schoolYearId: string, user: AppUser) {
  const tenantStudents =
    user.role === "parent"
      ? data.students.filter((student) => student.parentId === user.parentId && student.schoolId === schoolId && student.schoolYearId === schoolYearId)
      : data.students.filter((student) => student.schoolId === schoolId && student.schoolYearId === schoolYearId);
  const students = user.role === "discipline_director"
    ? filterByAllowedSections(user, tenantStudents, getStudentSection)
    : tenantStudents;
  const studentIds = students.map((student) => student.id);
  const parentIds = new Set(students.map((student) => student.parentId).filter(Boolean));
  const canShowSchoolNotification = (notification: AppNotification) => {
    if (notification.parentId || notification.recipientRole !== "school") return !notification.parentId || notification.recipientRole === "school";
    if (notification.schoolRecipient) {
      if (user.role === "school_admin") return notification.schoolRecipient === "admin" || notification.schoolRecipient === "both";
      if (user.role === "cashier") return notification.schoolRecipient === "cashier" || notification.schoolRecipient === "both";
      if (user.role === "discipline_director") return notification.schoolRecipient === "discipline";
    }
    if (!notification.messageId) return true;
    const linkedMessage = data.messages.find((message) => message.id === notification.messageId);
    if (!linkedMessage?.schoolRecipient) return true;
    if (user.role === "school_admin") return linkedMessage.schoolRecipient === "admin" || linkedMessage.schoolRecipient === "both";
    if (user.role === "cashier") return linkedMessage.schoolRecipient === "cashier" || linkedMessage.schoolRecipient === "both";
    if (user.role === "discipline_director") return linkedMessage.schoolRecipient === "discipline";
    return true;
  };

  return {
    students,
    parents:
      user.role === "parent"
        ? data.parents.filter((parent) => parent.id === user.parentId && parent.schoolId === schoolId)
        : data.parents.filter(
            (parent) =>
              parent.schoolId === schoolId &&
              (parent.schoolYearId === schoolYearId || parentIds.has(parent.id) || parent.studentIds.some((studentId) => studentIds.includes(studentId))),
          ),
    users: data.users.filter((item) => item.schoolId === schoolId),
    feeTypes: data.feeTypes.filter((fee) => fee.schoolId === schoolId && fee.schoolYearId === schoolYearId),
    payments: data.payments.filter((payment) => payment.schoolId === schoolId && (
      (payment.schoolYearId === schoolYearId && studentIds.includes(payment.studentId))
      || (payment.collectionSchoolYearId === schoolYearId && Boolean(payment.currentStudentId && studentIds.includes(payment.currentStudentId)))
      // Lot 21 : paiements d'anciens élèves encaissés cette année (ligne séparée des rapports).
      || (payment.collectionSchoolYearId === schoolYearId && payment.formerStudent === true)
    )),
    expenses: data.expenses.filter((expense) => expense.schoolId === schoolId && expense.schoolYearId === schoolYearId),
    cashInflows: (data.cashInflows ?? []).filter((inflow) => inflow.schoolId === schoolId && inflow.schoolYearId === schoolYearId),
    auditLogs: data.auditLogs.filter((log) => log.schoolId === schoolId && (!log.schoolYearId || log.schoolYearId === schoolYearId) && !isSessionAuditAction(log.action)),
    valves: data.valves.filter((publication) => publication.schoolId === schoolId && publication.schoolYearId === schoolYearId),
    disciplineSanctions: data.disciplineSanctions.filter((sanction) => sanction.schoolId === schoolId && sanction.schoolYearId === schoolYearId),
    attendance: data.attendance.filter((record) => record.schoolId === schoolId && record.schoolYearId === schoolYearId),
    attendanceSettings: data.attendanceSettings.filter((settings) => settings.schoolId === schoolId && settings.schoolYearId === schoolYearId),
    messages: data.messages.filter((message) => {
      const sameScope = message.schoolId === schoolId && message.schoolYearId === schoolYearId;
      if (!sameScope) return false;
      if (user.role !== "parent") return true;
      return message.threadParentId === user.parentId || message.recipientParentId === user.parentId || message.recipientParentId === "all";
    }),
    notifications:
      user.role === "parent"
        ? data.notifications.filter(
            (notification) =>
              notification.schoolId === schoolId &&
              notification.schoolYearId === schoolYearId &&
              notification.parentId === user.parentId,
          )
        : data.notifications.filter(
            (notification) =>
              notification.schoolId === schoolId &&
              notification.schoolYearId === schoolYearId &&
              canShowSchoolNotification(notification),
          ),
  };
}

const MAX_VALVE_DOCUMENT_BYTES = 900 * 1024;

function schoolTabLabel(tab: "overview" | "info" | "admins" | "history") {
  const labels = {
    overview: "Vue d'ensemble",
    info: "Informations",
    admins: "Administrateurs",
    history: "Historique",
  };
  return labels[tab];
}

function selectAttendanceSettingsForYear(settings: AttendanceSettings[], schoolId: string, schoolYearId: string) {
  const scopedSettings = settings.filter((item) => item.schoolId === schoolId && item.schoolYearId === schoolYearId);
  if (scopedSettings.length === 0) return undefined;
  const deterministicId = attendanceSettingsId(schoolId, schoolYearId);
  return scopedSettings.find((item) => item.id === deterministicId) ?? [...scopedSettings].sort((first, second) => (second.updatedAt ?? "").localeCompare(first.updatedAt ?? ""))[0];
}

const schoolLevelChoices: SchoolLevelChoice[] = ["Maternelle", "Primaire", "CTEB", "Secondaire", "Primaire uniquement", "CTEB uniquement", "Secondaire uniquement", "CTEB et Secondaire"];
const defaultSchoolOptions = [
  "Sciences",
  "Littéraire",
  "Commerciale et Gestion",
  "Pédagogie générale",
  "Électricité générale",
  "Mécanique générale",
  "Coupe et Couture",
  "Électronique",
];

function formatFeeTargetLabel(fee: Pick<FeeType, "className" | "classOptionKey">) {
  return formatFeeTargetValue(fee.classOptionKey ?? fee.className);
}


function formatArchiveDate(value?: string) {
  if (!value) return "Date non renseignée";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDateAtHour(date);
}
