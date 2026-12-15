import { useTrackLoading } from "../../components/ui/loadFailures";
import { RefreshArrow } from "../../components/layout/RefreshArrow";
import { HeaderRotation } from "../../components/layout/HeaderRotation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { syncAppBadge } from "../../utils/appBadge";
import { PushNotificationPrompt } from "../../components/notifications/PushNotificationPrompt";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { collection, doc, documentId, onSnapshot, query, where, type Firestore } from "@firebase/firestore";
import { Banknote, Bell, Building2, GraduationCap, LayoutDashboard, Menu, MessageSquare } from "lucide-react";
import { db } from "../../firebase";
import type { AppUser, Coordination, CoordinationSchool, School, SubCoordination, SubCoordinationSchool } from "../../types";
import { AccessDenied } from "../../components/auth/AccessDenied";
import { MobileBottomNavigation } from "../../components/layout/MobileBottomNavigation";
import { CoordinationDashboard } from "./CoordinationDashboard";
import { CoordinationMessage } from "./CoordinationMessage";
import { CoordinationMenu } from "./CoordinationMenu";
import { CoordinationStudents } from "./CoordinationStudents";
import { CoordinationControl } from "./CoordinationControl";
import { loadCoordinationDashboardReadModel, loadCoordinationChangedSchoolRows, mergeCoordinationChangedSchoolRows, type CoordinationDashboardReadModel } from "../../services/coordinationReadModel";
import { useCoordinationInbox } from "../../hooks/useCoordinationInbox";
import { MessagingDrawerShell } from "../../components/messages/MessagingDrawerShell";
import { MessageDrawerContent } from "../../components/messages/MessageDrawerContent";
import { runRefreshTask } from "../../utils/refreshTask";
import { coordinationSchoolBatches } from "../../services/coordinationSchoolBatches";
import { subscribeCoordinationDashboardUpdates, subscribeCoordinationSummaryUpdates } from "../../services/coordinationDashboardUpdates";
import { coordinationSummaryScreensOn, loadCoordinationSummaryModel, loadSummarySchoolRows, mergeSummaryState } from "../../services/coordinationSummaryModel";
import { summaryWindowKey, type CoordinationSummaryState, type SummaryWindow } from "../../utils/coordinationSummaryFigures";
import { KeptTab } from "../../components/layout/KeptTab";
import { usePrefetchAllocation } from "../../services/feeAllocationStore";
import { useFrozenWhileHidden, useVisitedTabs } from "../../components/layout/keptTabState";
import { HeaderAdBanner } from "../../components/ads/HeaderAd";
import { useHeaderAd } from "../../hooks/useHeaderAd";
import { useAdSuppression } from "../../services/adSuppression";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";

type CoordinationTab = "dashboard" | "students" | "control" | "messages" | "menu";
const emptySupervisionModel: CoordinationDashboardReadModel = { students: [], feeTypes: [], payments: [], expenses: [], personnel: [], schoolYears: [] };

/** École → année active (lot 11). */
function activeYearsBySchool(schools: readonly { id: string; activeSchoolYearId?: string }[]) {
  return Object.fromEntries([...schools].sort((a, b) => a.id.localeCompare(b.id)).map((school) => [school.id, school.activeSchoolYearId ?? ""]));
}

export function CoordinationPortal({ user, onLogout }: { user: AppUser; onLogout: () => void }) {
  const [tab, setTab] = useState<CoordinationTab>("dashboard");
  // Publicité seulement si une campagne vise la Coordination ; jamais sur le Contrôle (paiements).
  useAdSuppression(tab === "control");
  const headerAd = useHeaderAd({ role: user.role, coordinationId: user.coordinationId ?? "" });
  const [coordination, setCoordination] = useState<Coordination | null>(null);
  const [subCoordination, setSubCoordination] = useState<SubCoordination | null>(null);
  const [relations, setRelations] = useState<Array<CoordinationSchool | SubCoordinationSchool>>([]);
  const [schools, setSchools] = useState<School[]>([]);
  // Lot « attente » (6/12/2026) : liste des écoles pas encore reçue = Accueil en attente, jamais un faux « 0 ».
  const [schoolsReady, setSchoolsReady] = useState(false);
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [supervisionModel, setSupervisionModel] = useState<CoordinationDashboardReadModel>(emptySupervisionModel);
  const [supervisionLoading, setSupervisionLoading] = useState(false);
  const [supervisionError, setSupervisionError] = useState("");
  const [loadedSupervisionScope, setLoadedSupervisionScope] = useState("");
  // Lot « lectures » (solution 3) : écoles + années du modèle chargé, et de l'écoute prête.
  const [loadedSupervisionKey, setLoadedSupervisionKey] = useState("");
  const loadedSupervisionKeyRef = useRef("");
  loadedSupervisionKeyRef.current = loadedSupervisionKey;
  const [listenersReadyKey, setListenersReadyKey] = useState("");
  // Lot A, choix A : « summary » seulement si l'interrupteur de bascule est posé pour TOUTES les écoles ;
  // sinon « full » = calcul actuel, inchangé. Décidé avant d'écouter, pour chaque liste d'écoles et d'années.
  const [supervisionMode, setSupervisionMode] = useState<{ key: string; mode: "summary" | "full" }>({ key: "", mode: "full" });
  const supervisionModeRef = useRef(supervisionMode);
  supervisionModeRef.current = supervisionMode;
  const [summaryState, setSummaryState] = useState<CoordinationSummaryState | null>(null);
  const summaryWindowRef = useRef<SummaryWindow | null>(null);
  // Retour au calcul actuel en cours : le Dashboard montre des squelettes, jamais des chiffres partiels.
  const [summaryFallback, setSummaryFallback] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  // Lot 19 : version des données, augmentée à chaque vrai changement (y compris par un autre
  // utilisateur) reçu par l'écoute en temps réel, gardée active pendant toute la session.
  const [dataVersion, setDataVersion] = useState(0);
  const visitedTabs = useVisitedTabs(tab);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  // Un onglet caché garde ses valeurs : il ne se recharge qu’en redevenant visible.
  const studentsToken = useFrozenWhileHidden(tab === "students", refreshToken + dataVersion);
  // Lot lectures 2 : la liste des élèves ne dépend pas des paiements ; elle suit seulement la flèche de l'en-tête.
  const studentsManualToken = useFrozenWhileHidden(tab === "students", refreshToken);
  const controlToken = useFrozenWhileHidden(tab === "control", refreshToken + dataVersion);
  const messagesToken = useFrozenWhileHidden(tab === "messages", refreshToken);
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlightRef = useRef(false);
  const [refreshError, setRefreshError] = useState("");
  const [markReadError, setMarkReadError] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [error, setError] = useState("");
  const errorRetry = useLoadRetry(Boolean(error), () => setError(""));

  useEffect(() => {
    if (!["coordination_admin", "sub_coordination_admin"].includes(user.role) || !user.coordinationId || (user.role === "sub_coordination_admin" && !user.subCoordinationId) || !db) return undefined;
    const database = db as unknown as Firestore;
    const coordinationId = user.coordinationId;
    const stopCoordination = onSnapshot(doc(database, "coordinations", coordinationId), (snapshot) => {
      if (!snapshot.exists() || snapshot.data().status !== "active") { setError("Cette Coordination est inactive ou introuvable."); setCoordination(null); return; }
      setCoordination({ id: snapshot.id, ...snapshot.data() } as Coordination); setError("");
    }, (cause) => setError(loadErrorMessage(cause)));
    const relationCollection = user.role === "sub_coordination_admin" ? "subCoordinationSchools" : "coordinationSchools";
    const relationQuery = user.role === "sub_coordination_admin"
      ? query(collection(database, relationCollection), where("subCoordinationId", "==", user.subCoordinationId!), where("coordinationId", "==", coordinationId), where("active", "==", true))
      : query(collection(database, relationCollection), where("coordinationId", "==", coordinationId), where("active", "==", true));
    let stopSchoolListeners: Array<() => void> = [];
    let relationRevision = 0;
    const stopRelations = onSnapshot(relationQuery, (snapshot) => {
      stopSchoolListeners.forEach((stop) => stop());
      stopSchoolListeners = [];
      const revision = ++relationRevision;
      const nextRelations = snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as CoordinationSchool | SubCoordinationSchool));
      setRelations(nextRelations);
      const schoolIds = [...new Set(nextRelations.map((relation) => relation.schoolId))];
      const chunks = coordinationSchoolBatches(schoolIds, user.role === "sub_coordination_admin");
      const loaded = new Map<number, School[]>();
      setSchools([]);
      setSchoolsReady(chunks.length === 0);
      chunks.forEach((ids, index) => {
        stopSchoolListeners.push(onSnapshot(query(collection(database, "schools"), where(documentId(), "in", ids)), (schoolsSnapshot) => {
          if (revision !== relationRevision) return;
          loaded.set(index, schoolsSnapshot.docs.map((item) => ({ id: item.id, ...item.data() } as School)));
          if (loaded.size === chunks.length) {
            setSchools(chunks.flatMap((_, batchIndex) => loaded.get(batchIndex) ?? []));
            setSchoolsReady(true);
            setError((current) => current === "Impossible de charger les écoles rattachées." ? "" : current);
          }
        }, () => { if (revision === relationRevision) { loaded.delete(index); setSchools([]); setError("Impossible de charger les écoles rattachées."); } }));
      });
      setSelectedSchoolId((current) => current && !nextRelations.some((item) => item.schoolId === current) ? "" : current);
    }, (cause) => setError(loadErrorMessage(cause)));
    const stopSubCoordination = user.role === "sub_coordination_admin" && user.subCoordinationId
      ? onSnapshot(doc(database, "subCoordinations", user.subCoordinationId), (snapshot) => {
        if (!snapshot.exists() || snapshot.data().active !== true || snapshot.data().status !== "active") { setSubCoordination(null); setError("Cette Sous-coordination est inactive ou introuvable."); return; }
        setSubCoordination({ id: snapshot.id, ...snapshot.data() } as SubCoordination);
      }, (cause) => setError(loadErrorMessage(cause)))
      : undefined;
    return () => { relationRevision++; stopSchoolListeners.forEach((stop) => stop()); stopCoordination(); stopRelations(); stopSubCoordination?.(); };
  }, [refreshToken, user.coordinationId, user.role, user.subCoordinationId, errorRetry.token]);

  const activeSchools = useMemo(() => schools.filter((school) => school.status === "active" && relations.some((relation) => relation.schoolId === school.id)), [relations, schools]);
  // Lot « répartition rapide » : « Répartition des frais » préparée (mêmes écoles que le menu).
  // Lot « lectures » (solution 5) : seulement après l'ouverture du Menu, plus à l'ouverture du Dashboard.
  const menuOpened = visitedTabs.includes("menu");
  usePrefetchAllocation(user, menuOpened ? activeSchools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId).map((school) => school.id) : []);
  // Onglets cachés : écoles et école choisie figées (un changement fait ailleurs ne les recharge
  // pas en arrière-plan ; il est pris en compte à leur réouverture).
  const dashboardSchools = useFrozenWhileHidden(tab === "dashboard", activeSchools);
  const dashboardSchoolId = useFrozenWhileHidden(tab === "dashboard", selectedSchoolId);
  const studentsSchools = useFrozenWhileHidden(tab === "students", activeSchools);
  const studentsSchoolId = useFrozenWhileHidden(tab === "students", selectedSchoolId);
  const controlSchools = useFrozenWhileHidden(tab === "control", activeSchools);
  const controlSchoolId = useFrozenWhileHidden(tab === "control", selectedSchoolId);
  const messagesSchoolId = useFrozenWhileHidden(tab === "messages", selectedSchoolId);
  const supervisionScope = useMemo(() => activeSchools.map((school) => school.id).sort().join("|"), [activeSchools]);
  // Année active de chaque école : clé stable, pour ne relancer l'écoute qu'en cas de vrai changement d'année.
  const activeYearsKey = useMemo(() => JSON.stringify(activeYearsBySchool(activeSchools)), [activeSchools]);
  const activeYears = useMemo(() => JSON.parse(activeYearsKey) as Record<string, string>, [activeYearsKey]);
  const supervisionKey = `${supervisionScope}#${activeYearsKey}`;
  const supervisionRequestRef = useRef(0);
  const supervisionScopeRef = useRef(supervisionScope);
  supervisionScopeRef.current = supervisionScope;
  // Ordre des écoles gardé à jour sans recréer le chargement (ni relancer l'écoute) quand une
  // fiche d'école change sans changer la liste des écoles ni leurs années.
  const activeSchoolsRef = useRef(activeSchools);
  activeSchoolsRef.current = activeSchools;
  const inbox = useCoordinationInbox(user, activeSchools, refreshToken);
  useEffect(() => { syncAppBadge(inbox.unreadCount); }, [inbox.unreadCount]);

  useTrackLoading(!error && !schoolsReady || supervisionLoading);
  // Supervision en échec : relance par la flèche ↻, au retour du réseau ou après quelques secondes.
  const supervisionRetry = useLoadRetry(Boolean(supervisionError));
  const loadSupervision = useCallback(async () => {
    if (!supervisionScope) { setSupervisionModel(emptySupervisionModel); setLoadedSupervisionScope(""); return; }
    const requestId = ++supervisionRequestRef.current;
    setSupervisionLoading(true); setSupervisionError("");
    try {
      const summaryWindow = summaryWindowRef.current;
      if (supervisionModeRef.current.mode === "summary" && supervisionModeRef.current.key === `${supervisionScope}#${JSON.stringify(activeYears)}`) {
        const light = summaryWindow ? await loadCoordinationSummaryModel(activeSchoolsRef.current, activeYears, user.role === "sub_coordination_admin", summaryWindow) : null;
        if (requestId !== supervisionRequestRef.current || supervisionScopeRef.current !== supervisionScope) return;
        if (light) {
          setSupervisionModel(light.model); setSummaryState(light.summary); setLoadedSupervisionScope(supervisionScope); setLoadedSupervisionKey(`${supervisionScope}#${JSON.stringify(activeYears)}`);
          return;
        }
        if (summaryWindow) { refuseSummaryRef.current(); return; }
        // Période pas encore connue (Dashboard pas encore affiché) : on attend qu'il la donne.
        return;
      }
      const model = await loadCoordinationDashboardReadModel(activeSchoolsRef.current.map((school) => school.id), user.role === "sub_coordination_admin", activeYears);
      if (requestId === supervisionRequestRef.current && supervisionScopeRef.current === supervisionScope) {
        setSummaryState(null); setSummaryFallback(false);
        setSupervisionModel(model); setLoadedSupervisionScope(supervisionScope); setLoadedSupervisionKey(`${supervisionScope}#${JSON.stringify(activeYears)}`);
      }
    } catch (cause) {
      if (requestId === supervisionRequestRef.current && supervisionScopeRef.current === supervisionScope) setSupervisionError(loadErrorMessage(cause));
      throw new Error("Chargement de la supervision impossible.");
    } finally { if (requestId === supervisionRequestRef.current) setSupervisionLoading(false); }
  }, [activeYears, supervisionScope, user.role]);

  // Solution 1 (lot « lectures ») : un vrai changement dans une école ne relit que CETTE école.
  // Garde-fou : modèle affiché d'une autre liste d'écoles ou d'années, école inconnue, erreur de
  // lecture → relecture complète, comme avant. Gardé dans une référence : l'écoute n'est pas relancée.
  const reloadChangedSchoolsRef = useRef<(schoolIds: string[]) => Promise<void>>(async () => undefined);
  reloadChangedSchoolsRef.current = async (schoolIds: string[]) => {
    const key = `${supervisionScope}#${JSON.stringify(activeYears)}`;
    const scope = supervisionScope.split("|");
    if (loadedSupervisionKeyRef.current !== key || !schoolIds.every((schoolId) => scope.includes(schoolId))) { await loadSupervision(); return; }
    const requestId = ++supervisionRequestRef.current;
    setSupervisionLoading(true); setSupervisionError("");
    if (supervisionModeRef.current.mode === "summary") {
      try {
        const window = summaryWindowRef.current;
        const fresh = window ? await loadSummarySchoolRows(schoolIds, activeYears, window) : null;
        if (requestId !== supervisionRequestRef.current || supervisionScopeRef.current !== supervisionScope || loadedSupervisionKeyRef.current !== key) return;
        if (!fresh) { refuseSummaryRef.current(); return; }
        const order = activeSchoolsRef.current.map((school) => school.id);
        setSupervisionModel((model) => mergeCoordinationChangedSchoolRows(model, fresh, order, activeYears));
        setSummaryState((state) => state ? mergeSummaryState(state, fresh) : state);
      } catch {
        if (requestId === supervisionRequestRef.current) refuseSummaryRef.current();
      } finally { if (requestId === supervisionRequestRef.current) setSupervisionLoading(false); }
      return;
    }
    try {
      const fresh = await loadCoordinationChangedSchoolRows(schoolIds, activeYears);
      if (requestId !== supervisionRequestRef.current || supervisionScopeRef.current !== supervisionScope || loadedSupervisionKeyRef.current !== key) return;
      const order = activeSchoolsRef.current.map((school) => school.id);
      setSupervisionModel((model) => mergeCoordinationChangedSchoolRows(model, fresh, order, activeYears));
    } catch {
      if (requestId === supervisionRequestRef.current) await loadSupervision();
    } finally { if (requestId === supervisionRequestRef.current) setSupervisionLoading(false); }
  };

  // Lot A : choix du mode (1 lecture par école), refait quand la liste des écoles ou leurs années changent.
  useEffect(() => {
    if (!db || !supervisionScope) { setSupervisionMode({ key: supervisionKey, mode: "full" }); return undefined; }
    let cancelled = false;
    void coordinationSummaryScreensOn(activeSchoolsRef.current, activeYears).then((on) => {
      if (!cancelled) setSupervisionMode({ key: supervisionKey, mode: on ? "summary" : "full" });
    });
    return () => { cancelled = true; };
  }, [activeYears, supervisionKey, supervisionScope]);
  const summaryMode = supervisionMode.key === supervisionKey ? supervisionMode.mode : undefined;

  // Garde-fou refusé (résumé incomplet, période trop longue, monnaie inconnue…) : retour au calcul actuel,
  // relu une seule fois quand l'écoute habituelle est prête.
  const refuseSummaryRef = useRef<() => void>(() => undefined);
  refuseSummaryRef.current = () => {
    if (supervisionModeRef.current.mode !== "summary") return;
    supervisionRequestRef.current++;
    setSummaryState(null); setSummaryFallback(true); setSupervisionModel(emptySupervisionModel);
    setListenersReadyKey(""); setLoadedSupervisionScope(""); setLoadedSupervisionKey("");
    setSupervisionMode({ key: supervisionModeRef.current.key, mode: "full" });
  };
  const onSummaryRefused = useCallback(() => refuseSummaryRef.current(), []);
  // Période du Dashboard (dates, jour) : en mode résumés, une nouvelle période relit résumés et opérations.
  const onSummaryWindowChange = useCallback((window: SummaryWindow) => {
    const changed = !summaryWindowRef.current || summaryWindowKey(summaryWindowRef.current) !== summaryWindowKey(window);
    summaryWindowRef.current = window;
    if (changed && supervisionModeRef.current.mode === "summary" && tabRef.current === "dashboard") void loadSupervision().catch(() => undefined);
  }, [loadSupervision]);

  useEffect(() => {
    if (!db || !supervisionScope) return;
    if (!summaryMode) return; // Lot A : mode (résumés ou calcul actuel) pas encore choisi
    // Écoute gardée sur tous les onglets : un changement réel augmente la version (les onglets
    // Élèves et Contrôle se rechargent alors) ; le Dashboard se recharge tout de suite s'il est
    // affiché, sinon à son prochain affichage.
    const onChange = async (hadRealChange: boolean) => {
      // Solution 3 : la première réponse de l’écoute (données déjà présentes) n’est pas un
      // changement et ne relit plus rien (le chargement attend cette réponse, voir plus bas).
      if (!hadRealChange) return;
      setDataVersion((value) => value + 1);
      if (tabRef.current === "dashboard") await loadSupervision();
      else setLoadedSupervisionScope("");
    };
    // Solution 1 : même chose, mais le Dashboard affiché ne relit que les écoles qui ont changé.
    const reload = Object.assign(onChange, { forSchools: async (changedSchoolIds: string[]) => {
      setDataVersion((value) => value + 1);
      if (tabRef.current === "dashboard") await reloadChangedSchoolsRef.current(changedSchoolIds);
      else setLoadedSupervisionScope("");
    } });
    const listenKey = `${supervisionScope}#${JSON.stringify(activeYears)}`;
    const onReady = () => {
      // Écoute relancée alors que le modèle de ces écoles est déjà affiché : un changement a pu
      // passer entre l'ancienne et la nouvelle écoute, on relit (au moindre doute, tout).
      if (loadedSupervisionKeyRef.current === listenKey) void onChange(true).catch(() => undefined);
      setListenersReadyKey(listenKey);
    };
    if (summaryMode === "summary") {
      return subscribeCoordinationSummaryUpdates(db as unknown as Firestore, supervisionScope.split("|"), reload,
        (cause) => setSupervisionError(loadErrorMessage(cause)),
        activeYears, onReady);
    }
    return subscribeCoordinationDashboardUpdates(db as unknown as Firestore, supervisionScope.split("|"),
      user.role === "sub_coordination_admin", reload,
      (cause) => setSupervisionError(loadErrorMessage(cause)),
      activeYears, onReady);
  }, [activeYears, loadSupervision, summaryMode, supervisionScope, user.role]);

  useEffect(() => {
    if (supervisionScope) return;
    supervisionRequestRef.current++;
    setSupervisionModel(emptySupervisionModel);
    setLoadedSupervisionScope("");
    setLoadedSupervisionKey("");
    setSupervisionLoading(false);
  }, [supervisionScope]);

  useEffect(() => {
    if (tab !== "dashboard" || !supervisionScope || (loadedSupervisionScope === supervisionScope && loadedSupervisionKey === supervisionKey)) return;
    // Solution 3 : on lit seulement quand l'écoute a reçu ses premières réponses ; ainsi rien
    // de ce qui arrive entre la lecture et l'écoute n'est perdu, sans lire deux fois.
    if (db && listenersReadyKey !== supervisionKey) return;
    void loadSupervision().catch(() => undefined);
  }, [listenersReadyKey, loadSupervision, loadedSupervisionKey, loadedSupervisionScope, supervisionKey, supervisionScope, tab, supervisionRetry.token]);

  async function refreshCoordination() {
    setRefreshError("");
    await runRefreshTask({
      lock: refreshInFlightRef,
      setRefreshing,
      load: async () => {
        if (tab === "dashboard") await loadSupervision();
        return true;
      },
      // The dashboard was just reloaded above. Re-subscribing the school
      // listeners here briefly clears activeSchools and flashes zero totals.
      // Other tabs still need their refresh token to reload their own data.
      apply: () => { if (tab !== "dashboard") setRefreshToken((value) => value + 1); },
      onError: (cause) => setRefreshError(loadErrorMessage(cause)),
    });
  }

  function openNotifications() {
    setNotificationsOpen(true); setMarkReadError("");
    void inbox.markAllRead().catch(() => setMarkReadError("Impossible de marquer les notifications comme lues."));
  }

  if (!["coordination_admin", "sub_coordination_admin"].includes(user.role) || !user.coordinationId || (user.role === "sub_coordination_admin" && !user.subCoordinationId)) return <AccessDenied onLogout={onLogout} />;
  const tabs = [
    { id: "dashboard" as const, label: "Accueil", icon: LayoutDashboard },
    { id: "students" as const, label: "Élèves", icon: GraduationCap },
    { id: "control" as const, label: "Contrôle", icon: Banknote },
    { id: "messages" as const, label: "Message", icon: MessageSquare },
    { id: "menu" as const, label: "Menu", icon: Menu },
  ];
  const isSubCoordinator = user.role === "sub_coordination_admin";
  const institutionName = isSubCoordinator
    ? subCoordination?.circumscription ? `Sous-coordination — ${subCoordination.circumscription}` : "Sous-coordination"
    : coordination?.name ?? "Coordination";

  return <main className="h-screen min-w-0 max-w-full overflow-x-hidden overflow-y-auto bg-[#F5F7FB] pb-24 text-ink">
    <header data-testid="coordination-institution-band" className="sticky top-0 z-20 w-full border-b border-slate-200 bg-white py-2 shadow-sm" style={headerAd ? { paddingTop: 6, paddingBottom: 8 } : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4">
        {/* Lot Accueil (5/12/2026) : ligne compacte comme les écoles ; informations en alternance (HeaderRotation). */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div data-testid="coordination-institution-logo" className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100`}>{coordination?.logoUrl ? <img src={coordination.logoUrl} alt={`Logo ${coordination.name}`} className="h-full w-full object-contain"/> : <Building2 className="h-6 w-6 text-blue-700"/>}</div>
          <h1 className="sr-only">{institutionName}</h1>
          <HeaderRotation primaryClassName="text-sm sm:text-base" items={[
            { primary: `Bonjour, ${user.name}`, secondary: isSubCoordinator ? "Sous-coordinateur" : "Coordinateur principal" },
            { primary: institutionName, secondary: [isSubCoordinator && coordination?.name ? `Coordination : ${coordination.name}` : "", coordination?.code ? `Code Coordination : ${coordination.code}` : ""].filter(Boolean).join(" · ") },
            // 11/12/2026 (Pacifique) : l'adresse seule, le(s) téléphone(s) seuls, puis l'e-mail, chacun sur sa propre étape.
            { primary: coordination?.address },
            { primary: coordination?.phone },
            { primary: coordination?.email },
          ]} /* 11/12/2026 : chaque information sur une seule ligne, « … » si trop longue (comme les écoles). */ />
        </div>
        <div data-testid="coordination-institution-actions" className="flex shrink-0 items-center gap-2">
          <RefreshArrow onRefresh={refreshCoordination} refreshing={refreshing} className="h-9 w-9 rounded hover:bg-slate-100" iconClassName="h-4 w-4" />
          <button type="button" onClick={openNotifications} disabled={activeSchools.length === 0} className="relative inline-flex h-9 w-9 items-center justify-center rounded text-slate-500 transition hover:bg-slate-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50" aria-label="Boîte à Messagerie" title="Boîte à Messagerie"><Bell className="h-4 w-4"/>{inbox.unreadCount > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold text-white">{inbox.unreadCount}</span>}</button>
        </div>
      </div>
      {headerAd && <div className="mt-1.5 px-4"><HeaderAdBanner ad={headerAd}/></div>}
    </header>
    <PushNotificationPrompt user={user} />
    <section data-testid="coordination-content" className="grid gap-4 px-4 py-5">
      {!supervisionError && <ErrorNotice error={refreshError} onRetry={refreshCoordination} load="Les dernières données n'ont pas pu être chargées" />}
      {markReadError && <Notice tone="error" role="alert">{markReadError}</Notice>}
      <ErrorNotice error={inbox.error} onRetry={inbox.retry} load="Les messages et notifications n'ont pas pu être chargés" />
      {tab !== "dashboard" && tab !== "control" && tab !== "students" && <div className="rounded border border-blue-100 bg-blue-50 p-4 text-sm"><b>École</b><select className="input mt-2 w-full" aria-label="Filtrer par école" value={selectedSchoolId} onChange={(event) => setSelectedSchoolId(event.target.value)}><option value="">{user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"} ({activeSchools.length})</option>{activeSchools.map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, activeSchools)}</option>)}</select></div>}
      <ErrorNotice error={error} onRetry={errorRetry.retry} load="Les écoles de la Coordination n'ont pas pu être chargées" />
      {coordination && <KeptTab id="dashboard" active={tab} visited={visitedTabs}><CoordinationDashboard coordination={coordination} schools={dashboardSchools} selectedSchoolId={dashboardSchoolId} onSchoolChange={setSelectedSchoolId} user={user} model={supervisionModel} loading={!schoolsReady || supervisionLoading || loadedSupervisionScope !== supervisionScope} loadError={supervisionError} onRetry={supervisionRetry.retry} summary={summaryMode === "summary" ? summaryState : null} summaryFallback={summaryFallback} onSummaryWindowChange={onSummaryWindowChange} onSummaryRefused={onSummaryRefused} /></KeptTab>}
      {coordination && <KeptTab id="students" active={tab} visited={visitedTabs}>
        <CoordinationStudents user={user} coordination={coordination} schools={studentsSchools} selectedSchoolId={studentsSchoolId} onSchoolChange={setSelectedSchoolId} manualRefreshToken={studentsManualToken} refreshToken={studentsToken} active={tab === "students"}/>
      </KeptTab>}
      {coordination && <KeptTab id="control" active={tab} visited={visitedTabs}>
        <CoordinationControl user={user} coordination={coordination} schools={controlSchools} selectedSchoolId={controlSchoolId} onSchoolChange={setSelectedSchoolId} refreshToken={controlToken} active={tab === "control"}/>
      </KeptTab>}
      <KeptTab id="messages" active={tab} visited={visitedTabs}><CoordinationMessage schools={activeSchools} schoolId={messagesSchoolId} refreshToken={messagesToken}/></KeptTab>
      {tab === "menu" && <PushNotificationSettings user={user} />}
      {tab === "menu" && coordination && (
        <CoordinationMenu
          coordination={coordination}
          schools={activeSchools}
          selectedSchoolId={selectedSchoolId}
          onSchoolChange={setSelectedSchoolId}
          principalCoordinatorName={user.name}
          user={user}
          subCoordination={subCoordination}
          onLogout={onLogout}
          refreshToken={refreshToken}
        />
      )}
    </section>
    {notificationsOpen && activeSchools[0] && <MessagingDrawerShell onClose={() => setNotificationsOpen(false)}><MessageDrawerContent user={user} data={{ users: [] }} yearData={{ auditLogs: [], messages: inbox.messages, notifications: inbox.notifications, parents: [], students: [], users: [] }} school={activeSchools[0]} notifications={inbox.notifications} realtimeMessages={inbox.messages} roleLabels={{ super_admin: "Super Administrateur", coordination_admin: "Coordinateur", sub_coordination_admin: "Sous-coordinateur", school_admin: "Administrateur", cashier: "Caissier", discipline_director: "Directeur de discipline", study_director: "Directeur des études", secretary: "Secrétaire", teacher: "Enseignant", parent: "Parent", pedagogical_advisor: "Conseiller pédagogique", orientation_advisor: "Conseiller d'orientation" }}/></MessagingDrawerShell>}
    <MobileBottomNavigation ariaLabel="Navigation Coordination" items={tabs} activeId={tab} onSelect={setTab} maxWidthClass="max-w-4xl" />
  </main>;
}
