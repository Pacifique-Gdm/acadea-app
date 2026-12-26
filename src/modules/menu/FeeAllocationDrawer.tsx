import { countLabel } from "../../utils/plural";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { TreeArrowName } from "./TreeArrowName";
import { ChartPie } from "lucide-react";
import { AdminDrawer, LoadingSkeleton } from "../../components/ui";
import type { AppUser, School } from "../../types";
import type { FeeAllocationConfig, FeeAllocationRubric, FeeAllocationVersion } from "../../types/feeAllocation";
import { AllocationApiError, allocationRequest, createRubric, loadAllocationVersions, loadAllocationWorkspace, loadRubricCatalog, saveAllocationDrafts, type AllocationCatalogRubric, type AllocationWorkspace, type SaveAllocationDrafts } from "../../services/feeAllocation";
import { RubricCatalogPanel } from "./RubricCatalogPanel";
import { RubricSubRubricsAccess } from "./SubRubricsPanel";
import { SubRubricDetail } from "./SubRubricDetail";
import { BUTTON_ROW } from "./FeeAllocationSharing";
import { allocationSnapshotIsCurrent, loadAllocationSnapshot, markAllocationAccess, peekAllocationSnapshot, pendingAllocationSnapshot, rememberAllocationUse } from "../../services/feeAllocationStore";
import { SharingTab } from "./FeeAllocationSharing";
import { shareLineNames, useAllocationShares } from "./feeAllocationSharingState";
import { loadMySharedRubrics } from "../../services/feeAllocation";
import { validateFeeAllocationRubrics } from "../../../api/_lib/feeAllocationMath.js";
import { CHILD_LINES_LEGEND, SUB_LINES_LEGEND, allocationTreeView, treeCurrencyLabel, totalCurrencyLabel, treePercent, withCatalogNames, withModelStatus, MODEL_PENDING_LINE, allocationClassLabel, joinLabel, allocationConfigured, noAllocationConfigured, allocationFilterChoices, allocationTotals, allocationFinancialTotals, buildAllocationTables, projectAllocations, unavailableAllocation, type AllocationFilter, type AllocationRow, type AllocationSubLine } from "../../utils/feeAllocationView";
import { formatCurrencyMoney as currencyMoney, formatSignedCurrencyMoney as signedCurrencyMoney, type SchoolCurrency } from "../../utils/currency";
import { StickyScrollGroup, StickyScrollTable } from "./StickyScrollTable";
import { markedRowKey, toggleMarkedRow } from "./allocationRowMark";
import { withHiddenZeroLines } from "./allocationHiddenLines";

// Petit lot d'affichage 1.53.2 : à l'écran, l'espace des milliers reste visible (« 889 497,00 » et non « 889497,00 ») :
// l'espace fine du format français est remplacée par une espace insécable normale. Le PDF ne change pas.
const wideSpaces = (text: string) => text.replace(/\u202f/g, "\u00a0");
const formatCurrencyMoney = (value: number, currency: SchoolCurrency) => wideSpaces(currencyMoney(value, currency));
const formatSignedCurrencyMoney = (value: number, currency: SchoolCurrency) => wideSpaces(signedCurrencyMoney(value, currency));
import { toMoneyMinor } from "../../utils/money";
import { renderAcadPdfPreview } from "../../utils/pdf";
import { feeAllocationPdfSections } from "../../utils/feeAllocationPdf";
import { AllocationStatusBadge, allocationIsActive } from "./AllocationStatusBadge";
import { FeeAllocationActivation } from "./FeeAllocationActivation";
import { useAllocationChangeCounters } from "../../services/feeAllocationChangeCounter";
import { AllocationActionButton as Action } from "./AllocationActionButton";
import { allAllocationChoiceLabel } from "./allocationChoiceLabel";

// Petit lot 2 (10/12/2026) : à 320, « Tous les frais » était coupé en « Tou… » dans la barre (qui reste sur une ligne,
// décision 1.15.2). Sous 640 px, la liste dit « Tous » / « Toutes » à côté du filtre « Frais » / « Classe ».
const NARROW_QUERY = "(max-width: 639px)";
function useNarrowScreen() {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return narrow;
}
import { SocialLinesEditor, SocialPartEditor } from "./FeeAllocationSocialPart";
import { socialPartRubrics, type SocialPartLine } from "./feeAllocationSocialPartPreview";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { AllocationModelCard, AllocationModelScreen } from "./FeeAllocationModel";
import { useAllocationModel } from "./feeAllocationModelState";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { CoordinationModelBanner, useCoordinationModelStatus } from "./CoordinationModelBanner";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { StatusLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

/** Version 1.15.2 : description sous le bouton du Menu, comme les autres entrées. */
export const FEE_ALLOCATION_MENU_DESCRIPTION = "Parts des frais par rubrique, encaissements et dépenses.";
const roles = new Set(["school_admin", "cashier", "coordination_admin", "sub_coordination_admin"]);
/** Lot « Deux onglets » : le personnel voit le drawer seulement si une rubrique lui est partagée. */
const staffRoles = new Set(["discipline_director", "study_director", "secretary", "teacher", "pedagogical_advisor", "orientation_advisor"]);
const myShares = new Map<string, Promise<string[]>>();
/** Dernière réponse reçue pour ce compte : l'outil est à sa place dès l'ouverture du Menu (25/12/2026). La vérification repart quand même. */
const SHARED_KEY = "acadea-repartition-partagee:";
const lastShared = {
  get(uid: string) { try { const value = localStorage.getItem(SHARED_KEY + uid); return value === null ? undefined : value === "1"; } catch { return undefined; } },
  set(uid: string, shown: boolean) { try { localStorage.setItem(SHARED_KEY + uid, shown ? "1" : "0"); } catch { /* sans stockage : l'outil arrive après la réponse */ } },
};
/** Réponse demandée une fois dès la connexion, avant l'ouverture du Menu (Secrétaire). */
const prepared = new Set<string>();
export async function prepareAllocationVisibility(user: AppUser) {
  if (!staffRoles.has(user.role) || prepared.has(user.id)) return;
  prepared.add(user.id);
  const answer = await loadMySharedRubrics().catch(() => undefined);
  if (answer) lastShared.set(user.id, answer.rubricIds.length + (answer.lineKeys ?? []).length > 0);
}
function useHasSharedRubrics(user: AppUser) {
  const staff = staffRoles.has(user.role);
  const [shared, setShared] = useState<boolean | null>(staff ? lastShared.get(user.id) ?? null : false);
  useEffect(() => {
    if (!staff) return;
    let alive = true;
    // Vérifié à chaque affichage du Menu : un partage retiré fait disparaître le drawer.
    // Lot « Arbre complet » : une seule ligne partagée suffit pour voir le drawer.
    const pending = loadMySharedRubrics().then((r) => [...r.rubricIds, ...(r.lineKeys ?? [])]).catch(() => null);
    myShares.set(user.id, pending.then((ids) => ids ?? []));
    // Réponse ratée (réseau) : la dernière réponse connue reste ; le contenu, lui, est toujours vérifié par le serveur.
    void pending.then((ids) => { if (ids) lastShared.set(user.id, ids.length > 0); if (alive) setShared(ids ? ids.length > 0 : lastShared.get(user.id) ?? false); });
    return () => { alive = false; };
  }, [staff, user.id]);
  return shared;
}
/** La Répartition est-elle montrée à cette personne ? (rôle de gestion, ou au moins une rubrique partagée). Sert à ne pas compter un outil vide dans le Menu. */
export function useFeeAllocationVisible(user: AppUser) {
  const shared = useHasSharedRubrics(user);
  return roles.has(user.role) || shared === true;
}
/**
 * Menu du personnel stable dès son premier affichage (26/12/2026) : `ready` attend la réponse, au plus ce délai, puis le Menu
 * s'affiche sans la Répartition. Une réponse positive arrivée pendant que le Menu est affiché ne déplace rien : l'outil est à sa
 * place à l'ouverture suivante. Un partage retiré, lui, disparaît tout de suite.
 */
export const ALLOCATION_MENU_WAIT_MS = 2_500;
export function useFeeAllocationMenu(user: AppUser, menuOpen: boolean) {
  const shared = useHasSharedRubrics(user);
  const manager = roles.has(user.role);
  const waiting = !manager && menuOpen && shared === null;
  const [late, setLate] = useState(false);
  const [atOpening, setAtOpening] = useState<boolean | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setLate(true), ALLOCATION_MENU_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  const ready = !waiting || late;
  if (!menuOpen && atOpening !== null) setAtOpening(null);
  else if (menuOpen && ready && atOpening === null) setAtOpening(shared === true);
  return { ready, visible: manager || (shared === true && atOpening !== false) };
}
const newId = () => crypto.randomUUID().replaceAll("-", "");
/** Lot « Arbre complet » : dans l'arbre, le nom de la ligne sans son pourcentage (il est dans la colonne « % »). */
// Petit lot 1.53.4 : le nom est dans son propre élément, seul souligné (pas l'espace après la flèche ; voir styles.css).
const treeLabel = (sub: AllocationSubLine, rows: AllocationRow[]) => <span data-tree-name>{allocationTreeView(rows) && sub.tree ? sub.tree.label : sub.name}</span>;
/** Texte gris simple sous une ligne qui regroupe des lignes du modèle. */
const mergedNote = (sub: AllocationSubLine, rows: AllocationRow[]) => !allocationTreeView(rows) || !sub.tree ? null : <>
  {sub.tree.modelName && <span className="ml-1 inline-block text-xs text-slate-500" data-model-name>(modèle : {sub.tree.modelName})</span>}
  {sub.tree.merged && <span className="block text-[11px] text-slate-500" data-merged-lines><span className="inline-block">regroupe : {sub.tree.merged.replace(/ %/g, "\u00a0%")}</span></span>}</>;
const message = (cause: unknown) => userFacingError(cause, "Répartition indisponible.");
/** Durée maximale de la vérification des montants affichés (11/12/2026). */
export const ALLOCATION_CHECK_TIMEOUT_MS = 20_000;
type Props = { user: AppUser; schools: School[]; selectedSchoolId?: string; onSchoolChange?: (id: string) => void; institution?: School; trigger?: MenuToolTrigger };
export function FeeAllocationEntry({ user, schools, selectedSchoolId = "", onSchoolChange, institution, trigger }: Props) {
  const [open, setOpen] = useState(false);
  const shared = useHasSharedRubrics(user);
  if (!roles.has(user.role) && !shared) return null;
  const selected = schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId);
  return <>
    {trigger ? trigger(() => setOpen(true)) : <button type="button" aria-label="Répartition des frais" aria-describedby="menu-repartition-description" className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-mint" onClick={() => setOpen(true)}>
      <span className="flex min-w-0 items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><ChartPie className="h-5 w-5" /></span><span className="min-w-0"><span className="block break-words font-bold text-ink">Répartition des frais</span><span id="menu-repartition-description" className="mt-1 block break-words text-sm text-slate-500">{FEE_ALLOCATION_MENU_DESCRIPTION}</span></span></span>
    </button>}
    {open && <AdminDrawer title="Répartition des frais" closeLabel="Fermer Répartition des frais" width="wide" onClose={() => setOpen(false)}
      toolbar={onSchoolChange && <label className="grid gap-1 text-sm">Établissement<select className="input" value={selectedSchoolId} onChange={(event) => onSchoolChange(event.target.value)}><option value="">Toutes les écoles autorisées</option>{schools.map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, schools)}</option>)}</select></label>}>
      <FeeAllocationContent key={`${user.id}:${selected.map((school) => school.id).sort().join("|")}`} user={user} schools={selected} institution={institution} />
    </AdminDrawer>}
  </>;
}

export function FeeAllocationContent({ user, schools, institution }: Pick<Props, "user" | "schools" | "institution">) {
  const ids = schools.map((school) => school.id).sort().join("|");
  const schoolIds = useMemo(() => ids ? ids.split("|") : [], [ids]);
  // Lot « répartition rapide » : les données préparées (à la connexion ou à une ouverture précédente)
  // s'affichent tout de suite ; elles sont vérifiées en arrière-plan et rechargées seulement si
  // quelque chose a réellement changé (paiement, dépense, correction, répartition, élèves, frais).
  const staffView = staffRoles.has(user.role);
  markAllocationAccess(user);
  const initial = peekAllocationSnapshot(user.id, schoolIds);
  const [workspaces, setWorkspaces] = useState<AllocationWorkspace[]>(initial?.workspaces ?? []);
  const [loading, setLoading] = useState(!initial);
  const [checking, setChecking] = useState(Boolean(initial));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<AllocationFilter>({ kind: "fee", value: "", from: "", to: "" });
  const narrowScreen = useNarrowScreen();
  const [editor, setEditor] = useState<{ workspace: AllocationWorkspace; config?: FeeAllocationConfig } | null>(null);
  const [detail, setDetail] = useState<AllocationRow | null>(null);
  // Petit lot 1.53.5 : lignes colorées au clic (plusieurs à la fois ; un nouveau clic retire la couleur).
  const [markedRows, setMarkedRows] = useState<ReadonlySet<string>>(() => new Set());
  // « Répartir le Reste » (28/11/2026) : détail d'une ligne « ↳ », ouvert par un clic sur son nom.
  const [subDetail, setSubDetail] = useState<{ row: AllocationRow; sub: AllocationSubLine } | null>(null);
  const [versions, setVersions] = useState<FeeAllocationVersion[] | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const pdfLock = useRef(false), detailLock = useRef(false);
  const [detailAction, setDetailAction] = useState("");
  const [socialPart, setSocialPart] = useState<FeeAllocationConfig | null>(null);
  const versionRequests = useRef(new Map<string, string>());
  const generation = useRef(0), busy = useRef(false);
  const refresh = useCallback(async (mode: "verify" | "reload") => {
    const run = ++generation.current;
    const shown = peekAllocationSnapshot(user.id, schoolIds);
    busy.current = true;
    if (shown) setChecking(true); else setLoading(true);
    // 11/12/2026 : jamais bloqué sur « en cours de vérification » (réseau coupé, réponse qui n'arrive pas) :
    // au bout de 20 secondes, la vérification s'arrête et le message d'erreur habituel s'affiche.
    let timer: number | undefined;
    const tooLong = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error("La vérification des montants prend trop de temps. Vérifiez la connexion puis réessayez.")), ALLOCATION_CHECK_TIMEOUT_MS); });
    try {
      let snapshot = shown;
      if (mode === "reload" || !shown || !await Promise.race([allocationSnapshotIsCurrent(shown), tooLong])) {
        const preparing = mode === "verify" && !shown ? pendingAllocationSnapshot(user.id, schoolIds) : null;
        snapshot = await Promise.race([preparing ?? loadAllocationSnapshot(user.id, schoolIds, mode === "reload"), tooLong]);
      }
      if (run !== generation.current) return;
      if (snapshot && snapshot !== shown) setWorkspaces(snapshot.workspaces);
      setError("");
    } catch (cause) {
      if (run === generation.current) setError(shown ? `Actualisation automatique non confirmée. ${message(cause)}` : message(cause));
    } finally {
      window.clearTimeout(timer);
      tooLong.catch(() => undefined);
      if (run === generation.current) { busy.current = false; setLoading(false); setChecking(false); }
    }
  }, [user.id, schoolIds]);
  useEffect(() => {
    rememberAllocationUse(user.id);
    void refresh("verify");
    // Fermeture : une réponse arrivée après coup est ignorée (compteur de génération).
    const runs = generation, running = busy;
    return () => { runs.current++; running.current = false; };
  }, [refresh, user.id]);
  useEffect(() => {
    // Un changement fait sur cet appareil (paiement, dépense…) : rechargement immédiat en arrière-plan.
    const changed = () => void refresh("reload");
    window.addEventListener("acadea:financial-projection-changed", changed);
    return () => window.removeEventListener("acadea:financial-projection-changed", changed);
  }, [refresh]);
  // Version 1.15.2 : plus de vérification en boucle (minuterie, retour en ligne, retour sur l'onglet).
  // Le serveur tient un compteur de changements par école et par année ; on recharge seulement quand il bouge.
  const counterScopes = useMemo(() => workspaces.map((w) => ({ schoolId: w.school.id, schoolYearId: w.year.id })), [workspaces]);
  useAllocationChangeCounters(counterScopes, () => void refresh("reload"));
  // Aucun message pour une mise à jour normale : il n'apparaît que si elle dure plus de 2 secondes.
  const [slowCheck, setSlowCheck] = useState(false);
  useEffect(() => {
    if (!checking) { setSlowCheck(false); return; }
    const timer = window.setTimeout(() => setSlowCheck(true), 2000);
    return () => window.clearTimeout(timer);
  }, [checking]);
  // Lot 27b : les noms viennent du catalogue des rubriques (un renommage s'applique partout, PDF compris).
  const named = useMemo(() => withCatalogNames(workspaces), [workspaces]);
  // Lot « Arbre complet » : la Coordination voit l'état du modèle chez ses écoles (bandeau, ligne grise, « (modèle : …) »).
  const modelStatus = useCoordinationModelStatus(user.role === "coordination_admin", workspaces.map((w) => w.school.id));
  const projection = useMemo(() => {
    try { const rows = withModelStatus(projectAllocations(named, filter), modelStatus?.schools); return { rows, totals: allocationTotals(rows), error: "" }; }
    catch (cause) { return { rows: [], totals: [], error: message(cause) }; }
  }, [named, filter, modelStatus]);
  // Lot 27c-1 : trois tableaux sur le même modèle (1 = élèves normaux, 2 = cas sociaux, 3 = ensemble).
  // Petit lot 1.53.5 (décision de Pacifique) : lignes « ↳ » / « ↳↳ » toutes à 0 et « Reste » à 0 % cachées, à l'écran seulement.
  const tables = useMemo(() => withHiddenZeroLines(buildAllocationTables(projection.rows)), [projection.rows]);
  const loaded = !loading && !error && !projection.error && workspaces.length > 0;
  // Tant que la vérification n'a pas confirmé les données affichées : pas d'export ni de modification.
  const current = loaded && !checking;
  const operational = workspaces.some(w => w.ledger);
  const configurable = user.role === "school_admin" && workspaces.length === 1 && workspaces[0].canConfigure;
  // 25/12/2026 (Pacifique) : les boutons de l'Administrateur sont là dès l'ouverture, sans attendre les données.
  const commandsShown = configurable || (user.role === "school_admin" && loading && !workspaces.length);
  // Règle du propriétaire : la « Partie 2 — cas sociaux » n'est visible que pour l'Administrateur de l'école.
  const socialPartAllowed = user.role === "school_admin";
  // Lot « Deux onglets » : « Répartition annuelle » / « Partage répartition » (Administrateur seulement).
  const [tab, setTab] = useState<"annual" | "sharing">("annual");
  const sharing = useAllocationShares(workspaces[0]?.school.id ?? "", configurable);
  // Lot 8 : modèle de la coordination, pour l'Administrateur seulement ; sans modèle, rien ne s'affiche.
  // La carte du modèle arrive avec le tableau : elle ne pousse aucun bouton (25/12/2026).
  const { model, checked: modelChecked, reload: reloadModel } = useAllocationModel(configurable ? workspaces[0].school.id : "");
  const ready = loaded && (!configurable || modelChecked);
  const [useModel, setUseModel] = useState(false);
  const rubricNames = useMemo(() => new Map((workspaces[0]?.rubricCatalog ?? []).map((r) => [r.id, r.name] as const)), [workspaces]);
  // Lot « Arbre complet » : noms complets des lignes partagées seules (« R ↳ S ↳↳ C ») pour l'onglet « Partage répartition ».
  const shareNames = useMemo(() => new Map([...rubricNames, ...shareLineNames((workspaces[0]?.ledger?.balances ?? []).map((balance) =>
    ({ id: balance.rubricId, name: rubricNames.get(balance.rubricId) ?? "Rubrique", subRubrics: balance.subView })))]), [rubricNames, workspaces]);
  const rubricOrder = useMemo(() => [...new Set(tables.three.map((row) => row.rubricId ?? ""))].filter(Boolean), [tables]);
  const multipleSchools = workspaces.length > 1;
  // Lot « Arbre complet » : arbre (colonne « % », montants sous le nom à 320 px) après l'activation quand il y a des lignes « ↳ »,
  // et toujours pour la vue du personnel (même présentation que l'arbre de l'école).
  const treeOf = (rows: AllocationRow[]) => operational && (staffView || allocationTreeView(rows));
  // Lot du 21/11 : tant qu'aucune répartition n'est configurée, ni tableaux ni « Non affecté » (écran et PDF).
  const configured = allocationConfigured(workspaces);
  const hasConfiguration = configured && workspaces.some(w => w.configs.length || w.ledger || w.forecast?.rows.length);
  const choices = useMemo(() => allocationFilterChoices(workspaces, filter.kind), [workspaces, filter.kind]);
  const detailWorkspace = workspaces.find(w => w.school.id === detail?.schoolId);
  const detailConfigs = detailWorkspace?.configs.filter(c => detailWorkspace.forecast?.rows.some(r => r.feeTypeId === c.feeTypeId
    && r.rubricId === detail?.key.split('/').at(-1)
    && (filter.kind !== 'fee' || !filter.value || filter.value === JSON.stringify([c.schoolId, c.feeTypeId]))
    && (filter.kind !== 'class' || !filter.value || filter.value === JSON.stringify([c.schoolId, r.classOptionKey || r.className])))) ?? [];
  const periods = [["today", "Aujourd'hui"], ["week", "Cette semaine"], ["month", "Ce mois"], ["year", "Cette année scolaire"], ["custom", "Dates personnalisées"]];
  const filterLabel = `${filter.kind === "fee" ? "Frais" : filter.kind === "class" ? "Classe" : operational ? "Période comptabilisée" : "Période de préparation"} : ${filter.kind === "period"
    ? `${periods.find(([value]) => value === filter.value)?.[1] ?? "Cette année scolaire"}${filter.value === "custom" ? ` (${filter.from} au ${filter.to})` : ""}`
    : choices.find(([value]) => value === filter.value)?.[1] ?? (filter.kind === "fee" ? "Tous les frais" : "Toutes les classes")}`;
  async function exportPdf() {
    if (!current || pdfLock.current) return;
    pdfLock.current = true; setPdfBusy(true); setError("");
    try {
      const school = institution ?? schools[0];
      if (!school) throw new Error("Établissement indisponible.");
      // Re-read the authoritative snapshot before export, including changes
      // whose asynchronous invalidation signal has not arrived yet.
      const fresh: AllocationWorkspace[] = [];
      for (const workspace of workspaces) fresh.push(await loadAllocationWorkspace(workspace.school.id, undefined, { fresh: true, shared: staffView }));
      // Lot « Arbre complet » : le PDF prend les noms du catalogue, comme l'écran (une rubrique renommée garde son nouveau nom).
      const freshRows = projectAllocations(withCatalogNames(fresh), filter);
      setWorkspaces(fresh);
      // Version 1.20.1 : PDF court — titre, école, année et date dans l'en-tête, puis les tableaux et leurs totaux.
      const filtered = filter.kind === "period" ? filter.value !== "year" : Boolean(filter.value);
      await renderAcadPdfPreview({ filename: "repartition-frais.pdf", title: "Répartition des frais", school,
        // L'en-tête n'affiche que le nom de l'année.
        year: fresh.length === 1 ? { ...fresh[0].year, startsAt: fresh[0].year.startsAt ?? "", endsAt: fresh[0].year.endsAt ?? "", status: fresh[0].year.status === "active" ? "active" : "archived" } : undefined, throwOnError: true,
        sections: feeAllocationPdfSections(withModelStatus(freshRows, modelStatus?.schools), filterLabel, fresh.map((item) => `${item.school.name} · ${item.year.name}`).join(" ; "), filter.kind === 'period', { onlyTableThree: staffView, configured: allocationConfigured(fresh), canAdd: configurable, filtered }) });
    } catch (cause) { setError(message(cause)); } finally { pdfLock.current = false; setPdfBusy(false); }
  }
  async function showVersions(config: FeeAllocationConfig, prepare = false) {
    if (detailLock.current) return;
    detailLock.current = true; setDetailAction(prepare ? "prepare" : "versions"); setDetailBusy(true); setError("");
    try {
      if (prepare) {
        const key = `${config.id}/${config.draftRevision}`;
        if (!versionRequests.current.has(key)) versionRequests.current.set(key, newId());
        await allocationRequest("prepare-version", { feeTypeId: config.feeTypeId, expectedRevision: config.draftRevision, requestId: versionRequests.current.get(key) });
        setNotice("Version préparée et confirmée. Elle n'est ni publiée ni active.");
      }
      setVersions(await loadAllocationVersions(config));
    } catch (cause) { setError(message(cause)); } finally { detailLock.current = false; setDetailBusy(false); setDetailAction(""); }
  }
  // Lot 8 : la confirmation du modèle s'affiche dans le même panneau.
  if (configurable && model && useModel) return <AllocationModelScreen model={model} onClose={() => setUseModel(false)}
    onSaved={(text) => { setUseModel(false); setNotice(text); void reloadModel(); void refresh("reload"); }} />;
  // 14/12/2026 (Pacifique) : tous les textes du drawer et de ses formulaires sont alignés à gauche.
  // 1.73.1 (Pacifique) : le contenu prend toute la hauteur visible du drawer ; la barre de défilement des tableaux
  // (dernier élément, « mt-auto ») est donc TOUJOURS collée en bas de la partie visible, tableau court ou long.
  return <div className="flex min-h-full min-w-0 flex-col gap-4 text-left" aria-label="Configuration préparatoire des répartitions" data-allocation-content>
    {commandsShown && <div className="sticky top-0 z-20 -mt-1 border-b border-slate-200 bg-white pt-1"><ButtonBar role="tablist" aria-label="Onglets de la répartition" className="grid grid-cols-2">
      {([["annual", "Répartition annuelle"], ["sharing", "Partage répartition"]] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key}
        className={`min-w-0 px-2 py-2 text-center text-sm ${tab === key ? "border-b-2 border-ink font-semibold text-ink" : "text-slate-600"}`} onClick={() => setTab(key)}>{label}</button>)}
    </ButtonBar></div>}
    {configurable && tab === "sharing" && <SharingTab schoolId={workspaces[0].school.id} shares={sharing.shares} error={sharing.error} names={shareNames} onChanged={sharing.setShares} />}
    {!(configurable && tab === "sharing") && <>
    {/* 1.73.2 : l'état de la Répartition dans l'école (étiquette verte ou grise), pas l'année. */}
    {(ready || loading && !staffView) && user.role !== 'school_admin' && <p className="flex min-h-5 flex-wrap gap-2" role="status">{workspaces.map(w => <AllocationStatusBadge key={w.school.id} active={allocationIsActive(w.ledger?.status)} prefix={multipleSchools ? w.school.name : undefined} />)}</p>}
    {/* Version 1.15.2 : l'état d'activation reste affiché pendant une mise à jour ou après une erreur passagère (plus de rechargement sans fin). */}
    {commandsShown && !configurable && <><section className="rounded border p-3"><StatusLoading inline label="Chargement…" /></section><p className="rounded border p-3 text-sm font-semibold">Rubriques de l'année</p></>}
    {user.role === "school_admin" && workspaces.length === 1 && !loading && workspaces[0].canConfigure && <FeeAllocationActivation workspace={workspaces[0]} onChanged={() => void refresh("reload")}/>}
    {configurable && <RubricCatalogPanel schoolId={workspaces[0].school.id} onChanged={() => void refresh("reload")} order={rubricOrder} shares={sharing.shares} onSharesChanged={sharing.setShares} />}
    {/* Dates au choix, sur ordinateur : Du et Au sur la même ligne que les commandes (data-drawer-line, styles.css). */}
    <div className="grid min-w-0 gap-4" data-drawer-line={filter.kind === "period" && filter.value === "custom" ? "" : undefined}>
    <div className="min-w-0 max-w-full pb-1" role="region" aria-label="Commandes de répartition" data-drawer-line-group>
      {/* Version 1.15.2 : une seule ligne à parts égales, sur téléphone comme sur ordinateur ; rien ne dépasse le bord droit. */}
      <ButtonBar className={`grid min-w-0 items-center gap-1 sm:gap-2 ${commandsShown ? 'grid-cols-4 max-sm:grid-cols-[max-content_minmax(0,1fr)_minmax(0,1fr)_max-content]' : 'grid-cols-3 max-sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_max-content]'}`} data-allocation-commands data-drawer-line-group>
        {commandsShown && <button type="button" className="primary-button button-text min-h-11 min-w-0 justify-center whitespace-nowrap px-1 sm:px-3" data-line="button" disabled={!current} onClick={() => setEditor({ workspace: workspaces[0] })}>+ Ajouter</button>}
        <label className="min-w-0" data-line="list"><span className="sr-only">Filtre</span><select aria-label="Filtre" className="input h-11 w-full min-w-0 px-1 text-xs sm:px-3 sm:text-sm" value={filter.kind} onChange={event => setFilter({ kind: event.target.value as AllocationFilter["kind"], value: event.target.value === "period" ? "year" : "", from: "", to: "" })}><option value="fee">Frais</option><option value="class">Classe</option><option value="period">Période</option></select></label>
        <label className="min-w-0" data-line="list"><span className="sr-only">Valeur du filtre</span><select aria-label="Valeur correspondante" className="input h-11 w-full min-w-0 truncate px-1 text-xs sm:px-3 sm:text-sm" value={filter.value} onChange={event => setFilter({ ...filter, value: event.target.value })}>{filter.kind === "period" ? periods.map(([value, label]) => <option key={value} value={value}>{label}</option>) : <><option value="">{allAllocationChoiceLabel(filter.kind === "fee" ? "fee" : "class", narrowScreen)}</option>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>}</select></label>
        <Action busy={pdfBusy} busyLabel="Génération du PDF…" busyShortLabel="PDF…" disabled={!current || !hasConfiguration} className="secondary-button button-text w-full min-w-0 justify-items-center px-1 sm:px-3" onClick={() => void exportPdf()}>PDF</Action>
      </ButtonBar>
      {/* F2 (27/11/2026) : le bouton direct « Partie 2 — cas sociaux » (doublon) est retiré ; la partie 2 s'ouvre depuis le détail d'une rubrique. */}
    </div>
    {filter.kind === "period" && <p className="text-xs text-slate-600" data-line="full">Prévu total de l’année active, indépendamment des dates sélectionnées. Encaissé sur la période : dates de comptabilisation. Le disponible cumule toutes les écritures jusqu’à sa fin, ouverture incluse.</p>}
    {filter.kind === "period" && filter.value === "custom" && <ButtonBar className="flex flex-wrap gap-2" data-drawer-line-group><label className="grid gap-1 text-sm" data-line="date">Du<input className="input" type="date" value={filter.from} onChange={(event) => setFilter({ ...filter, from: event.target.value })}/></label><label className="grid gap-1 text-sm" data-line="date">Au<input className="input" type="date" value={filter.to} onChange={(event) => setFilter({ ...filter, to: event.target.value })}/></label></ButtonBar>}
    </div>
    {configurable && model && <AllocationModelCard model={model} onUse={() => setUseModel(true)} onKept={() => void reloadModel()} />}
    {ready && hasConfiguration && <details className="text-sm"><summary className="cursor-pointer">Comprendre les montants</summary><p>Le prévu total de l’année additionne les frais nets des élèves actifs concernés, réductions et exonérations comprises, même sans paiement. Chaque paiement d'un ancien élève y est ajouté du même montant qu'à l'encaissé. Les filtres Frais et Classe réduisent ce périmètre ; les dates filtrent uniquement les encaissements. Une prise en charge non réglée n’est pas un encaissement.</p><p>La situation globale reste commune à la rubrique, jamais propre à une classe ou à un frais. Solde disponible = ouverture + encaissements cumulés − dépenses nettes cumulées. Les dépenses nettes incluent les corrections et annulations compensatoires.</p></details>}
    {(loading || loaded && !ready) && <LoadingSkeleton label="Chargement de la répartition…" shape="rows" />}
    {slowCheck && checking && !loading && <div className="grid gap-1 text-xs text-slate-600"><StatusLoading label="Vérification des montants…" /><p>Les montants affichés sont en cours de vérification ; l'export attend la confirmation.</p></div>}
    {(error || projection.error) && <><ErrorNotice error={error || projection.error} onRetry={() => refresh("reload")} load="La répartition des frais n'a pas pu être chargée" />{workspaces.length > 0 && <Notice tone="wait">Les données conservées ne sont pas revérifiées. L'export et les modifications sont bloqués.</Notice>}</>}
    {notice && <Notice tone="info" role="status">{notice}</Notice>}
    {/* Lot 27a : un paiement n'est jamais bloqué ; s'il n'a pas pu être réparti tout de suite, il attend ici. */}
    {ready && !staffView && workspaces.some(w => (w.pendingAllocations ?? 0) > 0) && <Notice tone="wait" role="status">{countLabel(workspaces.reduce((n, w) => n + Math.max(0, w.pendingAllocations ?? 0), 0), "encaissement enregistré", "encaissements enregistrés")} en attente de répartition. Ils ont bien été encaissés ; la répartition sera reprise automatiquement ou rapprochée par l'Administrateur.</Notice>}
    {ready && <CoordinationModelBanner status={modelStatus} />}
    {/* Petit lot 1.53.5 : une seule barre pour tous les tableaux, toujours collée en bas du drawer. */}
    {/* Petit lot 10/12/2026 : plus de marge en plus entre les tableaux (40 px de vide) ; seul l'écart normal du tiroir reste. */}
    <StickyScrollGroup>{ready && hasConfiguration && projection.rows.length > 0 && (staffView ? [["Rubriques partagées avec vous — ensemble", tables.three]] as const : [["Tableau 1 — Élèves normalement inscrits", tables.one], ["Tableau 2 — Cas sociaux et prises en charge", tables.two], ["Tableau 3 — Ensemble (tableaux 1 et 2 additionnés)", tables.three]] as const).map(([title, rows]) => <section key={title} data-allocation-table className="grid min-w-0 gap-2 rounded border border-slate-200 bg-white p-3 sm:p-4"><h3 className="text-left text-sm font-bold text-ink">{title}</h3>{rows.length ? <StickyScrollTable><table className={`w-full text-left ${operational ? "min-w-[980px]" : "min-w-[600px]"} text-sm xl:min-w-0 xl:text-xs xl:[&_td]:px-1.5 xl:[&_th]:px-1.5`} aria-label={title}
      {...(treeOf(rows) ? { "data-allocation-tree": "", style: { "--tree-received": `"${filter.kind === 'period' ? "Encaissé sur la période" : "Encaissé selon le filtre"}"` } as React.CSSProperties } : {})}><thead>
      <tr><th rowSpan={2} scope="col" className="border-b p-2 text-left">Rubrique</th>{treeOf(rows) && <th rowSpan={2} scope="col" className="border-b p-2 text-left">%</th>}<th colSpan={2} scope="colgroup" className="border-b p-2">Selon le filtre</th>{operational && <th colSpan={4} scope="colgroup" className="border-b border-l p-2">Situation globale de la rubrique à la fin de la période</th>}</tr>
      <tr>{["Prévu total de l’année", filter.kind === 'period' ? "Encaissé sur la période" : "Encaissé selon le filtre", ...(operational ? ["Ouverture", "Encaissements cumulés", "Dépenses nettes cumulées", "Solde disponible"] : [])].map(title => <th key={title} scope="col" className="border-b p-2 text-left">{title}</th>)}</tr>
    </thead><tbody onClickCapture={(event) => { const key = markedRowKey(event.target as Element); if (!key) return; event.stopPropagation(); setMarkedRows((current) => toggleMarkedRow(current, key)); }}>{rows.flatMap((row, index) => [...(row.arrearsYearName && row.arrearsYearName !== rows[index - 1]?.arrearsYearName ? [<tr key={`arrieres-${row.arrearsYearName}`} data-arrears-group><th colSpan={(operational ? 7 : 3) + (treeOf(rows) ? 1 : 0)} scope="rowgroup" className="border-b bg-amber-50 p-2 text-left text-sm font-bold text-amber-900">Arriérés {row.arrearsYearName}</th></tr>] : []), <tr key={row.key} data-rubric-row data-row-key={row.key} {...(markedRows.has(row.key) ? { "data-row-marked": "" } : {})} className="bg-indigo-100/70 font-semibold"><td className="border-b p-2">{staffView ? <span className="font-medium"><TreeArrowName text={row.rubricName} /></span> : <button type="button" className="text-left text-blue-700 underline" onClick={() => { setDetail(row); setVersions(null); }}>{row.rubricName}{row.percentLabel && !treeOf(rows) ? ` (${row.percentLabel})` : ""}</button>}{row.modelName && <span className="ml-1 text-xs text-slate-500" data-model-name>(modèle : {row.modelName})</span>}{row.percentDetail && <p className="text-xs text-slate-500">{row.percentDetail}</p>}<p className="text-xs text-slate-500">{multipleSchools ? row.schoolName + " · " + row.yearName + " · " + treeCurrencyLabel(row.currency) : ""}</p>{row.financial && <p className="text-xs">Dont arriérés selon le filtre : <span className="whitespace-nowrap">{formatCurrencyMoney(row.financial.arrearsMinor / 100, row.currency)}</span></p>}{row.financial && row.financial.formerMinor !== 0 && <p className="text-xs">Dont anciens élèves (prévu et encaissé) : <span className="whitespace-nowrap">{formatCurrencyMoney(row.financial.formerMinor / 100, row.currency)}</span></p>}{row.stale && <Notice tone="wait">Tarif ou cible modifié : brouillon à reprendre.</Notice>}</td>{treeOf(rows) && <td className="border-b p-2 whitespace-nowrap">{treePercent(row)}</td>}<td className="border-b p-2 whitespace-nowrap">{formatCurrencyMoney(row.amountMinor / 100, row.currency)}</td>{(["receivedMinor", ...(operational ? ["openingMinor", "cumulativeReceivedMinor", "cumulativeSpentMinor", "availableMinor"] as const : [])] as const).map(field => <td key={field} className={`border-b p-2 text-xs whitespace-nowrap ${field === "openingMinor" ? "border-l" : ""}`}>{row.financial ? formatCurrencyMoney(row.financial[field] / 100, row.currency) : "Non disponible"}</td>)}</tr>,
      // Lot « Arbre complet » (Coordination) : sous-rubriques du modèle que l'école n'a pas encore ; ligne grise, aucun montant.
      ...(row.modelPending ? [<tr key={`${row.key}/modele`} data-model-pending-row><td colSpan={(operational ? 7 : 3) + (treeOf(rows) ? 1 : 0)} className="border-b p-2 pl-6 text-xs italic text-slate-500">{MODEL_PENDING_LINE}</td></tr>] : []),
      // Lignes « ↳ » : sous-rubriques de ce tableau (F2 : toutes les colonnes remplies), jamais dans le total.
      // « Répartir le Reste » (28/11/2026) : le nom est cliquable comme celui d'une rubrique et ouvre son détail.
      // Modèle ECP, version 3 : lignes « ↳↳ » (sous-sous-rubriques), plus à droite et plus petites, comptées DANS leur « ↳ ».
      ...(row.financial ? row.subLines ?? [] : []).map((sub) => <tr key={`${row.key}/${sub.id}`} data-sub-rubric-row data-row-key={`${row.key}/${sub.id}`} {...(markedRows.has(`${row.key}/${sub.id}`) ? { "data-row-marked": "" } : {})} {...(sub.level === 3 ? { "data-child-rubric-row": "" } : {})} {...(staffView ? {} : { role: "button", tabIndex: 0, "aria-label": `Détail de ${sub.level === 3 ? "↳↳" : "↳"} ${sub.name}`,
        onClick: () => setSubDetail({ row, sub }), onKeyDown: (event: React.KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSubDetail({ row, sub }); } } })}
        className={`${sub.level === 3 ? "bg-slate-50/60 text-[11px] [&>td:nth-child(2)]:hidden" : "bg-indigo-50/50 text-xs"} ${sub.id === "UNALLOCATED" || sub.id.endsWith("/UNALLOCATED") ? "italic text-slate-600" : ""} ${staffView ? "" : "cursor-pointer [&>td:first-child]:text-blue-700 [&>td:first-child]:underline"}`}>
        {/* Ligne « ↳↳ » : sa propre 1re cellule ; la cellule « ↳ » qui suit est masquée sur ces lignes seulement. */}
        {sub.level === 3 && <td className="border-b border-l-[3px] border-l-indigo-300 p-2 pl-10"><TreeArrowName text="↳↳" /> {treeLabel(sub, rows)}{mergedNote(sub, rows)}</td>}
        <td className="border-b p-2 pl-6"><TreeArrowName text="↳" /> {treeLabel(sub, rows)}{mergedNote(sub, rows)}</td>{operational && allocationTreeView(rows) && <td className="border-b p-2 whitespace-nowrap">{sub.tree?.share ?? ""}</td>}{([sub.plannedMinor, sub.receivedMinor]).map((value, i) => <td key={`p${i}`} className="border-b p-2 whitespace-nowrap">{value === null || value === undefined ? "—" : formatCurrencyMoney(value / 100, row.currency)}</td>)}
        {operational && <><td className="border-b border-l p-2 whitespace-nowrap">{sub.openingMinor === null ? "—" : formatCurrencyMoney(sub.openingMinor / 100, row.currency)}</td>
          {([sub.cumulativeReceivedMinor, sub.cumulativeSpentMinor, sub.availableMinor]).map((value, i) => <td key={i} className={`border-b p-2 whitespace-nowrap ${i === 2 ? "font-semibold" : ""}`}><span className={i === 2 && value < 0 ? "text-red-700" : undefined} data-negative-available={i === 2 && value < 0 ? "" : undefined}>{formatSignedCurrencyMoney(value / 100, row.currency)}</span></td>)}</>}
      </tr>)])}</tbody><tfoot>{allocationTotals(rows).map(total => <tr key={total.currency} className="font-semibold"><td className="p-2">Total {totalCurrencyLabel(total.currency)}</td>{treeOf(rows) && <td className="p-2" />}<td className="p-2 whitespace-nowrap">{formatCurrencyMoney(total.amountMinor / 100, total.currency)}</td>{(["receivedMinor", ...(operational ? ["openingMinor", "cumulativeReceivedMinor", "cumulativeSpentMinor", "availableMinor"] as const : [])] as const).map(field => { const value = allocationFinancialTotals(rows, field).find(t => t.currency === total.currency)?.value; return <td key={field} className="p-2 whitespace-nowrap">{value === null || value === undefined ? unavailableAllocation : formatCurrencyMoney(value / 100, total.currency)}</td>; })}</tr>)}</tfoot></table></StickyScrollTable> : <p className="text-sm text-slate-500">Aucun montant dans ce tableau.</p>}{rows.some((row) => row.financial && row.subLines?.length) && <p className="text-xs text-slate-500" data-sub-lines-legend><TreeArrowName text={SUB_LINES_LEGEND} /></p>}{rows.some((row) => row.financial && row.subLines?.some((line) => line.level === 3)) && <p className="text-xs text-slate-500" data-child-lines-legend><TreeArrowName text={CHILD_LINES_LEGEND} /></p>}</section>)}</StickyScrollGroup>
    {ready && !configured && <p role="status" data-no-allocation>{noAllocationConfigured(configurable)}</p>}
    {ready && hasConfiguration && !projection.rows.length && <Notice tone="info" role="status">Aucun résultat pour ce filtre. Les autres répartitions sont conservées.</Notice>}
    </>}
    {detail && <AdminDrawer title={detail.rubricName} closeLabel="Fermer le détail de rubrique" onClose={() => setDetail(null)}><div className="text-left">
      <ErrorNotice error={error} />
      <dl className="grid gap-2 text-sm">{[["Établissement", detail.schoolName], ["Périmètre du prévu", filterLabel], ["Année", detail.yearName], ["Prévu total de l’année", formatCurrencyMoney(detail.amountMinor / 100, detail.currency)], ["Statut", detail.financial ? "Registre rapproché" : "Préparatoire — non actif"]].map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd className="break-words">{value}</dd></div>)}</dl>
      {/* F2 : toute rubrique peut avoir des sous-rubriques ; bouton seul, pleine largeur (Administrateur, répartition activée). */}
      {configurable && detail.rubricId && /^[a-f0-9]{32}$/.test(detail.rubricId) && !detail.arrearsYearName
        && <RubricSubRubricsAccess schoolId={workspaces[0].school.id} rubricId={detail.rubricId} active={!!workspaces[0].ledger} onChanged={() => void refresh("reload")} />}
      <p className="my-3 text-sm">{detail.financial ? "Les montants proviennent du registre rapproché. Le disponible est commun à cette rubrique dans l'établissement ; aucune attribution artificielle à un frais ou à une classe." : "Aucun mouvement financier ni historique d'encaissement n'est créé par ce brouillon. Les références d'origine restent conservées pour les phases suivantes."}</p>
      {detailConfigs.map(config => <section key={config.id} data-rangee-versions className="my-3 rounded border p-3"><h3 className="mb-2 text-sm font-semibold">{joinLabel(' · ', detailWorkspace?.fees.find(f => f.id === config.feeTypeId)?.name ?? 'Frais', allocationClassLabel(config.classOptionKey || config.className))}</h3><ButtonBar className={BUTTON_ROW}><Action className="secondary-button w-full min-w-0 justify-items-center whitespace-normal px-2" busy={detailBusy && detailAction === "versions"} busyLabel="Chargement des versions…" busyShortLabel="Chargement…" disabled={detailBusy} onClick={() => void showVersions(config)}>Consulter les versions</Action>{socialPartAllowed && config.currentVersionId && <button type="button" className="secondary-button w-full min-w-0 justify-center whitespace-normal px-2" data-social-part-detail onClick={() => setSocialPart(config)}>Partie 2 — cas sociaux{config.socialVersionId ? " (publiée)" : ""}</button>}{configurable && !config.currentVersionId && <><button type="button" className="secondary-button" disabled={!ready} onClick={() => { setEditor({ workspace: workspaces[0], config }); setDetail(null); }}>Reprendre le brouillon</button><Action busy={detailBusy && detailAction === "prepare"} busyLabel="Préparation de la version…" busyShortLabel="Préparation…" disabled={!ready || detailBusy} onClick={() => void showVersions(config, true)}>Préparer une version</Action></>}</ButtonBar></section>)}
      {detailBusy && <LoadingSkeleton label="Vérification des versions auprès du serveur…" shape="rows" count={2} />}{versions && <ul className="mt-3 grid gap-2">{versions.map((version) => <li key={version.id} className="rounded border p-2 text-sm">Version {version.version} · {version.status} · {version.createdAt.slice(0, 10)} · {version.currency}<ul>{version.rubrics.map((rubric) => <li key={rubric.id}>{rubric.name} : {rubric.mode === "fixed" ? formatCurrencyMoney((rubric.fixedMinor ?? 0) / 100, version.currency) : `${(rubric.basisPoints ?? 0) / 100} %`}</li>)}</ul></li>)}{!versions.length && <li>Aucune version préparée.</li>}</ul>}
    </div></AdminDrawer>}
    {subDetail && (() => {
      const { row, sub } = subDetail;
      const catalogRubric = workspaces.find((w) => w.school.id === row.schoolId)?.rubricCatalog?.find((r) => r.id === row.rubricId);
      // Disponible de « Reste » pour toute l'école (tableau 3) : c'est ce que le serveur répartit.
      const restAvailableMinor = tables.three.find((r) => r.schoolId === row.schoolId && r.rubricId === row.rubricId)?.subLines?.find((l) => l.id === "UNALLOCATED")?.availableMinor ?? 0;
      return <SubRubricDetail row={row} sub={sub} filterLabel={filterLabel} schoolId={row.schoolId} redistributedAt={catalogRubric?.restRedistributedAt} restAvailableMinor={restAvailableMinor}
        canRedistribute={configurable && current && !!row.rubricId && /^[a-f0-9]{32}$/.test(row.rubricId) && !row.arrearsYearName && !!catalogRubric}
        onClose={() => setSubDetail(null)} onDone={() => { setSubDetail(null); setNotice("Reste réparti : un mouvement daté a été enregistré. Le total de la rubrique n'a pas changé."); void refresh("reload"); }} />;
    })()}
    {/* Version 1.19.0 : un seul formulaire pour tous les frais, ouvert sur le frais d'où l'on a cliqué. */}
    {socialPart && socialPartAllowed && <SocialPartEditor schoolId={socialPart.schoolId} initialFeeTypeId={socialPart.feeTypeId} currency={socialPart.currency}
      canPublish={configurable && current} onClose={() => setSocialPart(null)} onPublished={() => void refresh("reload")} />}
    {editor && <AllocationEditor workspace={editor.workspace} config={editor.config} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setNotice("Brouillons enregistrés et confirmés par le serveur. Aucune activation financière."); void refresh("reload"); }} />}
  </div>;
}

type RubricInput = { id: string; name: string; mode: "percent" | "fixed"; value: string };
function AllocationEditor({ workspace, config, onClose, onSaved }: { workspace: AllocationWorkspace; config?: FeeAllocationConfig; onClose: () => void; onSaved: () => void }) {
  const [feeId, setFeeId] = useState(config?.feeTypeId ?? "");
  const [selected, setSelected] = useState<string[]>(config ? [config.feeTypeId] : []);
  const [rubrics, setRubrics] = useState<RubricInput[]>(config?.draft?.rubrics.map((rubric) => ({ id: rubric.id, name: rubric.name, mode: rubric.mode, value: String((rubric.mode === "fixed" ? rubric.fixedMinor ?? 0 : rubric.basisPoints ?? 0) / 100) })) ?? [{ id: "", name: "", mode: "percent", value: "" }]);
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  // Lot 27b : rubriques de l'école et de l'année (liste déroulante, « + Nouvelle rubrique… »).
  const [catalog, setCatalog] = useState<AllocationCatalogRubric[] | null>(null);
  const [newName, setNewName] = useState<{ index: number; value: string } | null>(null);
  const [creating, setCreating] = useState(false);
  // Version 1.19.0 : s'il y a des cas sociaux, leur partie (pré-remplie avec les mêmes pourcentages) s'affiche sous celle des élèves normaux.
  // Seules les lignes changées par l'Administrateur sont gardées à part ; les autres suivent la partie des élèves normaux.
  // Seul l'Administrateur (canConfigure, donné par le serveur) voit la partie des cas sociaux ; le serveur ne l'envoie d'ailleurs à personne d'autre.
  const showSocial = workspace.canConfigure === true && workspace.forecast?.socialStudentCount !== 0;
  const [socialOverrides, setSocialOverrides] = useState<Record<string, Omit<SocialPartLine, "id" | "name">>>(() => Object.fromEntries((config?.draft?.socialRubrics ?? []).map((rubric) => [rubric.id,
    rubric.mode === "percent" && rubric.basisPoints === 0 ? { mode: "percent" as const, value: "0", removed: true } : { mode: rubric.mode, value: String((rubric.mode === "fixed" ? rubric.fixedMinor ?? 0 : rubric.basisPoints ?? 0) / 100) }])));
  const socialLines: SocialPartLine[] = rubrics.filter((rubric) => rubric.id).map((rubric) => ({ id: rubric.id, name: rubric.name || "Rubrique", ...(socialOverrides[rubric.id] ?? { mode: rubric.mode, value: rubric.value }) }));
  const social = showSocial ? socialPartRubrics(socialLines) : null;
  useEffect(() => {
    const controller = new AbortController();
    void loadRubricCatalog(workspace.school.id, controller.signal).then((result) => setCatalog(result.rubrics)).catch((cause) => { if (!controller.signal.aborted) setErrorLoad(loadErrorMessage(cause)); });
    return () => controller.abort();
  }, [workspace.school.id, errorLoadRetry.token]);
  const request = useRef<SaveAllocationDrafts | null>(null);
  const locked = useRef(false);
  const eligibleFees = workspace.fees.filter(f => !workspace.ledger || !workspace.configs.some(c => c.feeTypeId === f.id && c.currentVersionId));
  const base = eligibleFees.find((fee) => fee.id === feeId);
  const sameName = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
  const targets = eligibleFees.filter((fee) => base && sameName(fee.name) === sameName(base.name));
  const preview = useMemo(() => {
    try {
      if (!base || !selected.length) throw new Error("Choisissez un frais et au moins une classe.");
      const normalized: FeeAllocationRubric[] = rubrics.map((rubric) => {
        if (!rubric.id) throw new Error("Choisissez chaque rubrique dans la liste.");
        if (!/^[0-9]+(?:[.,][0-9]{1,2})?$/.test(rubric.value.trim())) throw new Error("Renseignez une valeur positive avec au maximum deux décimales.");
        const amount = Number(rubric.value.replace(",", "."));
        return { id: rubric.id, name: rubric.name, mode: rubric.mode, ...(rubric.mode === "fixed" ? { fixedMinor: toMoneyMinor(amount) } : { basisPoints: toMoneyMinor(amount) }) };
      });
      const rows = targets.filter((fee) => selected.includes(fee.id)).map((fee) => ({ fee, ...validateFeeAllocationRubrics(normalized, toMoneyMinor(fee.amount)) }));
      if (rows.length !== selected.length) throw new Error("Une classe sélectionnée n'est plus disponible.");
      return { rows, rubrics: normalized, error: "" };
    } catch (cause) { return { rows: [], rubrics: [], error: message(cause) }; }
  }, [base, selected, rubrics, targets]);
  // Lot « Deux onglets » (décision du 17/11) : une rubrique créée ici n'est enregistrée qu'avec la répartition.
  // Si la ligne est retirée ou le formulaire annulé avant, elle n'est jamais créée.
  const pendingNames = useRef(new Map<string, string>()), created = useRef(new Map<string, string>());
  async function createNamed(index: number) {
    const name = newName?.value.normalize("NFKC").trim().replace(/\s+/g, " ") ?? "";
    if (!name || creating) return;
    const key = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
    if (key(name) === key("Non affecté")) { setError("« Non affecté » est réservé : choisissez un autre nom."); return; }
    if ((catalog ?? []).some((item) => key(item.name) === key(name))) { setError("Une rubrique porte déjà ce nom : choisissez-la dans la liste."); return; }
    setError("");
    const temporary = newId();
    pendingNames.current.set(temporary, name);
    setCatalog((items) => [...(items ?? []), { id: temporary, name, hidden: false }].sort((a, b) => a.name.localeCompare(b.name, "fr")));
    update(index, { id: temporary, name });
    // Ne ferme que le champ de cette ligne : si une autre ligne a ouvert « + Nouvelle rubrique… » entre-temps, son champ reste ouvert.
    setNewName((current) => current?.index === index ? null : current);
  }
  const update = (index: number, changes: Partial<RubricInput>) => setRubrics((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...changes } : row));
  const save = useCallback(async () => {
    if (locked.current || (!request.current && (preview.error || social?.error))) return;
    locked.current = true; setBusy(true); setError("");
    try {
      if (!request.current) {
        // Les nouvelles rubriques utilisées sont créées maintenant, une seule fois chacune, juste avant l'enregistrement.
        setCreating(true);
        for (const rubric of preview.rubrics) {
          const name = pendingNames.current.get(rubric.id);
          if (name && !created.current.has(rubric.id)) created.current.set(rubric.id, (await createRubric(workspace.school.id, name)).rubric.id);
        }
        request.current = { schoolYearId: workspace.year.id, baseFeeTypeId: feeId, requestId: newId(),
          rubrics: preview.rubrics.map((rubric) => ({ ...rubric, id: created.current.get(rubric.id) ?? rubric.id })),
          targets: selected.map((id) => ({ feeTypeId: id, expectedRevision: workspace.configs.find((item) => item.feeTypeId === id)?.draftRevision ?? 0 })),
          // Identique à la partie des élèves normaux : le serveur ne crée aucune partie 2.
          ...(social && !social.error ? { socialRubrics: social.rubrics.map(({ id, mode, basisPoints, fixedMinor }) => ({ id: created.current.get(id) ?? id, mode, ...(mode === "fixed" ? { fixedMinor } : { basisPoints }) })) } : {}) };
      }
      await saveAllocationDrafts(request.current); request.current = null; onSaved();
    }
    catch (cause) { const pending = !(cause instanceof AllocationApiError && cause.confirmedRejection); setUncertain(pending); if (!pending) request.current = null; setError(message(cause)); }
    finally { locked.current = false; setBusy(false); setCreating(false); }
  }, [preview, social, workspace, feeId, selected, onSaved]);
  return <AdminDrawer title={config ? "Reprendre le brouillon" : "Ajouter une répartition"} closeLabel="Fermer la configuration" width="wide" onClose={() => { if (!busy) onClose(); }}><div className="text-left">
    {/* Version 1.20.1 : plus de ligne « école · année · devise » sous le titre. */}
    <p className="mb-3 text-sm">Enregistrement préparatoire uniquement.</p>
    <fieldset disabled={busy || uncertain} className="grid gap-3">
      <label className="grid gap-1 text-sm">Frais existant<select aria-label="Frais existant" className="input" value={feeId} onChange={(event) => { setFeeId(event.target.value); setSelected(event.target.value ? [event.target.value] : []); }}><option value="">Choisir un frais exact</option>{eligibleFees.map((fee) => <option key={fee.id} value={fee.id}>{joinLabel(' · ', fee.name, allocationClassLabel(fee.classOptionKey || fee.className), formatCurrencyMoney(fee.amount, workspace.currency))}</option>)}</select></label>
      <div><b className="text-sm">Classes concernées</b><label className="my-2 flex gap-2 text-sm"><input type="checkbox" checked={targets.length > 0 && selected.length === targets.length} onChange={(event) => setSelected(event.target.checked ? targets.map((fee) => fee.id) : [])}/>Toutes les classes concernées</label>{targets.map((fee) => <label key={fee.id} className="flex gap-2 py-1 text-sm"><input type="checkbox" checked={selected.includes(fee.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, fee.id] : selected.filter((id) => id !== fee.id))}/>{joinLabel(' · ', allocationClassLabel(fee.classOptionKey || fee.className), formatCurrencyMoney(fee.amount, workspace.currency))}</label>)}</div>
      {selected.some((id) => workspace.configs.some((item) => item.feeTypeId === id && item.draft)) && <Notice tone="wait">Les brouillons des classes sélectionnées seront remplacés après vérification de leur révision. Les autres classes et les versions historiques restent inchangées.</Notice>}
      {rubrics.map((rubric, index) => <div key={`ligne-${index}`} className="grid gap-2 rounded border p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)] sm:items-start" data-rubric-row><label className="grid min-w-0 gap-1 text-sm">Rubrique {index + 1}<select className="input" aria-label={`Rubrique ${index + 1}`} value={newName?.index === index ? "__new__" : rubric.id} onChange={(event) => {
          if (event.target.value === "__new__") { setNewName({ index, value: "" }); return; }
          const entry = catalog?.find((item) => item.id === event.target.value); setNewName(null); update(index, { id: entry?.id ?? "", name: entry?.name ?? "" });
        }}><option value="">Choisir une rubrique</option>{(catalog ?? []).filter((item) => (!item.hidden || item.id === rubric.id) && (item.id === rubric.id || !rubrics.some((row) => row.id === item.id))).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}{!catalog?.some((item) => item.id === rubric.id) && rubric.id && <option value={rubric.id}>{rubric.name}</option>}<option value="__new__">+ Nouvelle rubrique…</option></select>{!catalog && <StatusLoading label="Chargement des rubriques…" className="text-xs font-normal text-slate-500" />}
        {newName?.index === index && <ButtonBar as="span" className="flex flex-wrap gap-2" data-new-rubric><input className="input min-w-[11rem] flex-1" maxLength={80} placeholder="Nouvelle rubrique" aria-label="Nouvelle rubrique" value={newName.value} onChange={(event) => setNewName({ index, value: event.target.value })}/><button type="button" className="secondary-button shrink-0" disabled={creating || !newName.value.trim()} onClick={() => void createNamed(index)}>Ajouter</button></ButtonBar>}</label><label className="grid gap-1 text-sm">Mode<select className="input" value={rubric.mode} onChange={(event) => update(index, { mode: event.target.value as RubricInput["mode"] })}><option value="percent">Pourcentage</option><option value="fixed">Montant fixe</option></select></label><div className="grid min-w-0 gap-1 text-sm" data-value-row><label htmlFor={`valeur-ligne-${index}`}>{rubric.mode === "percent" ? "Pourcentage (%)" : `Montant (${workspace.currency})`}</label>
        {/* Version 1.20.1 : « Retirer la ligne » sur la même ligne que le champ du pourcentage. */}
        <div className="flex min-w-0 items-stretch gap-2"><input id={`valeur-ligne-${index}`} className="input min-w-0 flex-1" inputMode="decimal" value={rubric.value} onChange={(event) => update(index, { value: event.target.value })}/><button type="button" className="secondary-button shrink-0 px-3" disabled={rubrics.length === 1} onClick={() => { setNewName(null); setRubrics((rows) => rows.filter((_, rowIndex) => rowIndex !== index)); }}>Retirer la ligne</button></div></div></div>)}
      <button type="button" className="secondary-button" disabled={rubrics.length >= 40} onClick={() => setRubrics((rows) => [...rows, { id: "", name: "", mode: "percent", value: "" }])}>+ Ajouter une ligne</button>
    </fieldset>
    {showSocial && <section className="mt-4 grid gap-2 rounded border p-3" aria-label="Partie des cas sociaux" data-social-draft>
      <h3 className="font-bold">Cas sociaux et prises en charge</h3>
      <p className="text-sm">Partie des élèves qui ont une réduction ou une prise en charge. Elle reprend les mêmes rubriques ; les pourcentages s'appliquent à ce que l'élève paie vraiment (tarif moins sa réduction), et le reste va dans « Non affecté ». Elle sera publiée en même temps que la partie des élèves normaux ; si elle est différente, la phrase « PUBLIER LA PARTIE DEUX » sera demandée.</p>
      {socialLines.length ? <SocialLinesEditor lines={socialLines} currency={workspace.currency} disabled={busy || uncertain} copyLabel="Recopier la partie des élèves normaux"
        onChange={(next) => { request.current = null; setSocialOverrides(Object.fromEntries(next.filter((line) => { const own = rubrics.find((rubric) => rubric.id === line.id); return !own || line.removed || own.mode !== line.mode || own.value !== line.value; })
          .map((line) => [line.id, { mode: line.mode, value: line.value, ...(line.removed ? { removed: true } : {}) }]))); }}
        onCopyPartOne={() => { request.current = null; setSocialOverrides({}); }} />
        : <p className="text-sm text-slate-600">Choisissez d'abord les rubriques des élèves normaux.</p>}
    </section>}
    <h3 className="mt-4 font-bold">Aperçu par classe</h3>{preview.error && <Notice tone="wait" role="status">{preview.error}</Notice>}
    {preview.rows.map((row) => <section key={row.fee.id} className="my-2 rounded border p-3 text-sm"><h4 className="font-semibold">{joinLabel(' · ', allocationClassLabel(row.fee.classOptionKey || row.fee.className), formatCurrencyMoney(row.fee.amount, workspace.currency))}</h4><ul>{row.shares.map((share) => <li key={share.rubricId}>{row.rubrics.find((rubric) => rubric.id === share.rubricId)?.name ?? "Non affecté"} : {formatCurrencyMoney(share.amountMinor / 100, workspace.currency)} · {(share.amountMinor / toMoneyMinor(row.fee.amount) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %</li>)}</ul></section>)}
    <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Les rubriques n'ont pas pu être chargées" /><ErrorNotice error={error} />{uncertain && <p className="my-2 text-sm">L'enregistrement a peut-être abouti. La vérification renvoie exactement la même demande, sans nouvelle répartition.</p>}
    {/* Version 1.15.2 : les deux boutons se partagent toute la largeur, moitié-moitié. */}
    <div className="mt-4 grid w-full grid-cols-2 gap-2" data-editor-actions><button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={onClose}>Annuler</button><Action className="primary-button w-full justify-items-center" busy={busy} busyLabel="Enregistrement de la répartition…" busyShortLabel="Enregistrement…" disabled={!uncertain && (!!preview.error || !!social?.error)} onClick={() => void save()}>{uncertain ? "Vérifier la même demande" : "Enregistrer"}</Action></div>
  </div></AdminDrawer>;
}
