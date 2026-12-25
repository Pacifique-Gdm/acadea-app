import { TerminalSyncPanel } from "./TerminalSyncPanel";
import { PlatformPassagesScreen, PlatformTerminalsScreen } from "./PlatformTerminalScreens";
import { beginLoad, trackLoad } from "../../components/ui/loadFailures";
import { RefreshArrow } from "../../components/layout/RefreshArrow";
import { countLabel, plural } from "../../utils/plural";
import { HeaderRotation } from "../../components/layout/HeaderRotation";
import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PushNotificationPrompt } from "../../components/notifications/PushNotificationPrompt";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { KeptTab } from "../../components/layout/KeptTab";
import { PlatformMessages, usePlatformInbox } from "./PlatformMessages";
import { MessagingDrawerShell } from "../../components/messages/MessagingDrawerShell";
import { syncAppBadge } from "../../utils/appBadge";
import { useVisitedTabs } from "../../components/layout/keptTabState";
import type { ReactNode } from "react";
import { schoolAccountEmailDomain } from "../../utils/schoolAccountCredentials";
import type { LucideIcon } from "lucide-react";
import { Activity, ArrowUpDown, Bell, BookOpen, Fingerprint, Megaphone, Building2, CheckCircle2, CircleCheck, Filter, GraduationCap, Network, Users, Image as ImageIcon, LayoutDashboard, Menu as MenuIcon, MessageSquare, Plus, Search, ShieldCheck, Sparkles, Upload, UsersRound, X } from "lucide-react";
import { BillingControlsDrawer } from "../../components/platform/BillingControlsDrawer";
import { AdCampaignsDrawer } from "../../components/platform/AdCampaignsDrawer";
import { AuditTimeline, BiometricTerminalStatusBadge, InfoRow, MiniStat, SchoolLogo, SchoolSaasCard, StatusBadge } from "../../components/platform";
import { PlatformStatusDistributionCard } from "../../components/platform/PlatformStatusDistributionCard";
import { TerminalEnrollmentPanel } from "../../components/biometrics/TerminalEnrollmentPanel";
import { AdminDrawer, Field, ImageUploadField, LogoutButton, LoadingSkeleton, PasswordField, PersonNameFields, SphereGrid, autoLoginEmail, emptyPersonName, personNameDraftProblem, personNameOf, personNamePayload, type PersonNameDraft } from "../../components/ui";
import { MobileBottomNavigation } from "../../components/layout/MobileBottomNavigation";
import type { UseBillingControlsResult } from "../../hooks/useBillingControls";
import { useRealtimeCoordinations } from "../../hooks/useRealtimeCoordinations";
import { reconcileRealtimeSchoolUsers, useRealtimeSchoolUsers } from "../../hooks/useRealtimeSchoolUsers";
import { savePlatformSettings } from "../../services/firestoreData";
import { requestStaffChildrenRefresh } from "../../services/staffChildren";
import { LoginImageDrawer } from "../../components/platform/LoginImageDrawer";
import { loadAllPlatformSchools, loadPlatformSchoolWithYears } from "../../services/superAdminData";
import { appendSchoolHistoryPage, loadSchoolDrawerDetail, loadSchoolHistoryPage } from "../../services/schoolDrawerSummary";
import type { PlatformStats } from "../../services/platformStats";
import { manageSchool, manageTerminal, provisionSchoolAdmin, provisionSchoolUser, removeSchoolAdmin, setSchoolAdminStatus } from "../../services/provisioning";
import { isSchoolAiAssistantEnabled, loadSchoolAiAssistantSetting, resetSchoolAiMonthlyUsage, saveSchoolAiAssistantSetting, schoolAiUsageThisMonth, validateSchoolAiMonthlyLimit } from "../../services/schoolAiAssistant";
import { ADMIN_REMOVAL_CONFIRMATION, canConfirmAdminRemoval, markAdminRemoved } from "../../utils/adminRemoval";
import { aiAssistantConfirmationPhrase, canConfirmAiAssistantChange } from "../../utils/aiAssistantConfirmation";
import { activityTimestamp } from "../../utils/activityHistory";
import { educationLevelsForSchoolLevel, schoolLevelFromConfig } from "../../utils/schoolConfig";
import type { SchoolLevelChoice } from "../../utils/schoolConfig";
import { orderSchoolYears } from "../../utils/schoolYears";
import { SchoolInformationEditDrawer } from "./SchoolInformationEditDrawer";
import { primeSchoolLogo } from "../../services/schoolLogo";
import { SchoolAcronymEditDrawer } from "./SchoolAcronymEditDrawer";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { SchoolAccountsDrawer } from "../../components/account/SchoolAccountsDrawer";
import { UserAccountDrawer } from "../../components/account/UserAccountDrawer";
import type { ManagedAccount } from "../../services/userAccounts";
import { schoolInformationPatch } from "./schoolInformation";
import type { SchoolInformationDraft } from "./schoolInformation";
import { canonicalSchoolOption, normalizeSchoolOptions, schoolOptionDisplayName, SCHOOL_OPTION_RENAME_CONFIRMATION } from "../../utils/schoolOptions";
import { isSchoolOptionAddConfirmation, SCHOOL_OPTION_ADD_CONFIRMATION } from "../../utils/schoolOptions";
import { addSchoolOptionToCatalog, loadSchoolOptionCatalog } from "../../services/schoolOptionCatalog";
import { coordinationStatusDistribution, schoolStatusDistribution } from "../../utils/platformStatusDistribution";
import { resolveSchoolYearCurrency } from "../../utils/currency";
import { CoordinationManagement } from "./CoordinationManagement";
import { CoordinationCreateDrawer } from "./CoordinationCreateDrawer";
import { useServerSchoolSearch } from "./useSchoolSearch";
import { counterAsksReload, mergeSchoolHistory, needsSchoolDrawerLoad, schoolClassEnrollment, schoolDrawerKey, useSchoolChangeCounter, type SchoolDrawerCache, type SchoolDrawerData } from "./schoolDrawerCache";
import { schoolCountLabel, useSlowFlag } from "./schoolSearchStatus";
import type { AppData, AppUser, AuditLog, BiometricTerminal, BiometricTerminalStatus, School, SchoolYear } from "../../types";
import { userFacingError } from "../../utils/userFacingError";
import { AcadeaLogo } from "../../components/ui/AcadeaLogo";
import { isCurrentOfficialLogo } from "../../components/ui/acadeaWordmark";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { BackToZeroIcon, IconHintButton } from "../../components/ui/IconHintButton";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { replacedTerminal, terminalFromForm, toggleTerminalStatus } from "./terminalActions";
import { formatDateAtHour } from "../../utils/roleLabels";
import { phoneBack, usePhoneBack } from "../../components/ui/phoneBack";
import { BackLevel } from "../../components/ui/drawerLevel";
import { hasTypedText, typedTextSaved } from "../../components/ui/typedFields";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { StatusLoading } from "../../components/ui";
import { BarGroup, ButtonBar } from "../../components/ui/ButtonBar";

/** 11/12/2026 : la plus récente d'abord (dates comparées comme des nombres, jamais comme du texte). */
const newestSchoolFirst = (a: { createdAt?: unknown }, b: { createdAt?: unknown }) => activityTimestamp(b.createdAt) - activityTimestamp(a.createdAt);

/** Lot SA-4 : seuls les administrateurs de l'école sont suivis en temps réel dans le drawer. */
const DRAWER_REALTIME_ROLES = ["school_admin"] as const;

/** Phrase à taper exactement pour supprimer un terminal (même phrase que le serveur, sans tolérance). */
const TERMINAL_DELETE_PHRASE = "SUPPRIMER CE TERMINAL";

export function PlatformModule({
  user,
  data,
  updateData,
  platformStats,
  onSchoolsChanged,
  platformLoadError,
  platformLogoUrl,
  onPlatformLogoSaved,
  showInstallButton,
  onInstallPwa,
  onLogout,
  onRefresh,
  billingControls,
  uid,
  schoolLevelChoices,
  defaultSchoolOptions,
  getPlatformSchoolStats,
  applyPlatformLogoAssets,
  EnvironmentBanner,
  InstallPwaNavButton,
  showStagingBanner,
  roleLabels,
  schoolTabLabel,
}: {
  user: AppUser;
  data: AppData;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  /** Lot SA-3 : chiffres calculés par le serveur ; null = pas encore arrivés (affichés « — »). */
  platformStats: PlatformStats | null;
  /** Relit les chiffres après une création, suspension, réactivation ou suppression d'école. */
  onSchoolsChanged?: () => void;
  platformLoadError: string;
  platformLogoUrl: string;
  onPlatformLogoSaved: (logoUrl: string) => void;
  showInstallButton: boolean;
  onInstallPwa: () => void;
  onLogout: () => void;
  /** Lot 25 : relance le chargement des données de la plateforme. */
  onRefresh?: () => void;
  billingControls: UseBillingControlsResult;
  uid: (prefix: string) => string;
  schoolLevelChoices: SchoolLevelChoice[];
  defaultSchoolOptions: string[];
  getPlatformSchoolStats: (schoolId: string, data: AppData, schoolYearId?: string) => { students: number; parents: number; admins: number; users: number };
  applyPlatformLogoAssets: () => Promise<void>;
  EnvironmentBanner: () => ReactNode;
  InstallPwaNavButton: ({ onInstall }: { onInstall: () => void }) => ReactNode;
  showStagingBanner: boolean;
  roleLabels: Record<AppUser["role"], string>;
  schoolTabLabel: (tab: "overview" | "info" | "admins" | "history") => string;
}) {
  type PlatformView = "dashboard" | "students" | "coordinations" | "messages" | "menu";
  type SchoolDetailTab = "overview" | "info" | "admins" | "history";
  type SchoolSort = "az" | "recent" | "users";
  const removedSchoolOptions = new Set<string>();
  const isAllowedSchoolOption = (option: string) => !removedSchoolOptions.has(option.trim());
  const [catalogOptions, setCatalogOptions] = useState<string[]>([]);
  const schoolOptionChoices = normalizeSchoolOptions([...defaultSchoolOptions, ...catalogOptions]).filter(isAllowedSchoolOption);

  const [schoolName, setSchoolName] = useState("");
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe de l'Administrateur ; l'adresse reste tapée à la main (pas encore de sigle).
  const [mainAdminNameDraft, setMainAdminNameDraft] = useState<PersonNameDraft>(emptyPersonName);
  const mainAdminName = personNameOf(mainAdminNameDraft);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [schoolLevel, setSchoolLevel] = useState<SchoolLevelChoice>("Primaire");
  const [schoolCurrency, setSchoolCurrency] = useState<"USD" | "CDF">("USD");
  const [selectedSchoolOptions, setSelectedSchoolOptions] = useState<string[]>([]);
  const [customSchoolOption, setCustomSchoolOption] = useState("");
  const [customOptionConfirmation, setCustomOptionConfirmation] = useState("");
  const [customOptionPending, setCustomOptionPending] = useState(false);
  const [customOptionSaving, setCustomOptionSaving] = useState(false);
  const [platformView, setPlatformView] = useState<PlatformView>("dashboard");
  const [messagingOpen, setMessagingOpen] = useState(false);
  // Lot SA-6 : boîte de la cloche chargée une seule fois par session (écoute gardée après la première ouverture).
  const platformInbox = usePlatformInbox(user.id);
  const platformUnread = platformInbox.unread.length;
  useEffect(() => { syncAppBadge(platformUnread); }, [platformUnread]);
  // Lot 19 : les onglets Coordinations et Menu restent en place (masqués) après leur première ouverture.
  const visitedViews = useVisitedTabs(platformView);
  const [selectedSchoolId, setSelectedSchoolId] = useState(data.schools[0]?.id ?? "");
  const [schoolDrawerId, setSchoolDrawerId] = useState("");
  const [drawerYearId, setDrawerYearId] = useState("");
  const [detailTab, setDetailTab] = useState<SchoolDetailTab>("overview");
  const [platformMenuDrawer, setPlatformMenuDrawer] = useState<"create-school" | "create-coordination" | "logo" | "login-image" | "billing-controls" | "ad-campaigns" | "terminal-passages" | "terminal-health" | null>(null);
  // Lot 9 : chaque appui sur la flèche ronde de l'en-tête relit aussi l'image de connexion du drawer.
  const [headerRefreshToken, setHeaderRefreshToken] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | School["status"]>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | NonNullable<School["schoolType"]>>("all");
  const [sortBy, setSortBy] = useState<SchoolSort>("az");
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const adminModalRef = useRef<HTMLElement>(null);
  const askCloseAdminModal = usePhoneBack(adminModalOpen, () => setAdminModalOpen(false), "fenetre", () => hasTypedText(adminModalRef.current));
  const terminalFormRef = useRef<HTMLDivElement>(null);
  const [adminSaveError, setAdminSaveError] = useState("");
  const [adminSaving, setAdminSaving] = useState(false);
  const adminSavingRef = useRef(false);
  const [adminRemovalTarget, setAdminRemovalTarget] = useState<AppUser | null>(null);
  const [adminRemovalConfirmation, setAdminRemovalConfirmation] = useState("");
  const [adminRemovalLoading, setAdminRemovalLoading] = useState(false);
  const [adminRemovalError, setAdminRemovalError] = useState("");
  const [editingAdminId, setEditingAdminId] = useState<string | null>(null);
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe ; l'adresse suit le nom tant qu'elle n'a pas été tapée à la main.
  const [adminNameDraft, setAdminNameDraft] = useState<PersonNameDraft>(emptyPersonName);
  const [adminEmailEdited, setAdminEmailEdited] = useState(false);
  const adminName = personNameOf(adminNameDraft);
  const [adminPhone, setAdminPhone] = useState("");
  const [modalAdminEmail, setModalAdminEmail] = useState("");
  const [modalAdminPassword, setModalAdminPassword] = useState("");
  const [modalAdminPasswordConfirm, setModalAdminPasswordConfirm] = useState("");
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [provisioningError, setProvisioningError] = useState("");
  const [provisioningLoading, setProvisioningLoading] = useState(false);
  const [schoolActionError, setSchoolActionError] = useState("");
  const [schoolActionSuccess, setSchoolActionSuccess] = useState("");
  const [schoolStatusTarget, setSchoolStatusTarget] = useState<School | null>(null);
  const [schoolStatusConfirmation, setSchoolStatusConfirmation] = useState("");
  const [schoolStatusSaving, setSchoolStatusSaving] = useState(false);
  const schoolStatusSavingRef = useRef(false);
  const [aiAssistantSaving, setAiAssistantSaving] = useState(false);
  const [aiAssistantMessage, setAiAssistantMessage] = useState("");
  const [aiAssistantError, setAiAssistantError] = useState("");
  const [aiQuotaWarning, setAiQuotaWarning] = useState("");
  const [aiQuotaLoading, setAiQuotaLoading] = useState(false);
  const [aiAssistantChangeTarget, setAiAssistantChangeTarget] = useState<{ school: School; enabled: boolean } | null>(null);
  const [aiAssistantConfirmation, setAiAssistantConfirmation] = useState("");
  const [aiAssistantMonthlyLimit, setAiAssistantMonthlyLimit] = useState("25");
  const [aiQuotaResetTarget, setAiQuotaResetTarget] = useState<School | null>(null);
  const [schoolDeleteTarget, setSchoolDeleteTarget] = useState<School | null>(null);
  const [schoolDeleteConfirmation, setSchoolDeleteConfirmation] = useState("");
  const [schoolDeleteLoading, setSchoolDeleteLoading] = useState(false);
  const [schoolEditTargetId, setSchoolEditTargetId] = useState("");
  const [schoolEditSaving, setSchoolEditSaving] = useState(false);
  const [schoolEditError, setSchoolEditError] = useState("");
  const [schoolAcronymTargetId, setSchoolAcronymTargetId] = useState("");
  // 9/12/2026 : comptes et mots de passe (tiroirs « Comptes et mots de passe » et « Modifier l'utilisateur »).
  const [accountsSchool, setAccountsSchool] = useState<{ id: string; name: string } | null>(null);
  // Maquette E5 (19/12/2026) : après « Créer », le drawer reste ouvert sur l'école créée et le numéro de son administrateur.
  const [createdSchool, setCreatedSchool] = useState<{ schoolId: string; schoolName: string; adminId: string } | null>(null);
  const [accountEdit, setAccountEdit] = useState<{ userId: string; schoolName: string; schoolId?: string; administrator?: boolean } | null>(null);
  const [schoolAcronymSaving, setSchoolAcronymSaving] = useState(false);
  const [schoolAcronymError, setSchoolAcronymError] = useState("");
  const [optionRenameTarget, setOptionRenameTarget] = useState("");
  const [optionRenameSchoolId, setOptionRenameSchoolId] = useState("");
  const [optionRenameName, setOptionRenameName] = useState("");
  const [optionRenameConfirmation, setOptionRenameConfirmation] = useState("");
  const [optionRenameError, setOptionRenameError] = useState("");
  const [optionRenameSaving, setOptionRenameSaving] = useState(false);
  const [currencyChangeTarget, setCurrencyChangeTarget] = useState<{ school: School; year: SchoolYear; currency: "USD" | "CDF" } | null>(null);
  const [currencyChangeConfirmation, setCurrencyChangeConfirmation] = useState("");
  const [currencyChangeLoading, setCurrencyChangeLoading] = useState(false);
  const [biometricSchoolId, setBiometricSchoolId] = useState("");
  const [terminalFormOpen, setTerminalFormOpen] = useState(false);
  const [editingTerminalId, setEditingTerminalId] = useState("");
  const [terminalForm, setTerminalForm] = useState({ name: "", brand: "", model: "", serialNumber: "", deviceId: "", location: "", notes: "" });
  const [terminalError, setTerminalError] = useState("");
  const [terminalMessage, setTerminalMessage] = useState("");
  // Remplacement en cours : l'ancien terminal (rien ne change tant que le nouveau n'est pas enregistré).
  const [replacingTerminal, setReplacingTerminal] = useState<BiometricTerminal | null>(null);
  // Suppression complète d'un terminal (oui de Pacifique, option A, 21/12/2026) : fiche et clé ; passages et présences gardés.
  const [terminalDeleteTarget, setTerminalDeleteTarget] = useState<BiometricTerminal | null>(null);
  const [terminalDeleteConfirmation, setTerminalDeleteConfirmation] = useState("");
  const [terminalDeleteLoading, setTerminalDeleteLoading] = useState(false);
  const [terminalDeleteError, setTerminalDeleteError] = useState<unknown>(null);
  const [platformLogoDraft, setPlatformLogoDraft] = useState(platformLogoUrl);
  const [platformLogoMessage, setPlatformLogoMessage] = useState("");
  const [platformLogoError, setPlatformLogoError] = useState("");
  const [platformLogoAction, setPlatformLogoAction] = useState<"delete" | "save" | null>(null);
  const [platformLogoConfirmation, setPlatformLogoConfirmation] = useState("");
  const [platformLogoSaving, setPlatformLogoSaving] = useState(false);
  const platformLogoSavingRef = useRef(false);
  const [schoolDetailLoading, setSchoolDetailLoading] = useState(false);
  const [schoolDetailError, setSchoolDetailError] = useState("");
  const schoolDetailRequestRef = useRef(0);
  const [catalogError, setCatalogError] = useState("");
  const catalogRetry = useLoadRetry(Boolean(catalogError), () => setCatalogError(""));
  useEffect(() => {
    let active = true;
    void loadSchoolOptionCatalog().then((options) => {
      if (active) { setCatalogOptions(options); setCatalogError(""); }
    }).catch((error) => {
      if (active) setCatalogError(loadErrorMessage(error));
    });
    return () => { active = false; };
  }, [catalogRetry.token]);
  // Erreur d'ouverture d'une école : la flèche ↻ de l'en-tête rouvre la même école.
  const [schoolActionRetry, setSchoolActionRetry] = useState<{ message: string; run: () => void }>();
  useEffect(() => {
    if (!schoolActionSuccess) return;
    const timeoutId = window.setTimeout(() => setSchoolActionSuccess(""), 4_000);
    return () => window.clearTimeout(timeoutId);
  }, [schoolActionSuccess]);
  const realtimeUsersStateRef = useRef({ users: data.users, schoolId: schoolDrawerId, updateData });
  useEffect(() => {
    realtimeUsersStateRef.current = { users: data.users, schoolId: schoolDrawerId, updateData };
  }, [data.users, schoolDrawerId, updateData]);
  // Lot SA-4 : le drawer n'affiche que les administrateurs ; les autres comptes sont comptés par le serveur.
  const [realtimeAdminsSchoolId, setRealtimeAdminsSchoolId] = useState("");
  const applyRealtimeSchoolUsers = useCallback((users: AppUser[]) => {
    const current = realtimeUsersStateRef.current;
    if (!current.schoolId) return;
    current.updateData({ users: reconcileRealtimeSchoolUsers(current.users, users, current.schoolId) }, { persist: false });
    setRealtimeAdminsSchoolId(current.schoolId);
  }, []);
  useRealtimeSchoolUsers({ user, schoolId: schoolDrawerId, onUsers: applyRealtimeSchoolUsers, roles: DRAWER_REALTIME_ROLES });
  const { coordinations, loaded: coordinationsLoaded, error: coordinationLoadError, retry: retryCoordinations } = useRealtimeCoordinations();

  const visibleSchools = data.schools.filter((school) => String(school.status) !== "deleted");
  // Lot SA-3 : chiffres du Dashboard venant du serveur, écoles supprimées exclues.
  // Tant qu'ils ne sont pas arrivés : « — », jamais un chiffre faux calculé sur une liste incomplète.
  const totalSchools = platformStats?.schools.total ?? "—";
  const totalStudents = platformStats?.students ?? "—";
  const totalParents = platformStats?.parents ?? "—";
  const totalAdmins = platformStats?.admins ?? "—";
  // Sphères : dernier chiffre connu ou attente pendant la lecture ; « — » seulement si la lecture a échoué sans chiffre connu.
  const schoolStatusChart = platformStats ? schoolStatusDistribution(platformStats.schools) : null;
  const coordinationStatusChart = coordinationStatusDistribution(coordinations);
  const schoolSections = educationLevelsForSchoolLevel(schoolLevel);
  const hasSecondarySection = schoolSections.includes("Secondaire");
  const hasCustomSchoolOption = selectedSchoolOptions.includes("Autre");
  const visibleSchoolOptionChoices = normalizeSchoolOptions([...schoolOptionChoices, "Autre", ...selectedSchoolOptions.filter((option) => option !== "Autre" && isAllowedSchoolOption(option))]);
  const selectedSchool = visibleSchools.find((school) => school.id === selectedSchoolId) ?? visibleSchools[0];
  // Ajout d'un administrateur : adresse = Prénom + Nom (sinon Post-nom + Nom) @ sigle de l'école, chiffre si elle existe.
  const suggestedAdminEmail = useMemo(() => selectedSchool ? autoLoginEmail(adminNameDraft, schoolAccountEmailDomain(selectedSchool), data.users.map((item) => item.email ?? "")) : "", [adminNameDraft, data.users, selectedSchool]);
  useEffect(() => {
    if (!adminModalOpen || editingAdminId || adminEmailEdited) return;
    setModalAdminEmail(suggestedAdminEmail);
  }, [adminEmailEdited, adminModalOpen, editingAdminId, suggestedAdminEmail]);
  const drawerSchool = visibleSchools.find((school) => school.id === schoolDrawerId);
  const schoolEditTarget = visibleSchools.find((school) => school.id === schoolEditTargetId);
  const schoolAcronymTarget = visibleSchools.find((school) => school.id === schoolAcronymTargetId);
  const drawerAiUsage = schoolAiUsageThisMonth(drawerSchool?.aiAssistant);
  const biometricSchool = visibleSchools.find((school) => school.id === biometricSchoolId);
  const biometricSchoolTerminals = biometricSchool ? data.biometricTerminals.filter((terminal) => terminal.schoolId === biometricSchool.id).sort((a, b) => activityTimestamp(b.createdAt) - activityTimestamp(a.createdAt)) : [];
  const drawerSchoolOptions = normalizeSchoolOptions(drawerSchool?.schoolOptions).filter(isAllowedSchoolOption);
  const drawerActiveYear = drawerSchool ? data.schoolYears.find((year) => year.id === drawerSchool.activeSchoolYearId && year.schoolId === drawerSchool.id) : undefined;
  const drawerYear = drawerSchool
    ? data.schoolYears.find((year) => year.id === drawerYearId && year.schoolId === drawerSchool.id) ?? drawerActiveYear
    : undefined;
  // Lot SA-4 : nombres et historique envoyés par le serveur pour l'école et l'année affichées.
  const [drawerDetail, setDrawerDetail] = useState<{ key: string; data: SchoolDrawerData } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const drawerKey = drawerSchool && drawerYear ? schoolDrawerKey(drawerSchool.id, drawerYear.id) : "";
  const drawerData = drawerKey && drawerDetail?.key === drawerKey ? drawerDetail.data : undefined;
  const drawerAdmins = drawerSchool
    ? data.users.filter((item) =>
        item.role === "school_admin" &&
        item.schoolId === drawerSchool.id &&
        !item.removedAt &&
        (!drawerYear?.id || !item.activeSchoolYearId || item.activeSchoolYearId === drawerYear.id),
      )
    : [];
  const drawerMainAdmin = drawerSchool ? drawerAdmins.find((admin) => admin.id === drawerSchool.mainAdminId) ?? drawerAdmins[0] : undefined;
  const drawerStats = drawerData
    ? { ...drawerData.summary, admins: realtimeAdminsSchoolId === drawerSchool?.id ? drawerAdmins.length : drawerData.summary.admins }
    : { students: 0, parents: 0, admins: drawerAdmins.length, users: 0 };
  const drawerLogs = drawerSchool ? mergeSchoolHistory(data.auditLogs, drawerData?.history.logs ?? [], drawerSchool.id, drawerYear?.id) : [];
  const drawerClassEnrollment = useMemo(() => schoolClassEnrollment(drawerData?.summary, drawerSchool), [drawerData?.summary, drawerSchool]);
  const maxDrawerClassEnrollment = Math.max(1, ...drawerClassEnrollment.map((item) => item.count));
  const adminFormValid =
    !personNameDraftProblem(adminNameDraft) &&
    modalAdminEmail.includes("@") &&
    (editingAdminId || modalAdminPassword.length >= 6) &&
    (editingAdminId || modalAdminPassword === modalAdminPasswordConfirm);
  const filteredSchools = visibleSchools
    .filter((school) => school.name.toLowerCase().includes(search.toLowerCase()) || (school.acronym ?? "").toLowerCase().includes(search.toLowerCase()))
    .filter((school) => (statusFilter === "all" ? true : school.status === statusFilter))
    .filter((school) => (typeFilter === "all" ? true : school.schoolType === typeFilter))
    .sort((a, b) => {
      if (sortBy === "recent") return newestSchoolFirst(a, b);
      if (sortBy === "users") return getPlatformSchoolStats(b.id, data).users - getPlatformSchoolStats(a.id, data).users;
      // 11/12/2026 : deux écoles du même nom → la plus récente d'abord (avant : ordre au hasard des identifiants).
      return a.name.localeCompare(b.name) || newestSchoolFirst(a, b) || a.id.localeCompare(b.id);
    });

  // Lot SA-2a : la liste de l'onglet « Écoles » vient de la recherche du serveur (25 par page, « Voir plus »).
  // Si la liste de recherche du serveur n'est pas prête, l'écran garde la recherche locale ci-dessus.
  const serverSearch = useServerSchoolSearch({ query: search, status: statusFilter, schoolType: typeFilter, sort: sortBy }, platformView === "students");
  const listedSchools = serverSearch.schools?.map((row) => visibleSchools.find((school) => school.id === row.id) ?? row) ?? filteredSchools;
  // Version 1.16.5 : la liste du serveur n'est relue qu'après une vraie création, modification ou suppression
  // d'école (appel direct dans ces actions). Ouvrir le drawer d'une école ne relance jamais la recherche.
  const refreshServerSearch = serverSearch.refresh;
  const searchIsSlow = useSlowFlag(serverSearch.loading);

  // Dernières données connues : une réponse qui arrive après un `await` ne doit jamais repartir d'une copie
  // ancienne (sinon l'école tout juste lue disparaissait de la liste des écoles connues).
  const latestDataRef = useRef(data);
  useEffect(() => { latestDataRef.current = data; }, [data]);
  function updateKnownData(next: Partial<AppData>) {
    latestDataRef.current = { ...latestDataRef.current, ...next };
    updateData(next, { persist: false });
  }

  // Lot SA-2b : écoles connues = celles déjà lues (drawer ouvert, écran qui a besoin de toutes les écoles).
  const [schoolDrawerLoadingId, setSchoolDrawerLoadingId] = useState("");
  function mergeKnownSchools(schools: School[], schoolYears: SchoolYear[]) {
    const ids = new Set(schools.map((item) => item.id)), yearIds = new Set(schoolYears.map((item) => item.id));
    const current = latestDataRef.current;
    updateKnownData({
      schools: [...current.schools.filter((item) => !ids.has(item.id)), ...schools],
      schoolYears: [...current.schoolYears.filter((item) => !yearIds.has(item.id)), ...schoolYears],
    });
  }
  // Écrans qui ont encore besoin de toutes les écoles (Coordinations, Publicité, Créer Coordination,
  // recherche locale si la liste du serveur n'est pas prête) : chargement une seule fois, à leur ouverture.
  // Lot SA-6 : Messages et la cloche cherchent leurs destinataires sur le serveur, page par page.
  const needsAllSchools = platformView === "coordinations"
    || platformMenuDrawer === "ad-campaigns" || platformMenuDrawer === "create-coordination" || platformMenuDrawer === "terminal-passages"
    || (platformView === "students" && serverSearch.schools === null && !serverSearch.loading);
  const allSchoolsRequested = useRef(false);
  const [allSchoolsError, setAllSchoolsError] = useState("");
  // Chiffres et écoles de la plateforme : relance au retour du réseau, ou par la flèche ↻ de l'en-tête.
  const platformRetry = useLoadRetry(Boolean(platformLoadError));
  useEffect(() => { if (platformRetry.token) onRefresh?.(); }, [platformRetry.token]); // eslint-disable-line react-hooks/exhaustive-deps
  const allSchoolsRetry = useLoadRetry(Boolean(allSchoolsError), () => setAllSchoolsError(""));
  useEffect(() => {
    if (!needsAllSchools || allSchoolsRequested.current) return;
    allSchoolsRequested.current = true;
    void trackLoad(loadAllPlatformSchools()).then(({ schools, schoolYears }) => { setAllSchoolsError(""); mergeKnownSchools(schools, schoolYears); })
      .catch((cause: unknown) => { allSchoolsRequested.current = false; setAllSchoolsError(loadErrorMessage(cause)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsAllSchools, allSchoolsRetry.token]);

  function writeAudit(schoolId: string | undefined, action: string): AuditLog {
    return {
      id: uid("audit"),
      schoolId,
      actorId: user.id,
      actorName: user.name,
      action,
      createdAt: new Date().toISOString(),
    };
  }

  async function createSchool() {
    if (provisioningLoading) return;
    if (!schoolName || !adminEmail || !adminPassword) return;
    const mainAdminProblem = personNameDraftProblem(mainAdminNameDraft);
    if (mainAdminProblem) { setProvisioningError(mainAdminProblem); return; }
    if (hasSecondarySection && hasCustomSchoolOption) {
      setProvisioningError("Enregistrez ou annulez la nouvelle option avant de créer l'école.");
      return;
    }
    const nextSchoolOptions = hasSecondarySection
      ? normalizeSchoolOptions(selectedSchoolOptions.filter((option) => option !== "Autre" && isAllowedSchoolOption(option)))
      : [];

    setProvisioningError("");
    setProvisioningLoading(true);
    try {
      const provisioned = await provisionSchoolAdmin({
        schoolName: schoolName.trim(),
        adminName: mainAdminName,
        adminNameParts: personNamePayload(mainAdminNameDraft).nameParts,
        adminGender: mainAdminNameDraft.gender,
        adminEmail: adminEmail.trim(),
        adminPassword,
        educationLevels: schoolSections,
        schoolType: schoolLevel,
        schoolOptions: nextSchoolOptions,
        currency: schoolCurrency,
      });

      updateData(
        {
          schools: [...data.schools, provisioned.school],
          schoolYears: [...data.schoolYears, provisioned.schoolYear],
          users: [...data.users, provisioned.adminUser],
          auditLogs: [provisioned.auditLog, ...data.auditLogs],
        },
        { persist: false },
      );
      onSchoolsChanged?.();
      refreshServerSearch();
      setSchoolActionSuccess(`École « ${provisioned.school.name} » et administrateur principal créés et confirmés par le serveur.`);
      setSchoolName("");
      setMainAdminNameDraft(emptyPersonName());
      setAdminEmail("");
      setAdminPassword("");
      setSchoolLevel("Primaire");
      setSchoolCurrency("USD");
      setSelectedSchoolOptions([]);
      setCustomSchoolOption("");
      setSelectedSchoolId(provisioned.school.id);
      setPlatformView("students");
      setDetailTab("overview");
      setCreatedSchool({ schoolId: provisioned.school.id, schoolName: provisioned.school.name, adminId: provisioned.adminUser.id });
    } catch (error) {
      setProvisioningError(userFacingError(error, "Provisionnement impossible."));
    } finally {
      setProvisioningLoading(false);
    }
  }

  function changeSchoolLevel(level: SchoolLevelChoice) {
    if (!educationLevelsForSchoolLevel(level).includes("Secondaire")) {
      setSelectedSchoolOptions([]);
      setCustomSchoolOption("");
    }
    setProvisioningError("");
    setSchoolLevel(level);
  }

  function toggleSchoolOption(option: string) {
    setSelectedSchoolOptions((current) => {
      if (current.includes(option)) {
        if (option === "Autre") {
          setCustomSchoolOption("");
          setProvisioningError("");
        }
        return current.filter((item) => item !== option);
      }
      return [...current, option];
    });
  }

  async function addCustomSchoolOption() {
    const option = canonicalSchoolOption(customSchoolOption);
    if (!option || !isSchoolOptionAddConfirmation(customOptionConfirmation) || customOptionSaving || !customOptionPending) {
      setProvisioningError("Veuillez préciser la nouvelle option scolaire.");
      return;
    }
    if (normalizeSchoolOptions([...schoolOptionChoices, option]).length === normalizeSchoolOptions(schoolOptionChoices).length) {
      setProvisioningError("Cette option scolaire existe déjà.");
      return;
    }
    setCustomOptionSaving(true);
    try {
      setCatalogOptions(await addSchoolOptionToCatalog(option));
      setSelectedSchoolOptions((current) => current.filter((item) => item !== "Autre"));
      setCustomSchoolOption("");
      setCustomOptionPending(false);
      setCustomOptionConfirmation("");
      setProvisioningError("");
    } catch (error) {
      setProvisioningError(userFacingError(error, "Impossible d'enregistrer l'option."));
    } finally {
      setCustomOptionSaving(false);
    }
  }

  function requestSchoolStatusChange(school: School) {
    setSchoolStatusTarget(school);
    setSchoolStatusConfirmation("");
    setSchoolActionError("");
  }

  function closeSchoolStatusChange() {
    if (schoolStatusSavingRef.current) return;
    setSchoolStatusTarget(null);
    setSchoolStatusConfirmation("");
  }

  async function changeSchoolStatus() {
    const school = schoolStatusTarget;
    if (!school || schoolStatusSavingRef.current) return;
    const action = school.status === "active" ? "suspend" : "reactivate";
    const expectedConfirmation = action === "suspend" ? "SUSPENDRE CETTE ÉCOLE" : "RÉACTIVER CETTE ÉCOLE";
    if (!confirmationMatches(schoolStatusConfirmation, expectedConfirmation)) return;

    schoolStatusSavingRef.current = true;
    setSchoolStatusSaving(true);
    setSchoolActionError("");
    setSchoolActionSuccess("");
    try {
      const payload = await manageSchool({ action, schoolId: school.id, confirmation: expectedConfirmation });
      if (!payload.school) throw new Error("Reponse ecole incomplete.");
      updateData(
        {
          schools: data.schools.map((item) => (item.id === school.id ? (payload.school as School) : item)),
          auditLogs: [writeAudit(school.id, `${action === "suspend" ? "Suspension" : "Reactivation"} de l'ecole ${school.name}`), ...data.auditLogs],
        },
        { persist: false },
      );
      onSchoolsChanged?.();
      refreshServerSearch();
      setSchoolStatusTarget(null);
      setSchoolStatusConfirmation("");
      setSchoolActionSuccess(`École « ${school.name} » ${action === "suspend" ? "suspendue" : "réactivée"}.`);
    } catch (error) {
      setSchoolActionError(userFacingError(error, "Changement de statut impossible."));
    } finally {
      schoolStatusSavingRef.current = false;
      setSchoolStatusSaving(false);
    }
  }

  function openSchoolEditDrawer(school: School) {
    setSchoolActionSuccess("");
    setSchoolEditError("");
    setSchoolEditTargetId(school.id);
  }

  function closeSchoolEditDrawer() {
    if (schoolEditSaving) return;
    setSchoolEditTargetId("");
    setSchoolEditError("");
  }

  async function saveSchoolInformation(draft: SchoolInformationDraft, confirmation: string) {
    if (!schoolEditTarget || schoolEditSaving) return;
    setSchoolActionError("");
    setSchoolEditError("");
    setSchoolEditSaving(true);
    try {
      const patch = schoolInformationPatch(draft, schoolEditTarget);
      const payload = await manageSchool({
        action: "update",
        schoolId: schoolEditTarget.id,
        confirmation,
        patch,
      });
      if (!payload.school) throw new Error("Réponse école incomplète.");
      const savedLogoVersion = (payload.school as School).logoVersion;
      if (patch.logoUrl !== undefined && savedLogoVersion) primeSchoolLogo(schoolEditTarget.id, savedLogoVersion, patch.logoUrl);
      updateData({ schools: data.schools.map((item) => item.id === schoolEditTarget.id ? payload.school as School : item) }, { persist: false });
      refreshServerSearch();
      setSchoolEditTargetId("");
      setSchoolActionSuccess("Informations de l'école enregistrées avec succès.");
    } catch (error) {
      setSchoolEditError(userFacingError(error, "Modification de l'école impossible."));
    } finally {
      setSchoolEditSaving(false);
    }
  }

  async function saveSchoolAcronym(acronym: string, confirmation: string) {
    if (!schoolAcronymTarget || schoolAcronymSaving) return;
    setSchoolAcronymError("");
    setSchoolAcronymSaving(true);
    try {
      const payload = await manageSchool({ action: "change-acronym", schoolId: schoolAcronymTarget.id, acronym, confirmation });
      if (!payload.school || payload.school.acronym !== acronym) throw new Error("Relecture du nouveau sigle incomplète.");
      updateData({ schools: data.schools.map((item) => item.id === schoolAcronymTarget.id ? payload.school as School : item) }, { persist: false });
      refreshServerSearch();
      setSchoolAcronymTargetId("");
      setSchoolActionSuccess("Sigle de l'école enregistré avec succès.");
    } catch (error) {
      setSchoolAcronymError(userFacingError(error, "Modification du sigle impossible."));
    } finally {
      setSchoolAcronymSaving(false);
    }
  }

  async function saveSchoolOptionName() {
    if (!drawerSchool || drawerSchool.id !== optionRenameSchoolId || !optionRenameTarget || optionRenameSaving || optionRenameConfirmation !== SCHOOL_OPTION_RENAME_CONFIRMATION) return;
    setOptionRenameSaving(true);
    setOptionRenameError("");
    try {
      const payload = await manageSchool({ action: "rename-option", schoolId: drawerSchool.id, option: optionRenameTarget, newName: optionRenameName, confirmation: optionRenameConfirmation });
      if (!payload.school || payload.school.schoolOptionDisplayNames?.[optionRenameTarget] !== optionRenameName.trim().replace(/\s+/g, " ")) throw new Error("Le nouveau libellé n'a pas été confirmé par le serveur.");
      updateData({ schools: data.schools.map((item) => item.id === drawerSchool.id ? payload.school as School : item) }, { persist: false });
      setOptionRenameTarget(""); setOptionRenameSchoolId(""); setOptionRenameName(""); setOptionRenameConfirmation("");
      setSchoolActionSuccess("Le nom de l'option scolaire a été modifié.");
    } catch (error) {
      setOptionRenameError(userFacingError(error, "Renommage impossible."));
    } finally { setOptionRenameSaving(false); }
  }

  function resetTerminalForm() {
    setTerminalForm({ name: "", brand: "", model: "", serialNumber: "", deviceId: "", location: "", notes: "" });
    setEditingTerminalId("");
    setReplacingTerminal(null);
    setTerminalFormOpen(false);
    setTerminalError("");
  }

  // « Ajouter » et « Modifier » (21/12/2026) : le formulaire s'ouvre en haut du drawer ; on y défile
  // et le premier champ prend la main, sinon rien ne bouge à l'écran (surtout au téléphone).
  useEffect(() => {
    if (!terminalFormOpen) return;
    const frame = requestAnimationFrame(() => {
      const form = terminalFormRef.current;
      if (!form) return;
      // Fenêtre « Remplacer » : elle s'ouvre en haut, sur la phrase d'explication ; pas de défilement.
      if (!replacingTerminal) form.scrollIntoView({ block: "start", behavior: "smooth" });
      form.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [terminalFormOpen, editingTerminalId, replacingTerminal]);

  /** Croix et « Annuler » du formulaire : question si du texte a été tapé. */
  /** Fenêtre « Remplacer » : fermer ne change rien ; question seulement si un numéro de série a été tapé. */
  const askCloseReplaceTerminal = () => phoneBack.requestClose({ close: resetTerminalForm, losesInput: () => terminalForm.serialNumber.trim() !== "" });
  const askCloseTerminalForm = () => phoneBack.requestClose({ close: resetTerminalForm, losesInput: () => hasTypedText(terminalFormRef.current) });

  function openBiometricDrawer(school: School) {
    setBiometricSchoolId(school.id);
    setTerminalMessage("");
    resetTerminalForm();
  }

  function closeBiometricDrawer() {
    setBiometricSchoolId("");
    setTerminalMessage("");
    resetTerminalForm();
  }

  function openCreateTerminalForm() {
    setEditingTerminalId("");
    setReplacingTerminal(null);
    setTerminalForm({ name: "", brand: "", model: "", serialNumber: "", deviceId: "", location: "", notes: "" });
    setTerminalError("");
    setTerminalMessage("");
    setTerminalFormOpen(true);
  }

  function openEditTerminalForm(terminal: BiometricTerminal) {
    setEditingTerminalId(terminal.id);
    setReplacingTerminal(null);
    setTerminalForm({
      name: terminal.name,
      brand: terminal.brand,
      model: terminal.model,
      serialNumber: terminal.serialNumber,
      deviceId: terminal.deviceId ?? "",
      location: terminal.location,
      notes: terminal.notes ?? "",
    });
    setTerminalError("");
    setTerminalMessage("");
    setTerminalFormOpen(true);
  }

  function saveTerminal() {
    if (!biometricSchool) return;
    const now = new Date().toISOString();
    const serialNumber = terminalForm.serialNumber.trim();
    const requiredFields = [terminalForm.name, terminalForm.brand, terminalForm.model, serialNumber, terminalForm.location];
    if (requiredFields.some((value) => !value.trim())) {
      setTerminalError("Veuillez renseigner le nom, la marque, le modèle, le numéro de série et l'emplacement.");
      return;
    }
    const normalizedSerial = serialNumber.toLowerCase();
    const duplicate = data.biometricTerminals.find(
      (terminal) => terminal.id !== editingTerminalId && terminal.serialNumber.trim().toLowerCase() === normalizedSerial,
    );
    if (duplicate) {
      setTerminalError("Ce numéro de série est déjà associé à une école.");
      return;
    }

    const existing = editingTerminalId ? data.biometricTerminals.find((terminal) => terminal.id === editingTerminalId && terminal.schoolId === biometricSchool.id) : undefined;
    // Remplacement : seulement un terminal de la même école, encore là.
    const replaced = !existing && replacingTerminal && replacingTerminal.schoolId === biometricSchool.id
      ? data.biometricTerminals.find((terminal) => terminal.id === replacingTerminal.id) : undefined;
    const terminalId = existing?.terminalId ?? uid("terminal");
    // Modification : la fiche garde TOUS ses autres champs (réglage de vérification, clé, heure du terminal…).
    const nextTerminal = terminalFromForm({ existing, terminalId, schoolId: biometricSchool.id, form: terminalForm, nowIso: now, userId: user.id });
    // L'ancien terminal n'est désactivé qu'ici, à l'enregistrement du nouveau ; le lien est noté.
    const oldTerminal = replaced ? replacedTerminal(replaced, nextTerminal.id, now, user.id) : undefined;
    const changed = [nextTerminal, ...(oldTerminal ? [oldTerminal] : [])];
    updateData({
      biometricTerminals: [...changed, ...data.biometricTerminals.filter((terminal) => !changed.some((item) => item.id === terminal.id))],
      auditLogs: [
        writeAudit(biometricSchool.id, `${existing ? "Modification" : "Ajout"} terminal biométrique ${nextTerminal.serialNumber}`),
        ...(oldTerminal ? [writeAudit(biometricSchool.id, `Remplacement terminal biométrique ${oldTerminal.serialNumber} par ${nextTerminal.serialNumber}`)] : []),
        ...data.auditLogs,
      ],
    });
    setTerminalMessage(existing ? "Terminal biométrique mis à jour." : oldTerminal ? `Terminal biométrique ajouté. L'ancien terminal ${oldTerminal.serialNumber} est désactivé ; ses passages et présences sont gardés.` : "Terminal biométrique ajouté.");
    resetTerminalForm();
  }

  function setTerminalStatus(terminal: BiometricTerminal, status: BiometricTerminalStatus) {
    const nextTerminal = {
      ...terminal,
      status,
      updatedAt: new Date().toISOString(),
      updatedBy: user.id,
    };
    updateData({
      biometricTerminals: [nextTerminal, ...data.biometricTerminals.filter((item) => item.id !== terminal.id)],
      auditLogs: [writeAudit(terminal.schoolId, `Statut terminal biométrique ${terminal.serialNumber}: ${status}`), ...data.auditLogs],
    });
  }

  /** « Désactiver » garde le statut d'avant ; « Réactiver » le remet (refusé pour un terminal remplacé). */
  function toggleTerminalActive(terminal: BiometricTerminal) {
    const replacement = terminal.replacedByTerminalId ? data.biometricTerminals.find((item) => item.id === terminal.replacedByTerminalId) : undefined;
    const result = toggleTerminalStatus(terminal, replacement);
    if (result.ok) setTerminalStatus(result.next, result.next.status);
    setTerminalMessage(result.message);
  }

  /** « Remplacer » : fenêtre d'explication + formulaire pré-rempli ; rien ne change avant l'enregistrement. */
  function openReplaceTerminal(terminal: BiometricTerminal) {
    if (terminal.replacedByTerminalId) {
      setTerminalMessage("Ce terminal a déjà été remplacé.");
      return;
    }
    setEditingTerminalId("");
    setReplacingTerminal(terminal);
    setTerminalForm({
      name: `${terminal.name} - remplacement`,
      brand: terminal.brand,
      model: terminal.model,
      serialNumber: "",
      deviceId: "",
      location: terminal.location,
      notes: `Remplace le terminal ${terminal.serialNumber}`,
    });
    setTerminalError("");
    setTerminalMessage("");
    setTerminalFormOpen(true);
  }

  function openDeleteTerminalDialog(terminal: BiometricTerminal) {
    setTerminalMessage("");
    setTerminalDeleteError(null);
    setTerminalDeleteConfirmation("");
    setTerminalDeleteTarget(terminal);
  }

  function closeDeleteTerminalDialog() {
    if (terminalDeleteLoading) return;
    setTerminalDeleteTarget(null);
    setTerminalDeleteConfirmation("");
    setTerminalDeleteError(null);
  }

  async function confirmDeleteTerminal() {
    const terminal = terminalDeleteTarget;
    if (!terminal || terminalDeleteLoading || terminalDeleteConfirmation !== TERMINAL_DELETE_PHRASE) return;
    setTerminalDeleteLoading(true);
    setTerminalDeleteError(null);
    try {
      await manageTerminal({ action: "terminal-delete", terminalId: terminal.id, confirmation: terminalDeleteConfirmation });
      // Le serveur a supprimé la fiche et la clé : on la retire seulement de l'écran (rien à réécrire dans la base).
      // Le numéro de série n'est plus vu par le contrôle de doublon : il peut servir dans une autre école.
      updateData({ biometricTerminals: data.biometricTerminals.filter((item) => item.id !== terminal.id) }, { persist: false });
      if (editingTerminalId === terminal.id) resetTerminalForm();
      setTerminalDeleteTarget(null);
      setTerminalDeleteConfirmation("");
      setTerminalMessage(`Terminal ${terminal.serialNumber} supprimé. Ses passages et présences sont gardés.`);
    } catch (error) {
      setTerminalDeleteError(error);
    } finally {
      setTerminalDeleteLoading(false);
    }
  }

  function testTerminalConnection() {
    setTerminalMessage("Le test de connexion sera disponible lorsque l'intégration technique du terminal sera activée.");
  }

  function openDeleteSchoolDialog(school: School) {
    setSchoolActionError("");
    setSchoolActionSuccess("");
    setSchoolDeleteTarget(school);
    setSchoolDeleteConfirmation("");
  }

  function closeDeleteSchoolDialog() {
    if (schoolDeleteLoading) return;
    setSchoolDeleteTarget(null);
    setSchoolDeleteConfirmation("");
  }

  async function deleteSchool() {
    if (!schoolDeleteTarget || schoolDeleteLoading) return;
    const school = schoolDeleteTarget;
    const normalizedConfirmation = schoolDeleteConfirmation.trim();
    if (!confirmationMatches(normalizedConfirmation, "SUPPRIMER ÉCOLE")) {
      setSchoolActionSuccess("");
      setSchoolActionError("Confirmation de suppression invalide. Tapez exactement SUPPRIMER ÉCOLE.");
      return;
    }

    setSchoolActionError("");
    setSchoolActionSuccess("");
    setSchoolDeleteLoading(true);
    try {
      const payload = await manageSchool({ action: "delete", schoolId: school.id, confirmation: normalizedConfirmation });
      if (payload.schoolId !== school.id) {
        throw new Error("Reponse de suppression ecole incoherente.");
      }
      const remainingSchools = data.schools.filter((item) => item.id !== school.id && String(item.status) !== "deleted");
      updateData(
        {
          schools: remainingSchools,
          schoolYears: data.schoolYears.filter((item) => item.schoolId !== school.id),
          users: data.users.filter((item) => item.schoolId !== school.id),
          students: data.students.filter((item) => item.schoolId !== school.id),
          parents: data.parents.filter((item) => item.schoolId !== school.id),
          feeTypes: data.feeTypes.filter((item) => item.schoolId !== school.id),
          payments: data.payments.filter((item) => item.schoolId !== school.id),
          expenses: data.expenses.filter((item) => item.schoolId !== school.id),
          messages: data.messages.filter((item) => item.schoolId !== school.id),
          notifications: data.notifications.filter((item) => item.schoolId !== school.id),
          auditLogs: data.auditLogs.filter((item) => item.schoolId !== school.id),
          biometricTerminals: data.biometricTerminals.filter((item) => item.schoolId !== school.id),
          disciplineSanctions: data.disciplineSanctions.filter((item) => item.schoolId !== school.id),
        },
        { persist: false },
      );
      onSchoolsChanged?.();
      refreshServerSearch();
      setSelectedSchoolId(remainingSchools[0]?.id ?? "");
      setPlatformView("students");
      setSchoolDrawerId("");
      setSchoolDeleteTarget(null);
      setSchoolDeleteConfirmation("");
      setSchoolActionSuccess(`Ecole ${school.name} supprimee avec succes.`);
    } catch (error) {
      setSchoolActionError(userFacingError(error, "Suppression ecole impossible."));
    } finally {
      setSchoolDeleteLoading(false);
    }
  }

  useEffect(() => {
    setPlatformLogoDraft(platformLogoUrl);
  }, [platformLogoUrl]);

  async function savePlatformLogo(logoUrl: string) {
    const expected = platformLogoAction === "delete" ? "SUPPRIMER LE LOGO ACTUEL" : "ENREGISTRER LE NOUVEAU LOGO";
    if (platformLogoSavingRef.current || platformLogoConfirmation !== expected || !platformLogoAction) return;
    platformLogoSavingRef.current = true;
    setPlatformLogoSaving(true);
    setPlatformLogoError("");
    try {
      const saved = await savePlatformSettings({
        loginLogoUrl: logoUrl,
        updatedAt: new Date().toISOString(),
      });
      if (!saved) throw new Error("Enregistrement indisponible. Veuillez réessayer.");
      onPlatformLogoSaved(logoUrl);
      setPlatformLogoDraft(logoUrl);
      void applyPlatformLogoAssets();
      setPlatformLogoMessage(logoUrl ? "Logo de l'application enregistré avec succès." : "Logo de l'application supprimé.");
      setPlatformLogoAction(null);
      setPlatformLogoConfirmation("");
    } catch (error) {
      setPlatformLogoError(userFacingError(error, "Enregistrement du logo impossible."));
    } finally {
      platformLogoSavingRef.current = false;
      setPlatformLogoSaving(false);
    }
  }

  function openCreateAdminModal() {
    setAdminSaveError("");
    setEditingAdminId(null);
    setAdminNameDraft(emptyPersonName());
    setAdminEmailEdited(false);
    setAdminPhone("");
    setModalAdminEmail("");
    setModalAdminPassword("");
    setModalAdminPasswordConfirm("");
    setShowModalPassword(false);
    setAdminModalOpen(true);
  }

  // 9/12/2026 : le nom et l'adresse changés par le serveur sont repris tout de suite dans la liste affichée.
  function applySavedAccount(account: ManagedAccount) {
    updateData({ users: data.users.map((item) => (item.id === account.id ? { ...item, name: account.name, email: account.email } : item)) }, { persist: false });
  }

  async function saveAdmin() {
    if (!selectedSchool || !adminFormValid || adminSavingRef.current) return;
    adminSavingRef.current = true;
    setAdminSaving(true);
    setAdminSaveError("");
    try {
      if (editingAdminId) {
        updateData({
          users: data.users.map((item) =>
            item.id === editingAdminId ? { ...item, name: adminName, phone: adminPhone, email: modalAdminEmail } : item,
          ),
          auditLogs: [writeAudit(selectedSchool.id, `Modification de l'administrateur ${adminName}`), ...data.auditLogs],
        });
      } else {
        const adminUser = await provisionSchoolUser({
          role: "school_admin",
          schoolId: selectedSchool.id,
          schoolYearId: selectedSchool.activeSchoolYearId,
          name: adminName,
          ...personNamePayload(adminNameDraft),
          autoEmail: !adminEmailEdited,
          email: modalAdminEmail,
          password: modalAdminPassword,
          phone: adminPhone,
        });
        updateData({ users: [...data.users, adminUser] }, { persist: false });
        setSchoolActionSuccess(`Administrateur « ${adminName} » créé et confirmé par le serveur. Adresse de connexion : ${adminUser.email}.`);
      }
      setAdminModalOpen(false);
    } catch (cause) {
      setAdminSaveError(userFacingError(cause, "Création ou modification impossible."));
    } finally {
      adminSavingRef.current = false;
      setAdminSaving(false);
    }
  }

  async function toggleAdminStatus(admin: AppUser) {
    const nextStatus = admin.status === "inactive" ? "active" : "inactive";
    const label = nextStatus === "inactive" ? "désactiver" : "réactiver";
    if (!confirm(`Confirmer: ${label} ${admin.name} ?`)) return;
    setSchoolActionError("");
    try {
      // Le serveur coupe le compte et révoque les sessions ; l'audit est écrit côté serveur.
      const result = await setSchoolAdminStatus({ schoolId: admin.schoolId ?? "", adminId: admin.id, status: nextStatus });
      updateData({ users: data.users.map((item) => (item.id === admin.id ? { ...item, status: result.status, active: result.status === "active" } : item)) }, { persist: false });
      setSchoolActionSuccess(nextStatus === "inactive" ? `${admin.name} est désactivé et déconnecté.` : `${admin.name} est réactivé.`);
    } catch (error) {
      setSchoolActionError(userFacingError(error, "Changement de statut impossible."));
    }
  }

  function openCurrencyChangeDialog(school: School, currency: "USD" | "CDF") {
    const activeYear = data.schoolYears.find((year) => year.id === school.activeSchoolYearId && year.schoolId === school.id && year.status === "active");
    if (!activeYear) {
      setSchoolActionError("Aucune année scolaire active valide n'est disponible pour ce changement.");
      return;
    }
    if (resolveSchoolYearCurrency(activeYear, school) === currency) return;
    setSchoolActionError("");
    setCurrencyChangeTarget({ school, year: activeYear, currency });
    setCurrencyChangeConfirmation("");
  }

  function closeCurrencyChangeDialog() {
    if (currencyChangeLoading) return;
    setCurrencyChangeTarget(null);
    setCurrencyChangeConfirmation("");
  }

  async function confirmCurrencyChange() {
    if (!currencyChangeTarget || currencyChangeLoading || currencyChangeConfirmation !== "CHANGER LA DEVISE") return;
    setCurrencyChangeLoading(true);
    setSchoolActionError("");
    try {
      const payload = await manageSchool({
        action: "change-currency",
        schoolId: currencyChangeTarget.school.id,
        schoolYearId: currencyChangeTarget.year.id,
        currency: currencyChangeTarget.currency,
        confirmation: currencyChangeConfirmation,
      });
      if (!payload.school || !payload.schoolYear) throw new Error("Réponse de changement de devise incomplète.");
      updateData({
        schools: data.schools.map((item) => item.id === payload.school?.id ? payload.school as School : item),
        schoolYears: data.schoolYears.map((item) => item.id === payload.schoolYear?.id ? payload.schoolYear as SchoolYear : item),
      }, { persist: false });
      setSchoolActionSuccess(`Devise de l'année ${payload.schoolYear.name} enregistrée avec succès.`);
      setCurrencyChangeTarget(null);
      setCurrencyChangeConfirmation("");
    } catch (error) {
      setSchoolActionError(userFacingError(error, "Changement de devise impossible."));
    } finally {
      setCurrencyChangeLoading(false);
    }
  }

  function openSchoolAiAssistantConfirmation(school: School, enabled: boolean) {
    setAiAssistantChangeTarget({ school, enabled });
    setAiAssistantConfirmation("");
    setAiAssistantError("");
  }

  function closeSchoolAiAssistantConfirmation() {
    if (aiAssistantSaving) return;
    setAiAssistantChangeTarget(null);
    setAiAssistantConfirmation("");
    setAiAssistantError("");
  }

  async function confirmSchoolAiAssistantChange() {
    if (!aiAssistantChangeTarget || aiAssistantSaving) return;
    const { school, enabled } = aiAssistantChangeTarget;
    if (!canConfirmAiAssistantChange(aiAssistantConfirmation, enabled)) {
      setAiAssistantError(`Confirmation incorrecte. Saisissez exactement : ${aiAssistantConfirmationPhrase(enabled)}`);
      return;
    }
    setAiAssistantSaving(true);
    setAiAssistantMessage("");
    setAiAssistantError("");
    try {
      const result = await saveSchoolAiAssistantSetting(user, school, { enabled });
      updateData({ schools: data.schools.map((item) => item.id === school.id ? { ...item, aiAssistant: result.aiAssistant } : item), auditLogs: [result.auditLog, ...data.auditLogs] }, { persist: false });
      setAiAssistantMessage(`Assistant IA ${enabled ? "activé" : "désactivé"} pour cette école.`);
      setAiAssistantChangeTarget(null);
      setAiAssistantConfirmation("");
    } catch (error) {
      setAiAssistantError(userFacingError(error, "Modification de l’Assistant IA impossible."));
    } finally {
      setAiAssistantSaving(false);
    }
  }

  async function saveSchoolAiMonthlyLimit(school: School) {
    if (aiAssistantSaving) return;
    const monthlyLimit = Number(aiAssistantMonthlyLimit);
    if (!validateSchoolAiMonthlyLimit(monthlyLimit)) {
      setAiAssistantError("Le quota mensuel doit être un entier compris entre 1 et 1000.");
      return;
    }
    setAiAssistantSaving(true);
    setAiAssistantMessage("");
    setAiAssistantError("");
    try {
      const result = await saveSchoolAiAssistantSetting(user, school, { monthlyLimit });
      updateData({ schools: data.schools.map((item) => item.id === school.id ? { ...item, aiAssistant: result.aiAssistant } : item), auditLogs: [result.auditLog, ...data.auditLogs] }, { persist: false });
      setAiAssistantMessage("Quota mensuel enregistré.");
      typedTextSaved("[aria-label=\"Quota mensuel de l'Assistant IA\"]");
    } catch (error) {
      setAiAssistantError(userFacingError(error, "Enregistrement de la limite impossible."));
    } finally {
      setAiAssistantSaving(false);
    }
  }

  async function confirmSchoolAiQuotaReset() {
    if (!aiQuotaResetTarget || aiAssistantSaving) return;
    const school = aiQuotaResetTarget;
    setAiAssistantSaving(true);
    setAiAssistantMessage("");
    setAiAssistantError("");
    try {
      const result = await resetSchoolAiMonthlyUsage(user, school);
      updateData({ schools: data.schools.map((item) => item.id === school.id ? { ...item, aiAssistant: result.aiAssistant } : item), auditLogs: [result.auditLog, ...data.auditLogs] }, { persist: false });
      setAiAssistantMessage("Utilisation mensuelle réinitialisée à 0.");
      setAiQuotaResetTarget(null);
    } catch (error) {
      setAiAssistantError(userFacingError(error, "Réinitialisation du quota impossible."));
    } finally {
      setAiAssistantSaving(false);
    }
  }

  function openAdminRemovalDialog(admin: AppUser) {
    setAdminRemovalTarget(admin);
    setAdminRemovalConfirmation("");
    setAdminRemovalError("");
  }

  function closeAdminRemovalDialog() {
    if (adminRemovalLoading) return;
    setAdminRemovalTarget(null);
    setAdminRemovalConfirmation("");
    setAdminRemovalError("");
  }

  async function confirmAdminRemoval() {
    if (!adminRemovalTarget || adminRemovalLoading || !canConfirmAdminRemoval(adminRemovalConfirmation)) return;
    const admin = adminRemovalTarget;
    setAdminRemovalLoading(true);
    setAdminRemovalError("");
    try {
      const result = await removeSchoolAdmin({ schoolId: admin.schoolId ?? "", adminId: admin.id, confirmation: adminRemovalConfirmation });
      updateData(
        {
          users: data.users.map((item) => (item.id === admin.id ? markAdminRemoved(item, result.removedAt, user.id) : item)),
          auditLogs: [writeAudit(admin.schoolId, `Retrait de l'administrateur ${admin.name}`), ...data.auditLogs],
        },
        { persist: false },
      );
      setSchoolActionSuccess(`L'administrateur ${admin.name} a été retiré de l'école.`);
      setAdminRemovalTarget(null);
      setAdminRemovalConfirmation("");
    } catch (error) {
      setAdminRemovalError(userFacingError(error, "Retrait de l'administrateur impossible."));
    } finally {
      setAdminRemovalLoading(false);
    }
  }

  function selectSchool(schoolId: string, tab: SchoolDetailTab = "overview") {
    setSelectedSchoolId(schoolId);
    setDetailTab(tab);
    setPlatformView("students");
  }

  async function refreshSchoolQuota(schoolId: string, requestId: number) {
    setAiQuotaLoading(true); setAiQuotaWarning("");
    try {
      const aiAssistant = await loadSchoolAiAssistantSetting(schoolId);
      if (schoolDetailRequestRef.current !== requestId) return;
      if (!aiAssistant) throw new Error("Quota indisponible");
      setAiAssistantMonthlyLimit(String(schoolAiUsageThisMonth(aiAssistant).monthlyLimit));
      updateKnownData({ schools: latestDataRef.current.schools.map((item) => item.id === schoolId ? { ...item, aiAssistant } : item) });
    } catch {
      if (schoolDetailRequestRef.current === requestId) setAiQuotaWarning("Quota non actualisé : dernière valeur connue affichée.");
    } finally {
      if (schoolDetailRequestRef.current === requestId) setAiQuotaLoading(false);
    }
  }

  // Version 1.16.5 : données de chaque école et année déjà ouvertes, gardées pendant la session.
  // Lot SA-4 : ces données sont désormais les nombres et l'historique envoyés par le serveur.
  const schoolDrawerCache = useRef<SchoolDrawerCache>(new Map());
  const lastCounters = useRef(new Map<string, number>());

  function applySchoolDrawerData(key: string, schoolData: SchoolDrawerData) {
    setDrawerDetail({ key, data: schoolData });
    setHistoryError("");
  }

  // Une seule lecture par ouverture : le compteur de changements de l'école et de l'année affichées.
  useSchoolChangeCounter(drawerKey, (key, count) => {
    lastCounters.current.set(key, count);
    const entry = schoolDrawerCache.current.get(key);
    if (counterAsksReload(entry, count) && key === drawerKey && drawerSchool && drawerYear && !schoolDetailLoading) {
      loadSchoolDrawerData(drawerSchool.id, drawerYear.id, { force: true });
    }
  });

  /** « Voir plus » : page suivante de l'historique, ajoutée aux lignes déjà affichées et gardée en mémoire. */
  function loadMoreSchoolHistory() {
    const cursor = drawerData?.history.cursor;
    if (!drawerSchool || !drawerYear || !drawerData || historyLoading || !drawerData.history.hasMore || !cursor) return;
    const key = drawerKey;
    const schoolId = drawerSchool.id;
    setHistoryLoading(true);
    setHistoryError("");
    void loadSchoolHistoryPage(schoolId, drawerYear.id, cursor)
      .then((page) => {
        const entry = schoolDrawerCache.current.get(key);
        if (!entry) return;
        entry.data = { ...entry.data, history: appendSchoolHistoryPage(entry.data.history, page) };
        setDrawerDetail((current) => (current?.key === key ? { key, data: entry.data } : current));
      })
      .catch((cause: unknown) => setHistoryError(loadErrorMessage(cause)))
      .finally(() => setHistoryLoading(false));
  }

  function loadSchoolDrawerData(schoolId: string, schoolYearId: string, options: { force?: boolean } = {}) {
    const requestId = schoolDetailRequestRef.current + 1;
    schoolDetailRequestRef.current = requestId;
    setAiAssistantMessage("");
    setAiAssistantError("");
    setAiAssistantChangeTarget(null);
    setAiAssistantConfirmation("");
    const school = latestDataRef.current.schools.find((item) => item.id === schoolId);
    setAiAssistantMonthlyLimit(String(schoolAiUsageThisMonth(school?.aiAssistant).monthlyLimit));
    selectSchool(schoolId);
    setSchoolDrawerId(schoolId);
    setSchoolDetailError("");
    const key = schoolDrawerKey(schoolId, schoolYearId);
    const cached = schoolDrawerCache.current.get(key);
    if (cached && !needsSchoolDrawerLoad(schoolDrawerCache.current, key, options.force)) {
      // Retour sur une école déjà ouverte : affichage immédiat, aucune lecture (le compteur dira si elle a changé).
      applySchoolDrawerData(key, cached.data);
      setSchoolDetailLoading(false);
      setAiQuotaLoading(false);
      return;
    }
    setSchoolDetailLoading(true);
    void refreshSchoolQuota(schoolId, requestId);
    loadSchoolDrawerDetail(schoolId, schoolYearId)
      .then((schoolData) => {
        if (schoolDetailRequestRef.current !== requestId) return;
        schoolDrawerCache.current.set(key, { data: schoolData, counter: lastCounters.current.get(key) });
        applySchoolDrawerData(key, schoolData);
      })
      .catch((error) => {
        if (schoolDetailRequestRef.current !== requestId) return;
        console.warn("Chargement des données de l'école indisponible.", error);
        setSchoolDetailError("Impossible de charger les données de cette école. Veuillez réessayer.");
      })
      .finally(() => {
        if (schoolDetailRequestRef.current === requestId) {
          setSchoolDetailLoading(false);
        }
      });
  }

  function openSchoolDrawer(schoolId: string) {
    // Lot SA-2b : l'école et ses années ne sont pas chargées à l'ouverture : on les lit au clic, puis on ouvre.
    if (!visibleSchools.some((item) => item.id === schoolId) || !data.schoolYears.some((year) => year.schoolId === schoolId)) {
      setSchoolDrawerLoadingId(schoolId);
      const endLoad = beginLoad();
      void loadPlatformSchoolWithYears(schoolId).then(({ school, schoolYears }) => {
        if (school) mergeKnownSchools([school], schoolYears);
        const yearId = schoolYears.find((year) => year.id === school?.activeSchoolYearId)?.id ?? schoolYears[0]?.id ?? "";
        setDrawerYearId(yearId);
        loadSchoolDrawerData(schoolId, yearId);
      }).catch((cause: unknown) => {
        const message = loadErrorMessage(cause);
        setSchoolActionError(message);
        setSchoolActionRetry({ message, run: () => { setSchoolActionError(""); openSchoolDrawer(schoolId); } });
      })
        .finally(() => { setSchoolDrawerLoadingId(""); endLoad(); });
      return;
    }
    const school = visibleSchools.find((item) => item.id === schoolId);
    const yearId = data.schoolYears.find((year) => year.id === school?.activeSchoolYearId && year.schoolId === schoolId)?.id
      ?? data.schoolYears.find((year) => year.schoolId === schoolId)?.id
      ?? "";
    setDrawerYearId(yearId);
    loadSchoolDrawerData(schoolId, yearId);
  }

  function changeDrawerYear(schoolYearId: string) {
    if (!drawerSchool || !schoolYearId || schoolYearId === drawerYear?.id) return;
    setDrawerYearId(schoolYearId);
    loadSchoolDrawerData(drawerSchool.id, schoolYearId);
  }

  // Petit lot « Boutons Actualiser » : plus de bouton « Actualiser les données de l'école » dans le drawer ;
  // la flèche ronde de l'en-tête oublie les écoles gardées en mémoire et relit celle qui est affichée.
  const drawerRefreshSeen = useRef(headerRefreshToken);
  useEffect(() => {
    if (drawerRefreshSeen.current === headerRefreshToken) return;
    drawerRefreshSeen.current = headerRefreshToken;
    requestStaffChildrenRefresh(); // même signal que la flèche de l'école : « Nouveau message » relit sa liste.
    schoolDrawerCache.current.clear();
    if (drawerSchool && drawerYear) loadSchoolDrawerData(drawerSchool.id, drawerYear.id, { force: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headerRefreshToken]);

  function closeSchoolDrawer() {
    schoolDetailRequestRef.current += 1;
    setAiAssistantChangeTarget(null);
    setAiAssistantConfirmation("");
    setSchoolDrawerId("");
    setSchoolEditTargetId("");
    setSchoolEditError("");
    setDrawerYearId("");
    setBiometricSchoolId("");
    setSchoolDetailLoading(false);
    setSchoolDetailError("");
    resetTerminalForm();
    updateData(
      {
        users: data.users.filter((item) => item.role === "super_admin" || !item.schoolId),
        students: [],
        parents: [],
        feeTypes: [],
        payments: [],
        expenses: [],
        messages: [],
        notifications: [],
        auditLogs: [],
        valves: [],
        disciplineSanctions: [],
      },
      { persist: false },
    );
  }

  const platformTabs = [
    { id: "dashboard" as const, label: "Accueil", icon: LayoutDashboard },
    { id: "students" as const, label: "Écoles", icon: Building2 },
    { id: "coordinations" as const, label: "Coordinations", icon: UsersRound },
    { id: "messages" as const, label: "Messages", icon: MessageSquare },
    { id: "menu" as const, label: "Menu", icon: MenuIcon },
  ];

  function renderPlatformLogoForm() {
    return (
      <>
        <ImageUploadField
          label="Logo affiché sur l'écran de connexion"
          value={platformLogoDraft}
          onChange={(value) => {
            if (!value) setPlatformLogoAction("delete");
            else { setPlatformLogoDraft(value); setPlatformLogoAction(null); }
            setPlatformLogoConfirmation("");
            setPlatformLogoMessage("");
            setPlatformLogoError("");
          }}
          disabled={platformLogoSaving}
          maxWidth={700}
          maxBytes={250 * 1024}
          acceptSvg
          previewFit="contain"
          preview={isCurrentOfficialLogo(platformLogoDraft) ? <AcadeaLogo logoUrl={platformLogoDraft} className="w-32 shrink-0">{null}</AcadeaLogo> : undefined}
        />
        {platformLogoMessage && <p className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{platformLogoMessage}</p>}
        <ErrorNotice error={platformLogoError} />
        {platformLogoAction && <div role="group" aria-label="Confirmer la modification du logo" className="grid gap-3 rounded border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-semibold text-amber-900">Pour confirmer, saisissez exactement : {platformLogoAction === "delete" ? "SUPPRIMER LE LOGO ACTUEL" : "ENREGISTRER LE NOUVEAU LOGO"}</p>
          <input aria-label="Phrase de confirmation du logo" value={platformLogoConfirmation} onChange={(event) => setPlatformLogoConfirmation(event.target.value)} className="input" autoComplete="off" disabled={platformLogoSaving} />
          <ButtonBar className="grid grid-cols-2 gap-2">
            <button type="button" className="secondary-button justify-center" disabled={platformLogoSaving} onClick={() => { setPlatformLogoAction(null); setPlatformLogoConfirmation(""); }}>Annuler</button>
            <button type="button" className="primary-button justify-center disabled:opacity-50" disabled={platformLogoSaving || platformLogoConfirmation !== (platformLogoAction === "delete" ? "SUPPRIMER LE LOGO ACTUEL" : "ENREGISTRER LE NOUVEAU LOGO")} onClick={() => void savePlatformLogo(platformLogoAction === "delete" ? "" : platformLogoDraft)}><ButtonLoading busy={platformLogoSaving} label="Enregistrement du logo…" shortLabel="Enregistrement…">{"Confirmer"}</ButtonLoading></button>
          </ButtonBar>
        </div>}
        <button onClick={() => { if (platformLogoDraft) { setPlatformLogoAction("save"); setPlatformLogoConfirmation(""); setPlatformLogoError(""); } }} className="primary-button w-full justify-center" type="button" disabled={platformLogoSaving || !platformLogoDraft || platformLogoDraft === platformLogoUrl}>
          <CheckCircle2 className="h-4 w-4" /> Enregistrer le logo
        </button>
      </>
    );
  }

  function renderCreateSchoolForm() {
    return (
      <>
        <Field label="Nom de l'école" value={schoolName} onChange={setSchoolName} />
        <p className="text-sm font-semibold text-slate-700">Administrateur</p>
        <PersonNameFields value={mainAdminNameDraft} onChange={setMainAdminNameDraft} />
        <Field label="E-mail admin école" value={adminEmail} onChange={setAdminEmail} type="email" />
        <PasswordField label="Mot de passe admin" value={adminPassword} onChange={setAdminPassword} />
        <label className="grid gap-1 text-sm font-medium text-slate-700">Devise
          <select className="input" value={schoolCurrency} onChange={(event) => setSchoolCurrency(event.target.value as "USD" | "CDF")}>
            <option value="USD">Dollar américain ($)</option>
            <option value="CDF">Franc congolais (FC)</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium text-slate-700">
          Niveau de l'école
          <select className="input" value={schoolLevel} onChange={(event) => changeSchoolLevel(event.target.value as SchoolLevelChoice)}>
            {schoolLevelChoices.map((level) => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        {hasSecondarySection && (
          <fieldset className="grid gap-2 rounded border border-slate-200 p-3">
            <legend className="px-1 text-sm font-semibold text-slate-700">Options scolaires</legend>
            <div className="grid grid-cols-1 gap-2">
              {visibleSchoolOptionChoices.map((option) => (
                <label key={option} className="flex min-w-0 items-center gap-2 rounded bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                  <input type="checkbox" checked={selectedSchoolOptions.includes(option)} onChange={() => toggleSchoolOption(option)} className="h-4 w-4 shrink-0 accent-ink" />
                  <span className="min-w-0 break-words">{option}</span>
                </label>
              ))}
            </div>
            {hasCustomSchoolOption && (
              <label className="grid gap-1 text-sm font-medium text-slate-700">
                Nouvelle option scolaire
                <span className="grid gap-2">
                  <input
                    value={customSchoolOption}
                    onChange={(event) => {
                      setCustomSchoolOption(event.target.value);
                      setCustomOptionPending(false);
                      setCustomOptionConfirmation("");
                      setProvisioningError("");
                    }}
                    className="input"
                    placeholder="Ex. Informatique"
                  />
                  <button type="button" onClick={() => { if (canonicalSchoolOption(customSchoolOption)) { setCustomOptionPending(true); setCustomOptionConfirmation(""); } }} className="secondary-button justify-center" disabled={customOptionSaving}>
                    <Plus className="h-4 w-4" /> Ajouter
                  </button>
                </span>
                {customOptionPending && <span className="grid gap-2 rounded border border-amber-200 bg-amber-50 p-3">
                  <span>Pour enregistrer «&nbsp;{canonicalSchoolOption(customSchoolOption)}&nbsp;» dans le catalogue global, saisissez exactement : {SCHOOL_OPTION_ADD_CONFIRMATION}</span>
                  <input aria-label="Confirmation d'ajout au catalogue global" value={customOptionConfirmation} onChange={(event) => setCustomOptionConfirmation(event.target.value)} className="input" autoComplete="off" disabled={customOptionSaving} />
                  <ButtonBar as="span" className="grid grid-cols-2 gap-2">
                    <button type="button" className="secondary-button justify-center" onClick={() => { setCustomOptionPending(false); setCustomOptionConfirmation(""); }} disabled={customOptionSaving}>Annuler</button>
                    <button type="button" className="primary-button justify-center" onClick={() => void addCustomSchoolOption()} disabled={customOptionSaving || !isSchoolOptionAddConfirmation(customOptionConfirmation)}>Confirmer l'ajout</button>
                  </ButtonBar>
                </span>}
              </label>
            )}
          </fieldset>
        )}
        <ErrorNotice error={catalogError} onRetry={catalogRetry.retry} load="Les options scolaires n'ont pas pu être chargées" />
        <ErrorNotice error={provisioningError} />
        <button
          onClick={createSchool}
          disabled={provisioningLoading || Boolean(personNameDraftProblem(mainAdminNameDraft)) || (hasSecondarySection && hasCustomSchoolOption)}
          className="primary-button w-full justify-center disabled:cursor-not-allowed disabled:opacity-60"
          type="button"
        >
          <Plus className="h-4 w-4" /> <ButtonLoading busy={provisioningLoading} label="Création de l'école…" shortLabel="Création…">{"Créer"}</ButtonLoading>
        </button>
      </>
    );
  }

  // Formulaire d'un terminal : « Ajouter » / « Modifier » dans la liste, « Remplacer » dans sa fenêtre.
  const terminalFormBody = (
              <div ref={terminalFormRef} className="grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
                {/* Formulaire du terminal : ✕ du tiroir et Retour du téléphone le ferment seul (un niveau). */}
                <BackLevel open={!replacingTerminal} close={askCloseTerminalForm} />
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-ink">{editingTerminalId ? "Modifier le terminal" : "Ajouter un terminal"}</h3>
                    <p className="text-sm text-slate-500">Le terminal sera rattaché uniquement à cette école.</p>
                  </div>
                  {!replacingTerminal && <button onClick={askCloseTerminalForm} className="rounded bg-slate-100 p-2 text-slate-500 hover:text-ink" type="button" aria-label="Fermer le formulaire terminal">
                    <X className="h-4 w-4" />
                  </button>}
                </div>
                <div className="grid gap-3" data-terminal-form-fields>
                  <label className="grid gap-1 text-sm font-semibold text-slate-600">
                    Nom du terminal
                    <input value={terminalForm.name} onChange={(event) => setTerminalForm((current) => ({ ...current, name: event.target.value }))} className="input" />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold text-slate-600">
                    Marque
                    <input value={terminalForm.brand} onChange={(event) => setTerminalForm((current) => ({ ...current, brand: event.target.value }))} className="input" />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold text-slate-600">
                    Modèle
                    <input value={terminalForm.model} onChange={(event) => setTerminalForm((current) => ({ ...current, model: event.target.value }))} className="input" />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold text-slate-600">
                    Numéro de série
                    <input value={terminalForm.serialNumber} onChange={(event) => setTerminalForm((current) => ({ ...current, serialNumber: event.target.value }))} className="input" />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold text-slate-600">
                    Identifiant de l'appareil (facultatif)
                    <input value={terminalForm.deviceId} onChange={(event) => setTerminalForm((current) => ({ ...current, deviceId: event.target.value }))} className="input" />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold text-slate-600">
                    Emplacement
                    <input value={terminalForm.location} onChange={(event) => setTerminalForm((current) => ({ ...current, location: event.target.value }))} className="input" placeholder="Entrée principale" />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold text-slate-600">
                    Notes facultatives
                    <textarea value={terminalForm.notes} onChange={(event) => setTerminalForm((current) => ({ ...current, notes: event.target.value }))} className="input min-h-24" />
                  </label>
                </div>
                {/* Petit lot 1.86.2 : « Annuler | Enregistrer le terminal » toujours à 50/50 (même largeur, même hauteur),
                    à toutes les tailles ; le texte passe à la ligne entre les mots au lieu d'être coupé. Téléphone : l'icône au-dessus
                    du texte (à 320 px, « Enregistrer » et l'icône ne tiennent pas côte à côte dans un bouton de 108 px). */}
                <ButtonBar className="grid grid-cols-2 gap-2" data-terminal-form-actions>
                  <button onClick={askCloseTerminalForm} className="secondary-button h-full w-full justify-center whitespace-normal px-2 text-center sm:px-4" type="button">Annuler</button>
                  <button onClick={saveTerminal} className="primary-button h-full w-full flex-col justify-center gap-1 whitespace-normal px-2 text-center sm:flex-row sm:gap-2 sm:px-4" type="button">
                    <CheckCircle2 className="h-4 w-4 shrink-0" /> <span className="min-w-0">Enregistrer le terminal</span>
                  </button>
                </ButtonBar>
              </div>
  );

  return (
    <div className="min-h-screen max-w-full overflow-x-hidden bg-[#f6f8fb] pb-24 text-ink">
      <EnvironmentBanner />
      <div className="min-w-0 pt-[68px]">
        <header className={`fixed inset-x-0 ${showStagingBanner ? "top-9 sm:top-10" : "top-0"} z-20 max-w-full border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur`}>
          <div className="flex w-full min-w-0 flex-col gap-3 px-3 py-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            {/* Ordinateur (1024 px et plus) : le logo est déjà en haut du menu de gauche. Téléphone (moins de 640 px) : pas de logo (11/12/2026, Pacifique). */}
            <div className="hidden h-10 shrink-0 sm:flex items-center lg:hidden">
              <AcadeaLogo logoUrl={platformLogoUrl} className="w-20 sm:w-28">
                <img src={platformLogoUrl || "/acadea-icon.png"} alt="" className="h-10 w-10 object-contain" />
              </AcadeaLogo>
            </div>
            {/* Lot Accueil (5/12/2026) : informations en alternance, comme les écoles (Super admin : « Acadéa »). */}
            <HeaderRotation items={[
              { primary: user.name ? `Bonjour, ${user.name}` : "", secondary: roleLabels[user.role] },
              { primary: "Plateforme Acadéa", secondary: "accueil de la plateforme, sans données des écoles" },
            ]} />
            {/* Lot 25 : actualisation et cloche, comme chez l'Administrateur. */}
            <RefreshArrow onRefresh={() => { setHeaderRefreshToken((value) => value + 1); onRefresh?.(); }} className="h-8 w-8 shrink-0" iconClassName="h-4 w-4" />
            <button type="button" onClick={() => { platformInbox.start(); setMessagingOpen(true); }} className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center text-slate-500 transition hover:text-ink" title="Messagerie" aria-label="Messagerie">
              <Bell className="h-4 w-4" />
              {platformUnread > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold text-white">{platformUnread}</span>}
            </button>
          </div>
          </div>
        </header>
        <PushNotificationPrompt user={user} />
        {messagingOpen && <MessagingDrawerShell onClose={() => setMessagingOpen(false)}><PlatformMessages user={user} section="inbox" inbox={platformInbox} /></MessagingDrawerShell>}

        <main className="grid w-full min-w-0 gap-5 overflow-x-hidden px-3 py-5 sm:px-6 lg:px-8">
          <ErrorNotice error={platformLoadError} onRetry={platformRetry.retry} load="Les chiffres de la plateforme n'ont pas pu être chargés" />
          <ErrorNotice error={allSchoolsError} onRetry={allSchoolsRetry.retry} load="La liste des écoles n'a pas pu être chargée" />
          <ErrorNotice error={schoolActionError} onRetry={schoolActionRetry?.message === schoolActionError ? schoolActionRetry.run : undefined} load={schoolActionRetry?.message === schoolActionError ? "Les données de l'école n'ont pas pu être chargées" : undefined} />
          {schoolActionSuccess && <p className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{schoolActionSuccess}</p>}

          {platformView === "dashboard" && (
            // 10/12/2026 (demande de Pacifique) : 3 cartes par ligne sur téléphone aussi ; plus aucune ligne d'explication sous les cartes.
            // 11/12/2026 (accord de Pacifique) : une icône par carte, dans un petit carré gris clair.
            <div className="sphere-trois"><SphereGrid items={[
              { label: "Écoles", value: platformStats ? totalSchools : undefined, missing: platformLoadError ? "—" : undefined, tone: "turquoise", icon: Building2 },
              { label: "Élèves totalisés", value: platformStats ? totalStudents : undefined, missing: platformLoadError ? "—" : undefined, tone: "bleu", icon: GraduationCap },
              { label: "Parents", value: platformStats ? totalParents : undefined, missing: platformLoadError ? "—" : undefined, tone: "violet", icon: Users },
              { label: "Administrateurs", value: platformStats ? totalAdmins : undefined, missing: platformLoadError ? "—" : undefined, tone: "orange", icon: ShieldCheck },
              // Deux chiffres déjà lus pour les répartitions plus bas : aucune lecture en plus, deux lignes pleines.
              { label: "Coordinations", value: coordinationsLoaded ? coordinations.length : undefined, missing: coordinationLoadError ? "—" : undefined, tone: "indigo", icon: Network },
              { label: "Écoles actives", value: platformStats?.schools.active, missing: platformLoadError ? "—" : undefined, tone: "vert", icon: CircleCheck },
            ]} memory={`plateforme|${user.id}`} /></div>
          )}

          {platformView === "dashboard" && (
            <section className="grid min-w-0 gap-4">
              <ErrorNotice error={coordinationLoadError} onRetry={retryCoordinations} load="Les Coordinations n'ont pas pu être chargées" />
              <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                <PlatformStatusDistributionCard title="Répartition des écoles par statut" description="État global des établissements de la plateforme." total={platformStats?.schools.total ?? "—"} totalLabel={plural(platformStats?.schools.total ?? 0, "école")} items={schoolStatusChart} />
                <PlatformStatusDistributionCard title="Répartition des Coordinations par statut" description="État global des Coordinations de la plateforme." total={coordinationsLoaded ? coordinations.length : "—"} totalLabel={plural(coordinationsLoaded ? coordinations.length : 0, "Coordination")} items={coordinationsLoaded ? coordinationStatusChart : null} />
              </div>
            </section>
          )}

          {platformView === "students" && (
            <section className="grid gap-4">
              <div className="min-w-0 rounded border border-slate-200 bg-white p-4 shadow-sm">
                <div className="grid min-w-0 gap-3">
                  <label className="relative">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} className="input pl-9" placeholder="Rechercher une école..." />
                  </label>
                  <ButtonBar phoneOnly>
                  <FilterSelect icon={Filter} value={statusFilter} onChange={(value) => setStatusFilter(value as typeof statusFilter)}>
                    <option value="all">Tous statuts</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspendue</option>
                  </FilterSelect>
                  <FilterSelect icon={Building2} value={typeFilter} onChange={(value) => setTypeFilter(value as typeof typeFilter)}>
                    <option value="all">Tous types</option>
                    <option value="Maternelle">Maternelle</option>
                    <option value="Primaire">Primaire</option>
                    <option value="CTEB">CTEB</option>
                    <option value="Secondaire">Secondaire</option>
                    <option value="Primaire uniquement">Primaire uniquement</option>
                    <option value="CTEB uniquement">CTEB uniquement</option>
                    <option value="Secondaire uniquement">Secondaire uniquement</option>
                    <option value="Mixte">Mixte</option>
                  </FilterSelect>
                  <FilterSelect icon={ArrowUpDown} value={sortBy} onChange={(value) => setSortBy(value as SchoolSort)}>
                    <option value="az">A-Z</option>
                    <option value="recent">Plus récente</option>
                    <option value="users">Plus d'utilisateurs</option>
                  </FilterSelect>
                  </ButtonBar>
                </div>
              </div>

              <div className="grid min-w-0 gap-3">
                {schoolDrawerLoadingId && <StatusLoading label="Ouverture de l’école…" className="text-sm text-slate-600" />}
                {serverSearch.schools && <p className="text-sm text-slate-600" role="status" data-school-search-total>{schoolCountLabel(serverSearch.total)}{searchIsSlow && <span className="ml-2" data-school-search-slow><StatusLoading inline label="Recherche des écoles…" /></span>}</p>}
                <ErrorNotice error={serverSearch.error} onRetry={serverSearch.retry} load="Les écoles recherchées n'ont pas pu être chargées" />
                {listedSchools.length === 0 && !serverSearch.loading && (
                  <div className="rounded border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                    Aucune école ne correspond aux filtres.
                  </div>
                )}
                {listedSchools.map((school) => (
                  <SchoolSaasCard
                    key={school.id}
                    school={school}
                    label={schoolChoiceLabel(school, [...visibleSchools, ...listedSchools])}
                    selected={school.id === selectedSchool?.id}
                    onSelect={() => openSchoolDrawer(school.id)}
                  />
                ))}
                {serverSearch.hasMore && <button type="button" className="secondary-button justify-center" disabled={serverSearch.loading} onClick={serverSearch.loadMore}><ButtonLoading busy={serverSearch.loading} label="Chargement des écoles…" shortLabel="Chargement…">{`Voir plus (${countLabel(serverSearch.total - (serverSearch.schools?.length ?? 0), "restante")})`}</ButtonLoading></button>}
              </div>
            </section>
          )}

          <KeptTab id="coordinations" active={platformView} visited={visitedViews}>
            <CoordinationManagement schools={visibleSchools} coordinations={coordinations} coordinationsLoaded={coordinationsLoaded} coordinationError={coordinationLoadError} onSchoolUpdated={(school) => updateData({ schools: data.schools.map((item) => item.id === school.id ? school : item) }, { persist: false })} />
          </KeptTab>

          <KeptTab id="messages" active={platformView} visited={visitedViews}>
            <PlatformMessages user={user} section="compose" />
          </KeptTab>

          <KeptTab id="menu" active={platformView} visited={visitedViews}>
            <section className="grid min-w-0 gap-4">
              <PushNotificationSettings user={user} />
              <div className="grid min-w-0 gap-3">
                {/* 10/12/2026 (demande de Pacifique) : chaque outil a le style d'« Apparence » : icône à gauche dans un petit
                    carré gris clair, puis le nom et la description ; plus aucune icône à droite. */}
                <PlatformMenuTool icon={Plus} title="Créer Coordination" description="Créer une Coordination multi-écoles depuis un formulaire sécurisé." onClick={() => setPlatformMenuDrawer("create-coordination")} />
                <PlatformMenuTool icon={Plus} title="Créer une école" description="Ajouter une école et son administrateur principal." onClick={() => setPlatformMenuDrawer("create-school")} />
                <PlatformMenuTool icon={Upload} title="Logo de l'application" description="Gérer le logo affiché sur l'écran de connexion." onClick={() => setPlatformMenuDrawer("logo")} />
                {user.role === "super_admin" && <PlatformMenuTool icon={ImageIcon} title="Image de connexion" description="Changer la photo de l'écran de connexion, avec aperçu ordinateur et téléphone." onClick={() => setPlatformMenuDrawer("login-image")} />}
                <PlatformMenuTool icon={ShieldCheck} title="Contrôle des pièces jointes Valves" description="Suspendre ou réactiver les nouveaux envois de fichiers dans les Valves." onClick={() => setPlatformMenuDrawer("billing-controls")} />
                {user.role === "super_admin" && <PlatformMenuTool icon={Megaphone} title="Campagnes publicitaires" description="Bannières dans l'en-tête des écoles, dates, ciblage et statistiques." onClick={() => setPlatformMenuDrawer("ad-campaigns")} />}
                {/* 22/12/2026 (oui de Pacifique) : Super admin seulement, lecture seule, matricule seul. */}
                {user.role === "super_admin" && <PlatformMenuTool icon={Fingerprint} title="Passages des terminaux" description="Chaque passage de toutes les écoles : matricule, heure, carte ou empreinte, résultat." onClick={() => setPlatformMenuDrawer("terminal-passages")} />}
                {user.role === "super_admin" && <PlatformMenuTool icon={Activity} title="Terminaux et appareils" description="Chaque école et chaque appareil en vert, orange ou rouge : réception, horloge, clé." onClick={() => setPlatformMenuDrawer("terminal-health")} />}
              </div>

              <OwnPasswordEntry email={user.email} />
              <AppearanceSettings />
              <div className="mt-2 border-t border-slate-200 pt-4" aria-label="Session Super Administrateur">
                <LogoutButton onClick={onLogout} />
              </div>
            </section>
          </KeptTab>
        </main>
      </div>

      <MobileBottomNavigation ariaLabel="Navigation Super Administrateur" items={platformTabs} activeId={platformView} onSelect={setPlatformView} maxWidthClass="max-w-2xl" fitLabels trailingItem={showInstallButton ? <InstallPwaNavButton onInstall={onInstallPwa} /> : undefined} />

      {platformMenuDrawer === "create-school" && (
        <AdminDrawer title="Créer une école" width="full" coverNavigation onClose={() => { setPlatformMenuDrawer(null); setCreatedSchool(null); }} closeLabel="Fermer la création d'école">
          {createdSchool ? <div className="grid min-w-0 gap-3" data-created-school>
            <Notice tone="info" role="status">École « {createdSchool.schoolName} » et administrateur principal créés et confirmés par le serveur.</Notice>
            <TerminalEnrollmentPanel schoolId={createdSchool.schoolId} personType="personnel" personId={createdSchool.adminId} administrator />
            <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
              <button type="button" className="secondary-button h-full w-full justify-center whitespace-normal text-center" onClick={() => setCreatedSchool(null)}>Créer une autre école</button>
              <button type="button" className="primary-button w-full justify-center" onClick={() => { setPlatformMenuDrawer(null); setCreatedSchool(null); }}>Fermer</button>
            </ButtonBar>
          </div> : renderCreateSchoolForm()}
        </AdminDrawer>
      )}
      {platformMenuDrawer === "logo" && (
        <AdminDrawer title="Logo de l'application" onClose={() => setPlatformMenuDrawer(null)} closeLabel="Fermer la gestion du logo">
          {renderPlatformLogoForm()}
        </AdminDrawer>
      )}
      {platformMenuDrawer === "login-image" && user.role === "super_admin" && (
        <AdminDrawer title="Image de connexion" onClose={() => setPlatformMenuDrawer(null)} closeLabel="Fermer l'image de connexion">
          <LoginImageDrawer platformLogoUrl={platformLogoUrl} refreshToken={headerRefreshToken} />
        </AdminDrawer>
      )}
      {platformMenuDrawer === "ad-campaigns" && user.role === "super_admin" && (
        <AdminDrawer title="Campagnes publicitaires" width="wide" onClose={() => setPlatformMenuDrawer(null)} closeLabel="Fermer les campagnes publicitaires">
          <AdCampaignsDrawer schools={visibleSchools} coordinations={coordinations} userId={user.id} />
        </AdminDrawer>
      )}
      {platformMenuDrawer === "terminal-passages" && user.role === "super_admin" && (
        <AdminDrawer title="Passages des terminaux" width="wide" onClose={() => setPlatformMenuDrawer(null)} closeLabel="Fermer les passages des terminaux">
          <PlatformPassagesScreen schools={visibleSchools.map((school) => ({ id: school.id, name: school.name }))} refreshToken={headerRefreshToken} />
        </AdminDrawer>
      )}
      {platformMenuDrawer === "terminal-health" && user.role === "super_admin" && (
        <AdminDrawer title="Terminaux et appareils" width="wide" onClose={() => setPlatformMenuDrawer(null)} closeLabel="Fermer les terminaux et appareils">
          <PlatformTerminalsScreen refreshToken={headerRefreshToken} />
        </AdminDrawer>
      )}
      {platformMenuDrawer === "billing-controls" && (
        <AdminDrawer title="Contrôle des pièces jointes Valves" onClose={() => setPlatformMenuDrawer(null)} closeLabel="Fermer le contrôle des pièces jointes Valves">
          <BillingControlsDrawer
            controls={billingControls.controls}
            loading={billingControls.loading}
            error={billingControls.error}
            onRetry={() => void billingControls.refresh()}
            updatedBy={user.id}
            onSetValvesUploadsEnabled={billingControls.setValvesUploadsEnabled}
          />
        </AdminDrawer>
      )}

      {drawerSchool && (
        <AdminDrawer title={drawerSchool.name} onClose={closeSchoolDrawer} closeLabel="Fermer les informations de l'école">
          <div className="grid gap-4">
            <div className="flex min-w-0 items-start gap-3 rounded border border-slate-200 bg-slate-50 p-4">
              <SchoolLogo school={drawerSchool} />
              <div className="min-w-0 flex-1">
                <h2 className="break-words text-lg font-bold text-ink">{drawerSchool.name}</h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  <StatusBadge status={drawerSchool.status} />
                </div>
              </div>
            </div>
            <label className="grid gap-1 rounded border border-slate-200 bg-white p-3 text-sm font-semibold">
              Année scolaire consultée
              <select aria-label="Année scolaire consultée" className="input" value={drawerYear?.id ?? ""} onChange={(event) => changeDrawerYear(event.target.value)}>
                {orderSchoolYears(data.schoolYears.filter((year) => year.schoolId === drawerSchool.id && (year.status === "active" || year.status === "archived")), drawerSchool.activeSchoolYearId).map((year) => (
                  <option key={year.id} value={year.id}>{year.name}{year.status === "archived" ? " — Archivée" : " (année active)"}</option>
                ))}
              </select>
            </label>
            {/* Ordinateur : les 4 onglets, un trait, puis les 4 boutons sur une seule ligne (data-drawer-line, styles.css). */}
            <div className="grid gap-3 rounded border border-slate-200 bg-white p-3 shadow-sm" data-drawer-line>
              {/* Téléphone (25/12/2026) : onglets et boutons sur une seule ligne qui défile. */}
              <ButtonBar phoneOnly>
              <BarGroup className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4" data-line="tabs">
                {(["overview", "info", "admins", "history"] as SchoolDetailTab[]).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setDetailTab(tab)}
                    aria-pressed={detailTab === tab}
                    className={`inline-flex min-w-0 items-center justify-center rounded px-2 py-2 text-center text-xs font-semibold transition sm:px-3 ${
                      detailTab === tab ? "bg-ink text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                    type="button"
                  >
                    {schoolTabLabel(tab)}
                  </button>
                ))}
              </BarGroup>
              <BarGroup className="grid min-w-0 grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4" data-line="actions">
                <button onClick={() => openSchoolEditDrawer(drawerSchool)} className="secondary-button justify-center px-2 text-xs sm:px-3 sm:text-sm" type="button">Modifier</button>
                <button onClick={() => requestSchoolStatusChange(drawerSchool)} className="secondary-button justify-center px-2 text-xs sm:px-3 sm:text-sm" type="button">
                  {drawerSchool.status === "active" ? "Suspendre" : "Réactiver"}
                </button>
                <button onClick={() => openBiometricDrawer(drawerSchool)} className="secondary-button justify-center px-2 text-xs sm:px-3 sm:text-sm" type="button">
                  Terminal biométrique
                </button>
                <button onClick={() => openDeleteSchoolDialog(drawerSchool)} className="inline-flex min-w-0 items-center justify-center rounded bg-red-50 px-2 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 sm:px-3 sm:text-sm" type="button">
                  Supprimer
                </button>
              </BarGroup>
              </ButtonBar>
            </div>
            {schoolDetailLoading && (
              detailTab !== "overview" && <LoadingSkeleton label="Chargement des données de cette école…" shape="cards" count={6} />
            )}
            <ErrorNotice error={schoolDetailError} load="Les données de l'école n'ont pas pu être chargées" />

            {detailTab === "overview" && (
              <div className="grid gap-4">
                <div className="relative">{schoolDetailLoading && <div className="absolute inset-0 overflow-hidden"><LoadingSkeleton label="Chargement des données de cette école…" shape="cards" count={4} /></div>}<div className={schoolDetailLoading ? "invisible" : undefined}><div className="grid gap-3" data-school-overview-stats>
                  <MiniStat label="Élèves" value={drawerStats.students} />
                  <MiniStat label="Parents" value={drawerStats.parents} />
                  <MiniStat label="Administrateurs" value={drawerStats.admins} />
                  <MiniStat label="Total utilisateurs" value={drawerStats.users} />
                </div></div></div>
                <section className="grid gap-3 rounded border border-slate-200 bg-white p-4" aria-labelledby="school-ai-assistant-title">
                  <div className="flex min-w-0 items-start gap-3">
                      <span className="rounded bg-violet-50 p-2 text-violet-700"><Sparkles className="h-5 w-5" /></span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 id="school-ai-assistant-title" className="font-bold text-ink">Assistant IA</h3>
                          <span className={`rounded-full px-3 py-1 text-xs font-bold ${isSchoolAiAssistantEnabled(drawerSchool) ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                            {isSchoolAiAssistantEnabled(drawerSchool) ? "Activé" : "Désactivé"}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-slate-600">Lorsque cette option est désactivée, les utilisateurs du module Secrétaire ne peuvent pas utiliser l’Assistant IA et aucun crédit OpenAI n’est consommé.</p>
                      </div>
                  </div>
                  <button type="button" className={`${isSchoolAiAssistantEnabled(drawerSchool) ? "secondary-button" : "primary-button"} w-full justify-center disabled:cursor-wait disabled:opacity-50`} disabled={aiAssistantSaving} onClick={() => openSchoolAiAssistantConfirmation(drawerSchool, !isSchoolAiAssistantEnabled(drawerSchool))}>
                    {isSchoolAiAssistantEnabled(drawerSchool) ? "Désactiver l’Assistant IA" : "Activer l’Assistant IA"}
                  </button>
                  <div className="grid gap-3 rounded bg-slate-50 p-3">
                    <label className="grid gap-1 text-sm font-semibold text-ink">
                      Quota mensuel
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max="1000"
                          step="1"
                          value={aiAssistantMonthlyLimit}
                          onChange={(event) => {
                            setAiAssistantMonthlyLimit(event.target.value);
                            setAiAssistantError("");
                          }}
                          className="input min-w-0 max-w-32"
                          aria-label="Quota mensuel de l'Assistant IA"
                          disabled={aiAssistantSaving}
                        />
                        <span className="font-normal text-slate-600">utilisations par mois</span>
                      </span>
                    </label>
                    <button
                      type="button"
                      className="primary-button justify-center disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={aiAssistantSaving || !validateSchoolAiMonthlyLimit(Number(aiAssistantMonthlyLimit))}
                      onClick={() => void saveSchoolAiMonthlyLimit(drawerSchool)}
                    >
                      <ButtonLoading busy={aiAssistantSaving} label="Enregistrement de l'assistant…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading>
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded border border-slate-200 bg-white p-3 text-sm text-slate-700">
                    <span><strong>Utilisation ce mois</strong><br />{drawerAiUsage.monthlyUsage} / {drawerAiUsage.monthlyLimit}</span>
                    <IconHintButton label="Remettre à zéro" disabled={aiAssistantSaving || drawerAiUsage.monthlyUsage === 0} onClick={() => setAiQuotaResetTarget(drawerSchool)}><BackToZeroIcon /></IconHintButton>
                  </div>
                  {aiQuotaLoading && <StatusLoading label="Actualisation du quota…" className="text-sm text-slate-600" />}
                  {aiQuotaWarning && <Notice tone="wait" role="alert">{aiQuotaWarning} Fermez puis rouvrez cette fenêtre pour réessayer.</Notice>}
                  {aiAssistantSaving && <StatusLoading label="Enregistrement de l'assistant…" className="text-sm text-slate-500" />}
                  {aiAssistantMessage && <Notice tone="info" role="status">{aiAssistantMessage}</Notice>}
                  <ErrorNotice error={aiAssistantError} />
                </section>
                <div className="rounded bg-slate-50 p-4">
                  <p className="text-sm font-semibold text-ink">Effectif des élèves par classe</p>
                  <p className="mt-1 text-xs text-slate-500">Répartition des élèves inscrits dans les différentes classes de l'établissement.</p>
                  <div className="mt-4 grid gap-3">
                    {drawerClassEnrollment.length === 0 && (
                      <p className="rounded border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
                        Aucun élève actif chargé pour l'année scolaire de cette école.
                      </p>
                    )}
                    {drawerClassEnrollment.map((item) => (
                      <div key={item.label} className="grid gap-1">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="min-w-0 break-words font-semibold text-slate-700">{item.label}</span>
                          <span className="shrink-0 font-bold text-ink">{item.count}</span>
                        </div>
                        <div className="h-3 overflow-hidden rounded-full bg-white">
                          <div className="h-full rounded-full bg-mint" style={{ width: `${Math.max(4, (item.count / maxDrawerClassEnrollment) * 100)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <AuditTimeline logs={drawerLogs.slice(0, 4)} />
              </div>
            )}

            {detailTab === "info" && (
              <div className="grid gap-3" data-school-info-fields>
                <InfoRow label="Nom" value={drawerSchool.name} />
                <div className="grid gap-2"><InfoRow label="Sigle" value={drawerSchool.acronym ?? "-"} /><button type="button" className="secondary-button justify-center" onClick={() => { setSchoolAcronymError(""); setSchoolAcronymTargetId(drawerSchool.id); }}>Modifier le sigle</button></div>
                <InfoRow label="Adresse" value={drawerSchool.address || "-"} />
                <InfoRow label="Téléphone" value={drawerSchool.phone || "-"} />
                <InfoRow label="E-mail" value={drawerSchool.email || "-"} />
                <InfoRow label="Devise" value={drawerSchool.motto?.trim() || "-"} />
                <label className="grid gap-1 rounded bg-slate-50 p-3 text-sm">
                  <span className="font-semibold text-slate-500">Devise monétaire de l'année sélectionnée</span>
                  <select
                    aria-label="Devise monétaire de l'année active"
                    className="input font-semibold"
                    value={resolveSchoolYearCurrency(drawerYear, drawerSchool)}
                    onChange={(event) => openCurrencyChangeDialog(drawerSchool, event.target.value as "USD" | "CDF")}
                    disabled={!drawerYear}
                  >
                    <option value="USD">Dollar américain (USD)</option>
                    <option value="CDF">Franc congolais (CDF)</option>
                  </select>
                  {!drawerYear && <span className="text-xs text-amber-700">Aucune année scolaire disponible.</span>}
                </label>
                <InfoRow label="Niveau de l'école" value={schoolLevelFromConfig(drawerSchool)} />
                <InfoRow label="Statut" value={drawerSchool.status === "active" ? "Active" : drawerSchool.status === "suspended" ? "Suspendue" : "Inactive"} />
                <InfoRow label="Date de création" value={drawerSchool.createdAt ? new Date(drawerSchool.createdAt).toLocaleDateString("fr-FR") : "-"} />
                <InfoRow label="Administrateur principal" value={drawerMainAdmin?.name ?? "-"} />
                <InfoRow label="Niveaux" value={(drawerSchool.educationLevels ?? []).join(", ") || "-"} />
                <div className="grid gap-2 rounded bg-slate-50 p-3 text-sm">
                  <span className="font-semibold text-slate-500">Options scolaires</span>
                  {drawerSchoolOptions.length === 0 && <span>Aucune option</span>}
                  {drawerSchoolOptions.map((option) => <button type="button" key={option} className="secondary-button justify-start text-left" onClick={() => { setOptionRenameSchoolId(drawerSchool.id); setOptionRenameTarget(option); setOptionRenameName(schoolOptionDisplayName(drawerSchool, option)); setOptionRenameConfirmation(""); setOptionRenameError(""); }}>{schoolOptionDisplayName(drawerSchool, option)} <span className="ml-auto text-xs">Renommer</span></button>)}
                  {optionRenameTarget && optionRenameSchoolId === drawerSchool.id && <div role="dialog" aria-label="Renommer une option scolaire" className="grid gap-2 rounded border border-amber-200 bg-white p-3">
                    <p>Nom actuel : <strong>{schoolOptionDisplayName(drawerSchool, optionRenameTarget)}</strong></p>
                    <label className="grid gap-1">Nouveau nom<input className="input" value={optionRenameName} onChange={(event) => setOptionRenameName(event.target.value)} disabled={optionRenameSaving} /></label>
                    <p>Saisissez exactement : <strong>{SCHOOL_OPTION_RENAME_CONFIRMATION}</strong></p>
                    <input aria-label="Confirmation du renommage de l'option" className="input" autoComplete="off" value={optionRenameConfirmation} onChange={(event) => setOptionRenameConfirmation(event.target.value)} disabled={optionRenameSaving} />
                    <ErrorNotice error={optionRenameError} onRetry={() => void saveSchoolOptionName()} retryOnlyIfUseful />
                    <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={optionRenameSaving} onClick={() => { setOptionRenameTarget(""); setOptionRenameSchoolId(""); setOptionRenameConfirmation(""); }}>Annuler</button><button type="button" className="primary-button justify-center" disabled={optionRenameSaving || optionRenameConfirmation !== SCHOOL_OPTION_RENAME_CONFIRMATION || !optionRenameName.trim()} onClick={() => void saveSchoolOptionName()}>Enregistrer</button></ButtonBar>
                  </div>}
                </div>
                <InfoRow label="Type" value={drawerSchool.schoolType ?? "-"} />
                <InfoRow label="Élèves" value={String(drawerStats.students)} />
                <InfoRow label="Parents" value={String(drawerStats.parents)} />
                <InfoRow label="Administrateurs" value={String(drawerStats.admins)} />
                <InfoRow label="Utilisateurs" value={String(drawerStats.users)} />
              </div>
            )}

            {detailTab === "admins" && (
              <div className="grid gap-3">
                <ButtonBar phoneOnly>
                <button
                  onClick={() => {
                    setSelectedSchoolId(drawerSchool.id);
                    openCreateAdminModal();
                  }}
                  className="primary-button justify-center"
                  type="button"
                >
                  <Plus className="h-4 w-4" /> Ajouter un admin
                </button>
                <button onClick={() => setAccountsSchool({ id: drawerSchool.id, name: drawerSchool.name })} className="secondary-button w-full justify-center" type="button" data-open-school-accounts>
                  <UsersRound className="h-4 w-4" /> Comptes et mots de passe
                </button>
                </ButtonBar>
                {drawerAdmins.length === 0 && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun administrateur pour cette école.</p>}
                {drawerAdmins.map((admin) => (
                  <div key={admin.id} className="rounded border border-slate-200 p-3">
                    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">{admin.name}</p>
                        <p className="break-words text-sm text-slate-500">{admin.email}</p>
                        <p className="break-words text-xs text-slate-400">{admin.phone ?? "Téléphone non renseigné"}</p>
                      </div>
                      <StatusPill active={admin.status !== "inactive"} />
                    </div>
                    <ButtonBar className="mt-3 flex flex-wrap gap-2">
                      <button onClick={() => setAccountEdit({ userId: admin.id, schoolName: drawerSchool.name, schoolId: drawerSchool.id, administrator: true })} className="rounded bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700" type="button">
                        Modifier
                      </button>
                      <button onClick={() => void toggleAdminStatus(admin)} className="rounded bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700" type="button">
                        {admin.status === "inactive" ? "Réactiver" : "Désactiver"}
                      </button>
                      <button onClick={() => openAdminRemovalDialog(admin)} className="rounded bg-red-50 px-3 py-2 text-xs font-semibold text-red-700" type="button">
                        Supprimer
                      </button>
                    </ButtonBar>
                  </div>
                ))}
              </div>
            )}

            {detailTab === "history" && (
              <div className="grid gap-3">
                <AuditTimeline logs={drawerLogs} />
                <ErrorNotice error={historyError} onRetry={loadMoreSchoolHistory} load="L'historique de l'école n'a pas pu être chargé" />
                {drawerData?.history.hasMore && (
                  <button type="button" className="secondary-button justify-center" disabled={historyLoading} onClick={loadMoreSchoolHistory} data-school-history-more>
                    <ButtonLoading busy={historyLoading} label="Chargement de l'historique…" shortLabel="Chargement…">{"Voir plus"}</ButtonLoading>
                  </button>
                )}
              </div>
            )}

          </div>
        </AdminDrawer>
      )}

      {schoolEditTarget && (
        <SchoolInformationEditDrawer
          key={schoolEditTarget.id}
          school={schoolEditTarget}
          schoolLevelChoices={schoolLevelChoices}
          saving={schoolEditSaving}
          error={schoolEditError}
          onClose={closeSchoolEditDrawer}
          onSave={(draft, confirmation) => void saveSchoolInformation(draft, confirmation)}
        />
      )}

      {accountsSchool && <SchoolAccountsDrawer key={accountsSchool.id} schoolId={accountsSchool.id} schoolName={accountsSchool.name} onClose={() => setAccountsSchool(null)} onAccountSaved={applySavedAccount} />}
      {accountEdit && <UserAccountDrawer key={accountEdit.userId} userId={accountEdit.userId} context={accountEdit.schoolName} schoolId={accountEdit.schoolId} administrator={accountEdit.administrator} onClose={() => setAccountEdit(null)} onSaved={applySavedAccount} />}

      {schoolAcronymTarget && <SchoolAcronymEditDrawer key={schoolAcronymTarget.id} school={schoolAcronymTarget} saving={schoolAcronymSaving} error={schoolAcronymError} onClose={() => !schoolAcronymSaving && setSchoolAcronymTargetId("")} onSave={(acronym, confirmation) => void saveSchoolAcronym(acronym, confirmation)} />}

      {biometricSchool && (
        <AdminDrawer title="Terminal biométrique" width="full" onClose={closeBiometricDrawer} closeLabel="Fermer les terminaux biométriques">
          <div className="grid min-w-0 gap-4">
            <div className="rounded border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-semibold text-slate-500">École</p>
              <h2 className="mt-1 break-words text-lg font-bold text-ink">{biometricSchool.name}</h2>
              <p className="mt-2 text-sm text-slate-500">Acadéa enregistre et rattache les terminaux compatibles. Aucun secret matériel n'est stocké dans cette interface.</p>
            </div>
            {terminalMessage && <p className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{terminalMessage}</p>}
            <ErrorNotice error={terminalError} onRetry={() => void saveTerminal()} />
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-bold text-ink">Terminaux liés</p>
                <p className="text-sm text-slate-500">{countLabel(biometricSchoolTerminals.length, "terminal enregistré", "terminaux enregistrés")}</p>
              </div>
              <button onClick={openCreateTerminalForm} className="primary-button justify-center" type="button">
                <Plus className="h-4 w-4" /> Ajouter un terminal
              </button>
            </div>

            {terminalFormOpen && !replacingTerminal && terminalFormBody}

            {biometricSchoolTerminals.length === 0 ? (
              <p className="rounded border border-dashed border-slate-300 bg-white p-5 text-center text-sm font-semibold text-slate-500">
                Aucun terminal biométrique enregistré pour cette école.
              </p>
            ) : (
              <div className="grid gap-3">
                {biometricSchoolTerminals.map((terminal) => (
                  <article key={terminal.id} className="rounded border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="grid min-w-0 gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-words font-bold text-ink">{terminal.name}</h3>
                          <BiometricTerminalStatusBadge status={terminal.status} />
                        </div>
                        <p className="mt-1 break-words text-sm font-semibold text-slate-500">{terminal.brand} · {terminal.model}</p>
                      </div>
                      {/* Boutons (demande de Pacifique, 21/12/2026) : les cinq sur une ligne à parts égales si la carte a la
                          place (règle CSS .terminal-actions), sinon 2 / 2 / « Supprimer » seul en dessous. Téléphone
                          (24/12/2026) : barre qui défile, « Supprimer » en dernier et en rouge, avec une question Non / Oui. */}
                      <div className="terminal-actions" data-terminal-actions={terminal.id}>
                        <ButtonBar className="terminal-actions__grid">
                          <button onClick={() => openEditTerminalForm(terminal)} className="terminal-action rounded bg-slate-100 text-xs font-semibold text-slate-700" type="button" data-terminal-edit={terminal.id}>Modifier</button>
                          <button onClick={() => openReplaceTerminal(terminal)} className="terminal-action rounded bg-slate-100 text-xs font-semibold text-slate-700" type="button" data-terminal-replace={terminal.id}>Remplacer</button>
                          {terminal.status === "disabled"
                            ? <button onClick={() => toggleTerminalActive(terminal)} className="terminal-action rounded bg-emerald-50 text-xs font-semibold text-emerald-700" type="button" data-terminal-toggle={terminal.id}>Réactiver</button>
                            : <button onClick={() => toggleTerminalActive(terminal)} className="terminal-action rounded bg-red-50 text-xs font-semibold text-red-700" type="button" data-terminal-toggle={terminal.id}>Désactiver</button>}
                          <button onClick={testTerminalConnection} className="terminal-action rounded bg-slate-100 text-xs font-semibold text-slate-700" type="button" data-terminal-test={terminal.id}>Tester la connexion</button>
                          <button onClick={() => openDeleteTerminalDialog(terminal)} className="terminal-action terminal-actions__delete rounded bg-red-600 text-xs font-semibold text-white hover:bg-red-700" type="button" data-terminal-delete={terminal.id}>Supprimer</button>
                        </ButtonBar>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-3" data-terminal-fields>
                      <InfoRow label="Numéro de série" value={terminal.serialNumber} />
                      <InfoRow label="Identifiant de l'appareil" value={terminal.deviceId || "-"} />
                      <InfoRow label="Emplacement" value={terminal.location || "-"} />
                      <InfoRow label="Identifiant du terminal" value={terminal.terminalId} />
                      <InfoRow label="Date d'ajout" value={new Date(terminal.createdAt).toLocaleDateString("fr-FR")} />
                      <InfoRow label="Dernière synchronisation" value={terminal.lastSyncAt ? formatDateAtHour(terminal.lastSyncAt) : "-"} />
                      {terminal.notes && <InfoRow label="Notes" value={terminal.notes} />}
                    </div>
                    {/* Lot 2 présence (maquette P1 validée par Pacifique) : clé d'Acadéa Sync, vérification, heure du terminal. */}
                    <TerminalSyncPanel terminal={terminal} timeZone={biometricSchool.timeZone} />
                  </article>
                ))}
              </div>
            )}
          </div>
        </AdminDrawer>
      )}

      {aiAssistantChangeTarget && (
        <AdminDrawer
          title={`${aiAssistantChangeTarget.enabled ? "Activation" : "Désactivation"} de l'Assistant IA`}
          onClose={closeSchoolAiAssistantConfirmation}
          closeLabel="Annuler la modification de l'Assistant IA"
        >
          <div className="grid gap-4">
            <Notice tone="wait">
              Vous êtes sur le point de {aiAssistantChangeTarget.enabled ? "d'activer" : "désactiver"} l'Assistant IA pour cette école.<br />
              {aiAssistantChangeTarget.enabled
                ? "Cette opération autorisera les utilisateurs du module Secrétaire à utiliser les fonctionnalités d'intelligence artificielle."
                : "Les utilisateurs du module Secrétaire ne pourront plus utiliser les fonctionnalités d'intelligence artificielle."}
            </Notice>
            <p className="text-sm text-slate-700">
              Pour confirmer cette action, saisissez exactement :<br />
              <strong className="text-ink">{aiAssistantConfirmationPhrase(aiAssistantChangeTarget.enabled)}</strong>
            </p>
            <label className="grid gap-1 text-sm font-medium text-slate-700">
              Phrase de confirmation
              <input
                value={aiAssistantConfirmation}
                onChange={(event) => {
                  setAiAssistantConfirmation(event.target.value);
                  setAiAssistantError("");
                }}
                className="input"
                placeholder={aiAssistantConfirmationPhrase(aiAssistantChangeTarget.enabled)}
                disabled={aiAssistantSaving}
                autoComplete="off"
              />
            </label>
            {aiAssistantConfirmation && !canConfirmAiAssistantChange(aiAssistantConfirmation, aiAssistantChangeTarget.enabled) && (
              <Notice tone="error" role="alert">
                Confirmation incorrecte. Saisissez exactement : {aiAssistantConfirmationPhrase(aiAssistantChangeTarget.enabled)}
              </Notice>
            )}
            <ErrorNotice error={aiAssistantError} />
            <ButtonBar className="grid grid-cols-2 gap-2">
              <button type="button" className="secondary-button justify-center disabled:cursor-not-allowed disabled:opacity-50" disabled={aiAssistantSaving} onClick={closeSchoolAiAssistantConfirmation}>
                Annuler
              </button>
              <button
                type="button"
                className="primary-button justify-center disabled:cursor-not-allowed disabled:opacity-50"
                disabled={aiAssistantSaving || !canConfirmAiAssistantChange(aiAssistantConfirmation, aiAssistantChangeTarget.enabled)}
                onClick={() => void confirmSchoolAiAssistantChange()}
              >
                <ButtonLoading busy={aiAssistantSaving} label="Enregistrement de l'assistant…" shortLabel="Enregistrement…">{"Confirmer"}</ButtonLoading>
              </button>
            </ButtonBar>
          </div>
        </AdminDrawer>
      )}
      {platformMenuDrawer === "create-coordination" && (
        <CoordinationCreateDrawer schools={visibleSchools} onClose={() => setPlatformMenuDrawer(null)} onSuccess={() => setSchoolActionSuccess("Coordination créée.")} />
      )}

      {aiQuotaResetTarget && (
        <AdminDrawer title="Réinitialiser le quota mensuel" onClose={() => !aiAssistantSaving && setAiQuotaResetTarget(null)} closeLabel="Annuler la réinitialisation du quota mensuel">
          <div className="grid gap-4">
            <Notice tone="wait">
              Cette action remettra l’utilisation mensuelle de l’Assistant IA à 0 pour l’école <strong>{aiQuotaResetTarget.name}</strong>.
            </Notice>
            <dl className="grid gap-2 rounded border border-slate-200 bg-white p-3 text-sm">
              <div className="flex justify-between gap-3"><dt>Consommation actuelle</dt><dd className="font-bold">{schoolAiUsageThisMonth(aiQuotaResetTarget.aiAssistant).monthlyUsage}</dd></div>
              <div className="flex justify-between gap-3"><dt>Quota mensuel</dt><dd className="font-bold">{schoolAiUsageThisMonth(aiQuotaResetTarget.aiAssistant).monthlyLimit}</dd></div>
            </dl>
            <p className="text-sm text-slate-700">La limite mensuelle et l’état d’activation de l’Assistant IA resteront inchangés. Aucune autre école ne sera affectée.</p>
            <ButtonBar className="grid grid-cols-2 gap-2">
              <button type="button" className="secondary-button justify-center" disabled={aiAssistantSaving} onClick={() => setAiQuotaResetTarget(null)}>Annuler</button>
              <button type="button" className="primary-button justify-center disabled:cursor-wait disabled:opacity-50" disabled={aiAssistantSaving} onClick={() => void confirmSchoolAiQuotaReset()}><ButtonLoading busy={aiAssistantSaving} label="Réinitialisation du quota…" shortLabel="Réinitialisation…">{"Confirmer la réinitialisation"}</ButtonLoading></button>
            </ButtonBar>
          </div>
        </AdminDrawer>
      )}

      {schoolStatusTarget && (
        <AdminDrawer title={schoolStatusTarget.status === "active" ? "Suspendre l'école" : "Réactiver l'école"} onClose={closeSchoolStatusChange} closeLabel="Annuler le changement de statut">
          <div className="grid gap-3">
            <Notice tone="wait">
              École concernée : <strong>{schoolStatusTarget.name}</strong>. Pour confirmer, saisissez exactement : <strong>{schoolStatusTarget.status === "active" ? "SUSPENDRE CETTE ÉCOLE" : "RÉACTIVER CETTE ÉCOLE"}</strong>
            </Notice>
            <label className="grid gap-1 text-sm font-semibold text-slate-700">Phrase de confirmation
              <input aria-label="Phrase de confirmation du statut de l'école" value={schoolStatusConfirmation} onChange={(event) => setSchoolStatusConfirmation(event.target.value)} className="input" autoComplete="off" disabled={schoolStatusSaving} />
            </label>
            <ErrorNotice error={schoolActionError} />
            <ButtonBar className="grid grid-cols-2 gap-2">
              <button type="button" className="secondary-button justify-center" onClick={closeSchoolStatusChange} disabled={schoolStatusSaving}>Annuler</button>
              <button type="button" className="primary-button justify-center disabled:opacity-50" onClick={() => void changeSchoolStatus()} disabled={schoolStatusSaving || !confirmationMatches(schoolStatusConfirmation, (schoolStatusTarget.status === "active" ? "SUSPENDRE CETTE ÉCOLE" : "RÉACTIVER CETTE ÉCOLE"))}><ButtonLoading busy={schoolStatusSaving} label="Mise à jour du statut de l'école…" shortLabel="Mise à jour…">{"Confirmer"}</ButtonLoading></button>
            </ButtonBar>
          </div>
        </AdminDrawer>
      )}

      {replacingTerminal && terminalFormOpen && (
        <AdminDrawer title="Remplacer le terminal" onClose={askCloseReplaceTerminal} asksBeforeClose closeLabel="Annuler le remplacement du terminal">
          <div className="grid min-w-0 gap-4" data-terminal-replace-dialog>
            <Notice tone="info">
              Le nouveau terminal prendra la place de « {replacingTerminal.name} » ({replacingTerminal.serialNumber}) dans cette école ; l'ancien sera désactivé quand le nouveau sera enregistré ; ses passages et présences sont gardés.
            </Notice>
            <ErrorNotice error={terminalError} />
            {terminalFormBody}
          </div>
        </AdminDrawer>
      )}

      {terminalDeleteTarget && (
        <AdminDrawer title="Supprimer le terminal" onClose={closeDeleteTerminalDialog} closeLabel="Annuler la suppression du terminal">
          <div className="grid min-w-0 gap-4" data-terminal-delete-dialog>
            <Notice tone="error">
              <p lang="fr" className="terminal-suppression-justifiee" data-terminal-delete-warning>
                Le terminal « <span className="[-webkit-hyphens:none] [hyphens:none]">{terminalDeleteTarget.name}</span> » (n° de série <span className="whitespace-nowrap [-webkit-hyphens:none] [hyphens:none]">{terminalDeleteTarget.serialNumber}</span>) et sa clé seront supprimés définitivement. Tous ses passages et toutes les présences déjà enregistrées sont gardés : ils s'afficheront « Terminal supprimé (<span className="whitespace-nowrap [-webkit-hyphens:none] [hyphens:none]">{terminalDeleteTarget.serialNumber}</span>) ».
              </p>
            </Notice>
            <p className="text-sm text-slate-700">
              Pour confirmer, tapez exactement :<br />
              <strong className="text-ink">{TERMINAL_DELETE_PHRASE}</strong>
            </p>
            <label className="grid gap-1 text-sm font-medium text-slate-700">
              Phrase de confirmation
              <input
                value={terminalDeleteConfirmation}
                onChange={(event) => {
                  setTerminalDeleteConfirmation(event.target.value);
                  setTerminalDeleteError(null);
                }}
                className="input"
                placeholder={TERMINAL_DELETE_PHRASE}
                disabled={terminalDeleteLoading}
                autoComplete="off"
                onPaste={(event) => event.preventDefault()}
                data-terminal-delete-input
              />
            </label>
            {terminalDeleteConfirmation && terminalDeleteConfirmation !== TERMINAL_DELETE_PHRASE && (
              <Notice tone="wait">Confirmation incorrecte. Tapez exactement : {TERMINAL_DELETE_PHRASE}</Notice>
            )}
            <ErrorNotice error={terminalDeleteError} />
            <ButtonBar className="grid grid-cols-2 gap-2">
              <button onClick={closeDeleteTerminalDialog} disabled={terminalDeleteLoading} className="secondary-button min-w-0 justify-center disabled:cursor-not-allowed disabled:opacity-50" type="button">
                Non
              </button>
              <button
                onClick={() => void confirmDeleteTerminal()}
                disabled={terminalDeleteLoading || terminalDeleteConfirmation !== TERMINAL_DELETE_PHRASE}
                className="inline-flex min-w-0 items-center justify-center rounded bg-red-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                type="button"
                data-terminal-delete-confirm
              >
                <ButtonLoading busy={terminalDeleteLoading} label="Suppression du terminal…" shortLabel="Suppression…">{"Oui"}</ButtonLoading>
              </button>
            </ButtonBar>
            {/* Sur téléphone, le bouton n'a la place que pour la pastille : la phrase s'écrit aussi en dessous. */}
            {terminalDeleteLoading && <StatusLoading label="Suppression du terminal…" className="text-sm text-slate-600" />}
          </div>
        </AdminDrawer>
      )}

      {schoolDeleteTarget && (
        <AdminDrawer title="Supprimer l'école" onClose={closeDeleteSchoolDialog} closeLabel="Annuler la suppression de l'école">
          <Notice tone="error">
            Cette action supprimera définitivement l'école {schoolDeleteTarget.name} et ses données rattachées. Pour confirmer, saisissez exactement : SUPPRIMER ÉCOLE
          </Notice>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            Phrase de confirmation
            <input
              value={schoolDeleteConfirmation}
              onChange={(event) => {
                setSchoolDeleteConfirmation(event.target.value);
                setSchoolActionError("");
              }}
              className="input"
              placeholder="SUPPRIMER ÉCOLE"
              disabled={schoolDeleteLoading}
            />
          </label>
          {schoolDeleteConfirmation && !confirmationMatches(schoolDeleteConfirmation.trim(), "SUPPRIMER ÉCOLE") && (
            <Notice tone="wait">
              Confirmation incorrecte. Saisissez exactement : SUPPRIMER ÉCOLE
            </Notice>
          )}
          <ButtonBar className="grid grid-cols-2 gap-2">
            <button onClick={closeDeleteSchoolDialog} disabled={schoolDeleteLoading} className="secondary-button justify-center disabled:cursor-not-allowed disabled:opacity-50" type="button">
              Annuler
            </button>
            <button
              onClick={() => void deleteSchool()}
              disabled={schoolDeleteLoading || !confirmationMatches(schoolDeleteConfirmation.trim(), "SUPPRIMER ÉCOLE")}
              className="inline-flex min-w-0 items-center justify-center rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
            >
              <ButtonLoading busy={schoolDeleteLoading} label="Suppression de l'école…" shortLabel="Suppression…">{"Supprimer"}</ButtonLoading>
            </button>
          </ButtonBar>
        </AdminDrawer>
      )}

      {adminModalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <section ref={adminModalRef} className="max-h-[calc(100vh-2rem)] w-full max-w-lg min-w-0 overflow-y-auto rounded border border-slate-200 bg-white p-4 shadow-xl sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-ink">{editingAdminId ? "Modifier administrateur" : "Ajouter administrateur"}</h2>
                <p className="text-sm text-slate-500">{selectedSchool?.name}</p>
              </div>
              <button onClick={askCloseAdminModal} className="rounded bg-slate-100 p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-5 grid gap-3">
              <PersonNameFields value={adminNameDraft} onChange={setAdminNameDraft} />
              <Field label="E-mail" value={modalAdminEmail} onChange={(value) => { setModalAdminEmail(value); setAdminEmailEdited(true); }} type="email" />
              <Field label="Téléphone" value={adminPhone} onChange={setAdminPhone} />
              {!editingAdminId && (
                <>
                  <PasswordField label="Mot de passe" value={modalAdminPassword} onChange={setModalAdminPassword} visible={showModalPassword} onToggle={() => setShowModalPassword(!showModalPassword)} />
                  <PasswordField label="Confirmation" value={modalAdminPasswordConfirm} onChange={setModalAdminPasswordConfirm} visible={showModalPassword} onToggle={() => setShowModalPassword(!showModalPassword)} />
                  <p className={`text-xs font-semibold ${modalAdminPassword.length >= 6 ? "text-mint" : "text-amber-700"}`}>
                    Minimum 6 caractères, confirmation identique.
                  </p>
                </>
              )}
              <ErrorNotice error={adminSaveError} onRetry={() => void saveAdmin()} />
              <button disabled={!adminFormValid || adminSaving} onClick={saveAdmin} className="primary-button justify-center disabled:cursor-not-allowed disabled:opacity-50">
                <CheckCircle2 className="h-4 w-4" /> <ButtonLoading busy={adminSaving} label="Enregistrement de l'administrateur…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading>
              </button>
            </div>
          </section>
        </div>
      )}

      {currencyChangeTarget && (
        <AdminDrawer title="Changer la devise monétaire" onClose={closeCurrencyChangeDialog} closeLabel="Annuler le changement de devise">
          <Notice tone="wait">
            La devise de l'année {currencyChangeTarget.year.name} passera de {resolveSchoolYearCurrency(currencyChangeTarget.year, currencyChangeTarget.school)} à {currencyChangeTarget.currency}. Les montants historiques ne seront ni convertis ni réécrits. Pour confirmer, saisissez exactement : CHANGER LA DEVISE
          </Notice>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            Phrase de confirmation
            <input
              value={currencyChangeConfirmation}
              onChange={(event) => setCurrencyChangeConfirmation(event.target.value)}
              className="input"
              placeholder="CHANGER LA DEVISE"
              disabled={currencyChangeLoading}
            />
          </label>
          {currencyChangeConfirmation && currencyChangeConfirmation !== "CHANGER LA DEVISE" && (
            <Notice tone="error">
              Confirmation incorrecte. Saisissez exactement : CHANGER LA DEVISE
            </Notice>
          )}
          <ButtonBar className="grid grid-cols-2 gap-2">
            <button type="button" className="secondary-button justify-center" onClick={closeCurrencyChangeDialog} disabled={currencyChangeLoading}>Annuler</button>
            <button
              type="button"
              className="primary-button justify-center"
              onClick={() => void confirmCurrencyChange()}
              disabled={currencyChangeLoading || currencyChangeConfirmation !== "CHANGER LA DEVISE"}
            >
              <ButtonLoading busy={currencyChangeLoading} label="Enregistrement de la monnaie…" shortLabel="Enregistrement…">{"Confirmer"}</ButtonLoading>
            </button>
          </ButtonBar>
        </AdminDrawer>
      )}

      {adminRemovalTarget && (
        <AdminDrawer title="Supprimer cet administrateur&nbsp;?" onClose={closeAdminRemovalDialog} closeLabel="Annuler le retrait de l'administrateur">
          <div className="grid gap-4">
            <Notice tone="error">
              Cette action retirera l'accès de cet administrateur à l'école tout en conservant les données historiques associées.
            </Notice>
            <div className="grid gap-1 rounded bg-slate-50 p-3 text-sm">
              <p><span className="font-semibold">Nom :</span> {adminRemovalTarget.name}</p>
              <p><span className="font-semibold">Adresse e-mail :</span> {adminRemovalTarget.email}</p>
              <p><span className="font-semibold">École :</span> {data.schools.find((school) => school.id === adminRemovalTarget.schoolId)?.name ?? "-"}</p>
            </div>
            <p className="text-sm text-slate-700">Pour confirmer, saisissez exactement : <strong>{ADMIN_REMOVAL_CONFIRMATION}</strong></p>
            <label className="grid gap-1 text-sm font-medium text-slate-700">
              Phrase de confirmation
              <input
                value={adminRemovalConfirmation}
                onChange={(event) => setAdminRemovalConfirmation(event.target.value)}
                className="input"
                placeholder="SUPPRIMER ADMINISTRATEUR"
                disabled={adminRemovalLoading}
              />
            </label>
            <ErrorNotice error={adminRemovalError} onRetry={() => void confirmAdminRemoval()} />
            <ButtonBar className="grid grid-cols-2 gap-2">
              <button onClick={closeAdminRemovalDialog} disabled={adminRemovalLoading} className="secondary-button justify-center disabled:cursor-not-allowed disabled:opacity-50" type="button">
                Annuler
              </button>
              <button
                onClick={() => void confirmAdminRemoval()}
                disabled={adminRemovalLoading || !canConfirmAdminRemoval(adminRemovalConfirmation)}
                className="inline-flex items-center justify-center rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                type="button"
              >
                <ButtonLoading busy={adminRemovalLoading} label="Suppression de l'administrateur…" shortLabel="Suppression…">{"Confirmer la suppression"}</ButtonLoading>
              </button>
            </ButtonBar>
          </div>
        </AdminDrawer>
      )}
    </div>
  );
}

/** Outil du Menu du Super admin, même style que « Apparence » (10/12/2026). */
function PlatformMenuTool({ icon: Icon, title, description, onClick }: { icon: LucideIcon; title: string; description: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint">
      <span className="flex min-w-0 items-start gap-3">
        {/* size-10 (40 px, comme h-10 w-10) : toujours gris clair, sans la couleur par famille d'icône (styles.css). */}
        <span className="flex size-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><Icon className="h-5 w-5" /></span>
        <span className="min-w-0">
          <span className="block break-words font-bold text-ink">{title}</span>
          <span className="mt-1 block break-words text-sm text-slate-500">{description}</span>
        </span>
      </span>
    </button>
  );
}

function StatusPill({ active }: { active: boolean }) {
  return <span className={`rounded px-2 py-1 text-xs font-semibold ${active ? "bg-mint/10 text-mint" : "bg-slate-100 text-slate-500"}`}>{active ? "Actif" : "Inactif"}</span>;
}

function FilterSelect({
  icon: Icon,
  value,
  onChange,
  children,
}: {
  icon: typeof BookOpen;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="relative">
      <Icon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <select value={value} onChange={(event) => onChange(event.target.value)} className="input pl-9">
        {children}
      </select>
    </label>
  );
}
