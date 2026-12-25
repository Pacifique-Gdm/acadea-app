import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { schoolYearOpeningDecision } from "../../../api/_lib/schoolYearOpening.js";
import type { ReactNode } from "react";
import { ArrowRightLeft, BookOpen, CalendarRange, Download, FileClock, HeartPulse, Landmark, Layers, Network, Printer, Settings, UsersRound } from "lucide-react";
import { AdminDrawer, ImageUploadField, LoadingSkeleton } from "../../components/ui";
import type { MenuTool } from "../../components/ui/MenuFamilies";
import { RoleMenuFamilies, feeAllocationTool, myOwnSpaceFamily, roleFamily } from "../menu/RoleMenuFamilies";
import { useExpenseCurrencyResolution } from "../../hooks/useResolvedExpenseCurrencies";
import type { AppUser, Coordination, CoordinationYearGovernance, PersonnelProfile, School, SubCoordination } from "../../types";
import { loadCoordinationReadModel, type CoordinationReadModel } from "../../services/coordinationReadModel";
import { closeCoordinationSchoolYears, coordinationYearStatusCache, coordinationYearStatusKey, loadCoordinationSchoolYearStatus, openCoordinationSchoolYears, reactivateCoordinationSchoolYears, YEAR_CONFIRMATIONS, type CoordinationSchoolYearRow, type CoordinationSchoolYearStatus } from "../../services/coordinationSchoolYears";
import { loadCoordinationPersonnelProfile, transferCoordinationPersonnel, updateCoordinationSettings } from "../../services/coordinationService";
import { pdfSection, pdfTable, renderAcadPdfPreview } from "../../utils/pdf";
import { activityTimestamp, auditActionLabel, formatActivityDateTime, isSuperAdministratorAuditLog } from "../../utils/activityHistory";
import { auditActorName, historyDay } from "../../utils/auditLabels";
import { personFunctionLabel } from "../../utils/roleLabels";
import { coordinationPdfInstitution } from "./coordinationPdfInstitution";
import { FeeAllocationEntry } from "../menu/FeeAllocationDrawer";
import { AllocationJustifications, parseJustifications } from "../../components/AllocationJustifications";
import { allocationRequest } from "../../services/feeAllocation";
import { SubCoordinationManagement } from "./SubCoordinationManagement";
import { AllocationTemplateEditor } from "./AllocationTemplateEditor";
import { INTERNAL_PERSONNEL_ROLES, isInternalPersonnel, personnelRoleLabels } from "../../services/personnel";
import { PersonnelProfileReadOnly } from "../../components/personnel/PersonnelProfileReadOnly";
import { printPersonnelProfilePdf } from "../../utils/personnelPdf";
import { groupCoordinationFinancialsByCurrency } from "../../utils/coordinationFinancialsByCurrency";
import { coordinationMenuFinancialInputs } from "./coordinationMenuFinancials";
import { formatCurrencyMoney } from "../../utils/currency";
import { financialDateRangeError, localDateInputValue, schoolYearDatesFromName } from "../../utils/coordinationDates";
import { SocialSupportDrawer } from "../menu/SocialSupportDrawer";
import { cashInflowNatureLabel } from "../../utils/cashInflowCategory";
import { userFacingError } from "../../utils/userFacingError";
import { typedTextSaved } from "../../components/ui/typedFields";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { formatPercentFr } from "../../utils/percentFr";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { usePhone } from "../../hooks/useSmallPhone";

type Drawer = "fees" | "finance" | "personnel" | "years" | "settings" | "history" | "subCoordinations" | "socialSupport" | "templates";
const emptyModel: CoordinationReadModel = { students: [], feeTypes: [], payments: [], expenses: [], personnel: [], schoolYears: [], auditLogs: [] };
const roleLabel: Record<string, string> = personnelRoleLabels;
const PERSONNEL_TRANSFER_CONFIRMATION = "MUTER CE PERSONNEL";
const localDate = localDateInputValue;
const emptyTransferForm = () => ({ destinationSchoolId: "", mutationDate: localDate(), reason: "", confirmation: "" });

export function CoordinationMenu({ coordination, schools, selectedSchoolId, onSchoolChange, principalCoordinatorName, user, subCoordination, onLogout, refreshToken = 0 }: { coordination: Coordination; schools: School[]; selectedSchoolId: string; onSchoolChange?: (id: string) => void; principalCoordinatorName: string; user: AppUser; subCoordination?: SubCoordination | null; onLogout: () => void; refreshToken?: number }) {
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [model, setModel] = useState<CoordinationReadModel>(emptyModel);
  const expenseResolution = useExpenseCurrencyResolution(model.expenses);
  const resolvedExpenses = expenseResolution.rows;
  const phone = usePhone();
  const [loadedModelScope, setLoadedModelScope] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const [search, setSearch] = useState("");
  const [personnelRole, setPersonnelRole] = useState("");
  const [personnelStatus, setPersonnelStatus] = useState("");
  const [from, setFrom] = useState(localDate);
  const [to, setTo] = useState(localDate);
  const [financialDateError, setFinancialDateError] = useState("");
  const yearStatusKey = coordinationYearStatusKey({ uid: user.id, coordinationId: coordination.id, subCoordinationId: user.subCoordinationId, refreshToken });
  const cachedYearStatus = coordinationYearStatusCache.peek(yearStatusKey);
  const [yearRows, setYearRows] = useState<CoordinationSchoolYearRow[]>(() => cachedYearStatus?.rows.filter((row) => schools.some((school) => school.id === row.schoolId)) ?? []);
  const [referenceYear, setReferenceYear] = useState<string | null>(() => cachedYearStatus?.referenceYear ?? null);
  const [yearName, setYearName] = useState("");
  const [yearBusy, setYearBusy] = useState(false);
  const yearLock = useRef(false);
  const [yearStatusReady, setYearStatusReady] = useState(() => Boolean(cachedYearStatus));
  const [yearGovernance, setYearGovernance] = useState<CoordinationYearGovernance | null>(() => cachedYearStatus?.governance ?? null);
  const [yearConfirmation, setYearConfirmation] = useState<{ action: "close" | "reactivate"; value: string; requestId: string } | null>(null);
  const [yearResults, setYearResults] = useState<Array<{ schoolId: string; status: string; reason?: string }>>([]);
  const [settingsForm, setSettingsForm] = useState({ name: coordination.name, code: coordination.code ?? "", phone: coordination.phone ?? "", email: coordination.email ?? "", address: coordination.address ?? "", logoUrl: coordination.logoUrl ?? "" });
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [drawerSchoolId, setDrawerSchoolId] = useState(selectedSchoolId);
  const [selectedPersonnel, setSelectedPersonnel] = useState<AppUser>();
  const [selectedPersonnelProfile, setSelectedPersonnelProfile] = useState<PersonnelProfile>();
  const [personnelProfileReady, setPersonnelProfileReady] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferForm, setTransferForm] = useState(emptyTransferForm);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState("");
  const [transferMessage, setTransferMessage] = useState("");
  const allSchoolIds = useMemo(() => schools.map((item) => item.id), [schools]);
  const schoolIds = useMemo(() => drawerSchoolId ? [drawerSchoolId] : allSchoolIds, [allSchoolIds, drawerSchoolId]);
  const modelScope = `${coordination.id}:${allSchoolIds.join("|")}:${user.subCoordinationId ?? ""}:${refreshToken}:${drawer ?? ""}`;
  const financialVerificationReady = loadedModelScope === modelScope && !loading && !error && expenseResolution.status === "ready";

  useEffect(() => { setSettingsForm({ name: coordination.name, code: coordination.code ?? "", phone: coordination.phone ?? "", email: coordination.email ?? "", address: coordination.address ?? "", logoUrl: coordination.logoUrl ?? "" }); }, [coordination]);
  const applyYearStatus = useCallback((result: CoordinationSchoolYearStatus) => {
    setYearRows(result.rows.filter((row) => allSchoolIds.includes(row.schoolId))); setReferenceYear(result.referenceYear); setYearGovernance(result.governance); setYearStatusReady(true);
  }, [allSchoolIds]);
  useEffect(() => {
    // Le tiroir « Année scolaire » n'affiche que l'état des années : il ne relit plus les élèves,
    // frais, paiements, dépenses, personnels et journaux à chaque ouverture.
    if (!drawer || drawer === "years") return undefined;
    // « Modèles de répartition » n'affiche aucune donnée d'école : rien à lire. Avant, chaque changement
    // dans une école relançait cette lecture et « Chargement… » faisait sauter le formulaire.
    if (drawer === "templates") return undefined;
    // Lot lectures 2 : « Paramètres » n'affiche que la coordination et le nombre d'écoles, et « Sous-coordinations »
    // lit ses propres données. Ils lançaient la lecture complète du modèle (≈ 19 700 lectures pour 20 écoles) sans s'en servir.
    if (drawer === "settings" || drawer === "subCoordinations") { setLoading(false); setErrorLoad(""); return undefined; }
    let cancelled = false; setLoading(true); setErrorLoad("");
    loadCoordinationReadModel(coordination.id, allSchoolIds, user.subCoordinationId).then((result) => { if (!cancelled) { setModel(result); setLoadedModelScope(modelScope); } }).catch((cause) => { if (!cancelled) setErrorLoad(userFacingError(cause, "Chargement impossible.")); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [allSchoolIds, coordination.id, drawer, modelScope, refreshToken, user.subCoordinationId, errorLoadRetry.token]);
  useEffect(() => {
    if (drawer !== "years") return undefined;
    // Déjà chargé pendant la session (même clé) : affiché tout de suite, aucun nouvel appel.
    const cached = coordinationYearStatusCache.peek(yearStatusKey);
    if (cached) { applyYearStatus(cached); return undefined; }
    let cancelled = false; setYearStatusReady(false); setErrorLoad("");
    coordinationYearStatusCache.load(yearStatusKey, loadCoordinationSchoolYearStatus).then((result) => { if (!cancelled) applyYearStatus(result); }).catch((cause) => { if (!cancelled) setErrorLoad(loadErrorMessage(cause)); });
    return () => { cancelled = true; };
  }, [applyYearStatus, drawer, yearStatusKey, errorLoadRetry.token]);
  useEffect(() => {
    if (!selectedPersonnel?.schoolId) { setSelectedPersonnelProfile(undefined); setPersonnelProfileReady(false); return undefined; }
    let cancelled = false;
    setPersonnelProfileReady(false);
    loadCoordinationPersonnelProfile(selectedPersonnel.id).then((profile) => { if (!cancelled) setSelectedPersonnelProfile(profile ?? undefined); }).catch(() => { if (!cancelled) setErrorLoad("Impossible de charger la fiche Personnel."); }).finally(() => { if (!cancelled) setPersonnelProfileReady(true); });
    return () => { cancelled = true; };
  }, [selectedPersonnel, errorLoadRetry.token]);

  const schoolName = (id?: string) => schools.find((item) => item.id === id)?.name ?? id ?? "—";
  const scopedSchools = schools.filter((school) => schoolIds.includes(school.id));
  const activeYearBySchool = new Map(scopedSchools.map((school) => [school.id, school.activeSchoolYearId]));
  const inActiveSchoolYear = (item: { schoolId: string; schoolYearId: string }) => activeYearBySchool.get(item.schoolId) === item.schoolYearId;
  const students = model.students.filter((item) => inActiveSchoolYear(item) && (item.status ?? "ACTIVE") === "ACTIVE");
  const fees = model.feeTypes.filter(inActiveSchoolYear);
  const financeInputs = coordinationMenuFinancialInputs({ schools: scopedSchools, students, feeTypes: fees, payments: model.payments, expenses: resolvedExpenses, cashInflows: model.cashInflows ?? [], from, to });
  const { formerStudentPayments, arrearsPayments } = financeInputs;
  const personnel = model.personnel.filter((item) => { const inactive = item.active === false || item.status === "inactive"; return isInternalPersonnel(item) && typeof item.schoolId === "string" && schoolIds.includes(item.schoolId) && (!personnelRole || item.role === personnelRole) && (!personnelStatus || (personnelStatus === "inactive" ? inactive : !inactive)) && `${item.name} ${item.email ?? ""} ${item.role}`.toLowerCase().includes(search.toLowerCase()); });
  // Anciennes lignes sans nom d'auteur : retrouvé parmi le personnel lu et la personne connectée.
  const historyPeople = [user, ...model.personnel];
  const logs = model.auditLogs.filter((item) => { const authorized = user.role === "coordination_admin" ? (item.coordinationId === coordination.id || Boolean(item.schoolId && allSchoolIds.includes(item.schoolId))) : (item.subCoordinationId === user.subCoordinationId || Boolean(item.schoolId && allSchoolIds.includes(item.schoolId))); return authorized && !isSuperAdministratorAuditLog(item) && (!drawerSchoolId || item.schoolId === drawerSchoolId) && `${auditActionLabel(item)} ${auditActorName(item, historyPeople, "")} ${item.details ?? ""}`.toLowerCase().includes(search.toLowerCase()); }).sort((a, b) => activityTimestamp(b.createdAt) - activityTimestamp(a.createdAt));
  const visibleYearRows = yearRows.filter((row) => schoolIds.includes(row.schoolId));
  const financialGroups = groupCoordinationFinancialsByCurrency(financeInputs.input);
  // « Types de frais » n'a pas de dates : il compte toute l'année active (mêmes règles, sans les dates du « Rapport financier »).
  const feeYearInputs = coordinationMenuFinancialInputs({ schools: scopedSchools, students, feeTypes: fees, payments: model.payments, expenses: resolvedExpenses, cashInflows: model.cashInflows ?? [] });
  const feeGroups = groupCoordinationFinancialsByCurrency(feeYearInputs.input);
  const withFormer = (amount: number, group: { formerPaid?: number; currency: "USD" | "CDF" }) => `${formatCurrencyMoney(amount, group.currency)}${(group.formerPaid ?? 0) > 0 ? ` (dont anciens élèves : ${formatCurrencyMoney(group.formerPaid ?? 0, group.currency)})` : ""}`;
  const hasUnknownFinanceCurrency = financialGroups.some((group) => (group.unknownCurrencyCount ?? 0) > 0) || financeInputs.unknownCollectedCurrency;
  const hasUnknownFeeCurrency = feeGroups.some((group) => (group.unknownCurrencyCount ?? 0) > 0) || feeYearInputs.unknownCollectedCurrency;
  const hasUnknownFinancialCurrency = drawer === "fees" ? hasUnknownFeeCurrency : hasUnknownFinanceCurrency;

  function updateFinancialDate(boundary: "from" | "to", value: string) {
    const nextFrom = boundary === "from" ? value : from;
    const nextTo = boundary === "to" ? value : to;
    const nextError = financialDateRangeError(nextFrom, nextTo);
    if (boundary === "from") setFrom(value); else setTo(value);
    setFinancialDateError(nextError);
  }

  async function exportPdf(kind: Exclude<Drawer, "settings" | "subCoordinations" | "socialSupport" | "templates">) {
    if ((kind === "finance" || kind === "fees") && (!financialVerificationReady || (kind === "fees" ? hasUnknownFeeCurrency : hasUnknownFinanceCurrency))) return;
    if (kind === "finance") {
      const dateError = financialDateRangeError(from, to);
      setFinancialDateError(dateError);
      if (dateError) return;
    }
    const contextSchool = schools.find((item) => item.id === drawerSchoolId) ?? schools[0]; if (!contextSchool) return;
    const context = drawerSchoolId ? contextSchool.name : "Toutes les écoles";
    const sections = kind === "fees" ? feeGroups.map((group) => pdfSection(`Types de frais — ${group.currency}`, pdfTable([{ header: "Type", render: (item) => item.name }, { header: "Officiel", render: (item) => formatCurrencyMoney(item.official ?? item.expected, group.currency) }, { header: "Réductions", render: (item) => formatCurrencyMoney(item.reduction ?? 0, group.currency) }, { header: "Net exigible", render: (item) => formatCurrencyMoney(item.expected, group.currency) }, { header: "Payé", render: (item) => formatCurrencyMoney(item.paid, group.currency) }, { header: "Solde", render: (item) => formatCurrencyMoney(item.remaining, group.currency) }, { header: "%", render: (item) => formatPercentFr(item.rate) }], group.feeProgressRows, "Aucun type de frais applicable.", { fitContent: true })))
      : kind === "finance" ? [...financialGroups.flatMap((group) => [pdfSection(`Synthèse financière — ${group.currency}`, pdfTable([{ header: "Indicateur", render: (item) => item.label }, { header: "Montant", render: (item) => item.former ? withFormer(item.value, group) : formatCurrencyMoney(item.value, group.currency) }], [{ label: "Officiel", value: group.official }, { label: "Réductions", value: group.reduction }, { label: "Net exigible", value: group.expected, former: true }, { label: "Frais encaissés", value: group.paid, former: true }, { label: "Dépenses", value: group.expenses }, { label: "Reste à payer", value: group.remaining }, ...(group.overpaid > 0 ? [{ label: "Trop-perçu des élèves", value: group.overpaid }] : [])], "Aucune opération.", { fitContent: true })), pdfSection(`Paiements — ${group.currency}`, pdfTable([{ header: "École", render: (item) => schoolName(item.schoolId) }, { header: "Date", render: (item) => historyDay(item.paidAt) }, { header: "Montant", render: (item) => formatCurrencyMoney(item.amount, group.currency) }], group.payments, "Aucun paiement.", { fitContent: true })), pdfSection(`Dépenses — ${group.currency}`, pdfTable([{ header: "École", render: (item) => schoolName(item.schoolId) }, { header: "Date", render: (item) => historyDay(item.spentAt) }, { header: "Montant", render: (item) => formatCurrencyMoney(item.amount, group.currency) }], group.expenseRows, "Aucune dépense.", { fitContent: true }))]), ...(["USD", "CDF"] as const).filter((currency) => arrearsPayments.some((payment) => payment.currency === currency)).map((currency) => pdfSection(`Arriérés encaissés — ${currency} (hors recouvrement courant)`, pdfTable([{ header: "École", render: (item) => schoolName(item.schoolId) }, { header: "Date", render: (item) => historyDay(item.paidAt) }, { header: "Année d'origine", render: (item) => item.debtSchoolYearName ?? item.schoolYearId }, { header: "Frais", render: (item) => item.feeName ?? item.feeTypeId }, { header: "Montant", render: (item) => formatCurrencyMoney(item.amount, currency) }], arrearsPayments.filter((payment) => payment.currency === currency), "Aucun arriéré.", { fitContent: true }))), ...(["USD", "CDF"] as const).filter((currency) => formerStudentPayments.some((payment) => payment.currency === currency)).map((currency) => pdfSection(`Paiements anciens élèves — ${currency}`, pdfTable([{ header: "École", render: (item) => schoolName(item.schoolId) }, { header: "Date", render: (item) => historyDay(item.paidAt) }, { header: "Année d'origine", render: (item) => item.debtSchoolYearName ?? item.schoolYearId }, { header: "Frais", render: (item) => item.feeName ?? item.feeTypeId }, { header: "Montant", render: (item) => formatCurrencyMoney(item.amount, currency) }], formerStudentPayments.filter((payment) => payment.currency === currency), "Aucun paiement.", { fitContent: true })))]
      : kind === "personnel" ? [pdfSection("Personnels", pdfTable([{ header: "École", render: (item) => schoolName(item.schoolId) }, { header: "Nom", render: (item) => item.name }, { header: "Fonction", render: (item) => personFunctionLabel(item) }, { header: "Statut", render: (item) => item.active === false || item.status === "inactive" ? "Inactif" : "Actif" }], personnel, "Aucun personnel.", { fitContent: true }))]
      : kind === "years" ? [pdfSection("Années scolaires", pdfTable([{ header: "École", render: (item) => item.schoolName }, { header: "Année active", render: (item) => item.activeYear?.name ?? "Aucune" }, { header: "Alignement", render: (item) => !referenceYear || item.activeYear?.name === referenceYear ? "Alignée" : "Année scolaire non alignée" }], visibleYearRows, "Aucune école.", { fitContent: true }))]
      : [pdfSection("Historique", pdfTable([{ header: "Date", render: (item) => formatActivityDateTime(item.createdAt) }, { header: "École", render: (item) => schoolName(item.schoolId) }, { header: "Action", render: (item) => (auditActionLabel(item)) }, { header: "Acteur", render: (item) => (auditActorName(item, historyPeople, "—")) }], logs, "Aucune activité.", { fitContent: true }))];
    if (kind === "finance") sections.push(...financialGroups.map((group) => pdfSection(
      `Autres entrées de caisse — ${group.currency} · Total ${formatCurrencyMoney(group.cashInflows, group.currency)}`,
      pdfTable([
        { header: "École", render: (item) => schoolName(item.schoolId) },
        { header: "Date", render: (item) => historyDay(item.entryDate) },
        { header: "Nature", render: (item) => (cashInflowNatureLabel(item)) },
        { header: "Provenance", render: (item) => item.source },
        { header: "Description", render: (item) => item.description },
        { header: "Montant", render: (item) => formatCurrencyMoney(item.amount, group.currency) },
      ], group.cashInflowRows, "Aucune autre entrée de caisse.", { fitContent: true }),
    )));
    // Vrai texte pour tous (types de frais et finances : essayés au centime au vrai écran, oui de Pacifique du 22/12/2026).
    await renderAcadPdfPreview({ vectorText: true, filename: `coordination-${kind}-${drawerSchoolId || "toutes"}.pdf`, title: `Coordination — ${items.find(([key]) => key === kind)?.[1] ?? "Document"}`, school: coordinationPdfInstitution(coordination, contextSchool), subtitle: context, sections });
  }

  async function saveSettings() { if (user.role !== "coordination_admin" || settingsBusy) return; setSettingsBusy(true); setError(""); try { await updateCoordinationSettings(settingsForm); typedTextSaved(); } catch (cause) { setError(userFacingError(cause, "Enregistrement impossible.")); } finally { setSettingsBusy(false); } }
  async function mutateYears(action: "close" | "reactivate" | "open") {
    if (yearLock.current || !yearStatusReady) return;
    if (user.role !== "coordination_admin") { setError("La gouvernance annuelle reste réservée au Coordinateur principal."); return; }
    if (action !== "open" && (yearConfirmation?.action !== action || !confirmationMatches(yearConfirmation.value, YEAR_CONFIRMATIONS[action]))) return;
    // Lot 15 : même règle que le serveur (année en avance ou passée refusée, avec un message clair).
    const opening = action === "open" ? schoolYearOpeningDecision(yearName) : null;
    if (opening && !opening.ok) { setError(loadErrorMessage(opening)); return; }
    const dates = opening?.ok ? { startsAt: opening.startsAt, endsAt: opening.endsAt } : null;
    yearLock.current = true;
    setYearBusy(true); setError("");
    try {
      const response = action === "close"
        ? await closeCoordinationSchoolYears(yearConfirmation!.value, yearConfirmation!.requestId)
        : action === "reactivate"
          ? await reactivateCoordinationSchoolYears(yearConfirmation!.value, yearGovernance?.operationId ?? "", yearConfirmation!.requestId)
          : await openCoordinationSchoolYears({ name: yearName, startsAt: dates?.startsAt ?? "", endsAt: dates?.endsAt ?? "", requestId: crypto.randomUUID() });
      setYearResults(response.results);
      setYearConfirmation(null);
      setYearStatusReady(false);
      const status = await loadCoordinationSchoolYearStatus();
      coordinationYearStatusCache.set(yearStatusKey, status);
      applyYearStatus(status);
    } catch (cause) { setError(userFacingError(cause, "Opération impossible.")); }
    finally { yearLock.current = false; setYearBusy(false); }
  }
  function openPersonnelTransfer() { setTransferForm(emptyTransferForm()); setTransferError(""); setTransferMessage(""); setTransferOpen(true); }
  function closePersonnelTransfer() { if (transferBusy) return; setTransferOpen(false); setTransferForm(emptyTransferForm()); setTransferError(""); }
  async function submitPersonnelTransfer() {
    if (!selectedPersonnel?.schoolId || user.role !== "coordination_admin" || transferBusy || transferForm.confirmation !== PERSONNEL_TRANSFER_CONFIRMATION) return;
    setTransferBusy(true); setTransferError("");
    try {
      const result = await transferCoordinationPersonnel({ personnelId: selectedPersonnel.id, sourceSchoolId: selectedPersonnel.schoolId, ...transferForm });
      setModel((current) => ({ ...current, personnel: current.personnel.map((item) => item.id === result.user.id ? result.user : item) }));
      setSelectedPersonnel(result.user);
      setSelectedPersonnelProfile(result.profile ?? undefined);
      setTransferMessage(`Personnel muté vers ${schoolName(result.destinationSchoolId)} avec succès.`);
      setTransferOpen(false);
      setTransferForm(emptyTransferForm());
    } catch (cause) {
      setTransferError(userFacingError(cause, "Mutation impossible."));
    } finally {
      setTransferBusy(false);
    }
  }

  const items = [["socialSupport", "Cas sociaux et prises en charge", HeartPulse], ["fees", "Types de frais", BookOpen], ...(user.role === "coordination_admin" ? [["templates", "Modèles de répartition", Layers] as const] : []), ["finance", "Rapport financier", Landmark], ["personnel", "Personnels", UsersRound], ["settings", "Paramètres coordination", Settings], ["history", "Historique", FileClock], ...(user.role === "coordination_admin" ? [["subCoordinations", "Sous-coordinations", Network] as const] : []), ["years", "Année scolaire", CalendarRange]] as const;
  function settingsContent(): ReactNode { if (subCoordination || user.role !== "coordination_admin") return <><p className="break-words"><b>{subCoordination ? "Circonscription" : "Coordination"} :</b> {subCoordination?.circumscription ?? coordination.name}</p>{subCoordination && <><p className="break-words"><b>Sous-coordinateur :</b> {user.name}</p><p><b>Statut :</b> {subCoordination.active ? "Actif" : "Archivé"}</p></>}<p><b>Écoles attribuées :</b> {schools.length}</p><p className="rounded bg-slate-50 p-3">Ces paramètres sont disponibles en lecture seule.</p></>; return <><label className="grid min-w-0 gap-1 font-semibold">Nom<input className="input min-w-0 w-full" value={settingsForm.name} onChange={(event) => setSettingsForm({ ...settingsForm, name: event.target.value })} disabled={settingsBusy} /></label><label className="grid min-w-0 gap-1 font-semibold">Sigle / code<input className="input min-w-0 w-full" value={settingsForm.code} onChange={(event) => setSettingsForm({ ...settingsForm, code: event.target.value })} disabled={settingsBusy} /></label><label className="grid min-w-0 gap-1 font-semibold">Téléphone<input className="input min-w-0 w-full" value={settingsForm.phone} onChange={(event) => setSettingsForm({ ...settingsForm, phone: event.target.value })} disabled={settingsBusy} /></label><label className="grid min-w-0 gap-1 font-semibold">E-mail<input className="input min-w-0 w-full" type="email" value={settingsForm.email} onChange={(event) => setSettingsForm({ ...settingsForm, email: event.target.value })} disabled={settingsBusy} /></label><label className="grid min-w-0 gap-1 font-semibold">Adresse<input className="input min-w-0 w-full" value={settingsForm.address} onChange={(event) => setSettingsForm({ ...settingsForm, address: event.target.value })} disabled={settingsBusy} /></label><ImageUploadField label="Photo / Logo de la Coordination" value={settingsForm.logoUrl} onChange={(logoUrl) => setSettingsForm({ ...settingsForm, logoUrl })} maxWidth={700} maxBytes={250 * 1024} disabled={settingsBusy} previewFit="contain" /><p className="break-words"><b>Coordinateur principal :</b> {principalCoordinatorName || "Non renseigné"}</p><p><b>Écoles :</b> {schools.length} (lecture seule)</p></>; }
  function drawerContent(): ReactNode {
    // Lot 7 : modèle commun de répartition (Coordinateur principal seulement ; le serveur le vérifie aussi).
    if (drawer === "templates") return user.role === "coordination_admin" ? <AllocationTemplateEditor /> : null;
    if (drawer === "socialSupport" && (loading || loadedModelScope !== modelScope)) return <LoadingSkeleton label="Chargement des écoles autorisées…" shape="rows" />;
    if (drawer === "socialSupport") return scopedSchools[0]
      ? <SocialSupportDrawer user={user} school={scopedSchools[0]} scopeSchools={scopedSchools} years={model.schoolYears} data={model} readOnly />
      : <p>Aucun établissement autorisé dans ce périmètre.</p>;
    if ((drawer === "fees" || drawer === "finance") && !financialVerificationReady) return expenseResolution.status === "error"
      ? <Notice tone="error" role="alert">Vérification des devises indisponible : {expenseResolution.message}</Notice>
      : <LoadingSkeleton label="Vérification des données et devises historiques en cours…" shape="rows" count={3} />;
    if ((drawer === "fees" || drawer === "finance") && hasUnknownFinancialCurrency) return <Notice tone="error" role="alert">Les chiffres ne peuvent pas s'afficher : une ancienne opération n'a pas la bonne monnaie. Contactez l'équipe Acadéa.</Notice>;
    if (drawer === "fees") return <>{feeGroups.map((group) => <section key={group.currency} className="grid gap-2 rounded border border-slate-200 p-3"><h3 className="font-bold text-ink">Types de frais — {group.currency}</h3><ReadTable headers={["Type", "Officiel", "Réductions", "Net exigible", "Payé", "Solde", "%"]} rows={group.feeProgressRows.map((item) => [item.name, formatCurrencyMoney(item.official ?? item.expected, group.currency), formatCurrencyMoney(item.reduction ?? 0, group.currency), formatCurrencyMoney(item.expected, group.currency), formatCurrencyMoney(item.paid, group.currency), formatCurrencyMoney(item.remaining, group.currency), formatPercentFr(item.rate)])} /></section>)}</>;
    if (drawer === "finance") return <>
      <ErrorNotice error={financialDateError} />
      {financialGroups.map((group) => <section key={group.currency} className="grid gap-3 rounded border border-slate-200 p-3">
        <h3 className="font-bold text-ink">Synthèse financière — {group.currency}</h3>
        <ReadTable headers={["Indicateur", "Montant"]} rows={[["Officiel", formatCurrencyMoney(group.official, group.currency)], ["Réductions", formatCurrencyMoney(group.reduction, group.currency)], ["Net exigible", withFormer(group.expected, group)], ["Frais encaissés", withFormer(group.paid, group)], ["Dépenses", formatCurrencyMoney(group.expenses, group.currency)], ["Reste à payer", formatCurrencyMoney(group.remaining, group.currency)], ...(group.overpaid > 0 ? [["Trop-perçu des élèves", formatCurrencyMoney(group.overpaid, group.currency)]] : []), ["Recouvrement", formatPercentFr(group.recoveryRate)]]} />
        <p className="text-sm font-semibold">Autres entrées de caisse : {formatCurrencyMoney(group.cashInflows, group.currency)}</p>
        <h4 className="font-semibold text-ink">Autres entrées de caisse — {group.currency}</h4>
        <ReadTable headers={["École", "Date", "Nature", "Provenance", "Description", "Montant"]} rows={group.cashInflowRows.map((item) => [schoolName(item.schoolId), historyDay(item.entryDate), cashInflowNatureLabel(item), item.source, item.description, formatCurrencyMoney(item.amount, group.currency)])} />
        <h4 className="font-semibold text-ink">Paiements — {group.currency}</h4>
        <ReadTable headers={["École", "Date", "Montant"]} rows={group.payments.map((item) => [schoolName(item.schoolId), historyDay(item.paidAt), formatCurrencyMoney(item.amount, group.currency)])} />
        <h4 className="font-semibold text-ink">Dépenses — {group.currency}</h4>
        <ReadTable headers={["École", "Date", "Montant"]} rows={group.expenseRows.map((item) => [schoolName(item.schoolId), historyDay(item.spentAt), formatCurrencyMoney(item.amount, group.currency)])} />
      </section>)}
      {(["USD", "CDF"] as const).filter((currency) => arrearsPayments.some((payment) => payment.currency === currency)).map((currency) => <section key={`arrears-${currency}`} className="grid gap-2 rounded border border-amber-200 bg-amber-50 p-3">
        <h3 className="font-bold text-ink">Arriérés encaissés — {currency} (hors recouvrement courant)</h3>
        <ReadTable headers={["École", "Date", "Année d'origine", "Frais", "Montant"]} rows={arrearsPayments.filter((payment) => payment.currency === currency).map((payment) => [schoolName(payment.schoolId), historyDay(payment.paidAt), payment.debtSchoolYearName ?? payment.schoolYearId, payment.feeName ?? payment.feeTypeId, formatCurrencyMoney(payment.amount, currency)])} />
      </section>)}
      {(["USD", "CDF"] as const).filter((currency) => formerStudentPayments.some((payment) => payment.currency === currency)).map((currency) => <section key={`former-${currency}`} data-testid="coordination-former-student-payments" className="grid gap-2 rounded border border-amber-200 bg-amber-50 p-3">
        <h3 className="font-bold text-ink">Paiements anciens élèves — {currency}</h3>
        <ReadTable headers={["École", "Date", "Année d'origine", "Frais", "Montant"]} rows={formerStudentPayments.filter((payment) => payment.currency === currency).map((payment) => [schoolName(payment.schoolId), historyDay(payment.paidAt), payment.debtSchoolYearName ?? payment.schoolYearId, payment.feeName ?? payment.feeTypeId, formatCurrencyMoney(payment.amount, currency)])} />
      </section>)}
    </>;
    if (drawer === "personnel") return <ReadTable headers={["École", "Nom", "Fonction", "Statut"]} rows={personnel.map((item) => [schoolName(item.schoolId), <button type="button" className="text-left font-semibold text-blue-700 hover:underline" onClick={() => setSelectedPersonnel(item)}>{item.name}</button>, personFunctionLabel(item), item.active === false || item.status === "inactive" ? "Inactif" : "Actif"])} />;
    if (drawer === "years") return <><ReadTable headers={["École", "Année active", "Alignement"]} rows={visibleYearRows.map((item) => [item.schoolName, item.activeYear?.name ?? "Aucune", !referenceYear || item.activeYear?.name === referenceYear ? "Alignée" : "Année non alignée"])} />{yearResults.length > 0 && <ReadTable headers={["École", "Résultat", "Motif"]} rows={yearResults.map((item) => [schoolName(item.schoolId), item.status, item.reason ?? "—"])} />}{user.role === "coordination_admin" ? <div className="grid min-w-0 gap-2 rounded border p-3"><label className="grid gap-1 text-sm font-semibold">Nouvelle année scolaire<input className="input min-w-0 w-full" placeholder="2027-2028" value={yearName} onChange={(event) => setYearName(event.target.value)} /></label><p className="text-xs text-slate-500">La période est calculée automatiquement du 1er septembre au 31 juillet.</p></div> : <Notice tone="info">Consultation uniquement. L’ouverture et la clôture restent réservées au Coordinateur principal.</Notice>}</>;
    if (drawer === "settings") return <div className="grid gap-3 text-sm">{settingsContent()}</div>;
    if (drawer === "history") return <>
      <ReadTable headers={["Date", "École", "Action", "Acteur"]} rows={logs.map((item) => [formatActivityDateTime(item.createdAt), schoolName(item.schoolId), auditActionLabel(item), auditActorName(item, historyPeople, "—")])} />
      {/* Lot « 3 étapes » : justifications de la répartition, seulement pour une école supervisée (le serveur le vérifie). */}
      <section aria-label="Justifications de la répartition des frais" className="mt-3 grid gap-1 rounded border p-3" data-coordination-justifications>
        <h3 className="text-sm font-semibold">Répartition des frais : justifications des écritures</h3>
        {drawerSchoolId ? <AllocationJustifications key={drawerSchoolId} refreshToken={refreshToken} load={async () => parseJustifications(await allocationRequest<unknown>("get-justifications", { schoolId: drawerSchoolId }))} />
          : <p className="text-left text-sm">Choisissez une école pour voir les justifications de sa répartition des frais.</p>}
      </section>
    </>;
    return user.role === "coordination_admin" ? <SubCoordinationManagement coordination={coordination} schools={schools} currentUser={user} /> : null;
  }
  function drawerToolbar(): ReactNode {
    if (drawer === "fees") return <SchoolPdfControls schools={schools} schoolId={drawerSchoolId} user={user} onSchoolChange={setDrawerSchoolId} onExport={() => void exportPdf("fees")}/>;
    if (drawer === "finance") {
      const dates = <><input className="input min-w-0 w-full" data-line="date" aria-label="Date de début" type="date" max={localDate()} value={from} onChange={(event) => updateFinancialDate("from", event.target.value)} /><input className="input min-w-0 w-full" data-line="date" aria-label="Date de fin" type="date" max={localDate()} value={to} onChange={(event) => updateFinancialDate("to", event.target.value)} /></>;
      return <div className="grid min-w-0 gap-2" data-drawer-line><SchoolPdfControls schools={schools} schoolId={drawerSchoolId} user={user} onSchoolChange={setDrawerSchoolId} onExport={() => void exportPdf("finance")} phoneFilters={phone ? dates : undefined}/>{!phone && <div className="grid min-w-0 gap-2 sm:grid-cols-2" data-drawer-line-group>{dates}</div>}</div>;
    }
    if (drawer === "personnel") {
      const lists = <><select className="input min-w-0 w-full" data-line="list-mid" aria-label="Filtrer par rôle" value={personnelRole} onChange={(event) => setPersonnelRole(event.target.value)}><option value="">Tous rôles</option>{INTERNAL_PERSONNEL_ROLES.map((role) => <option key={role} value={role}>{roleLabel[role]}</option>)}</select><select className="input min-w-0 w-full" data-line="list-short" aria-label="Filtrer par statut" value={personnelStatus} onChange={(event) => setPersonnelStatus(event.target.value)}><option value="">Tous statuts</option><option value="active">Actifs</option><option value="inactive">Inactifs</option></select></>;
      return <div className="grid min-w-0 gap-2" data-drawer-line="tight"><SchoolPdfControls schools={schools} schoolId={drawerSchoolId} user={user} onSchoolChange={setDrawerSchoolId} onExport={() => void exportPdf("personnel")} phoneFilters={phone ? lists : undefined}/><div className="grid min-w-0 gap-2 max-sm:order-first sm:grid-cols-3" data-drawer-line-group><input className="input min-w-0 w-full" data-line="search" placeholder="Rechercher" value={search} onChange={(event) => setSearch(event.target.value)} />{!phone && lists}</div></div>;
    }
    if (drawer === "years") return <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><Notice tone="info" className="min-w-0">Année de référence : <b>{referenceYear ?? "Non définie"}</b></Notice><button className="pdf-export-button w-full shrink-0 sm:w-auto" type="button" onClick={() => void exportPdf("years")}><Download className="h-4 w-4" /> PDF</button></div>;
    if (drawer === "history") return <div className="grid min-w-0 gap-2" data-drawer-line><SchoolPdfControls schools={schools} schoolId={drawerSchoolId} user={user} onSchoolChange={setDrawerSchoolId} onExport={() => void exportPdf("history")}/><input className="input min-w-0 w-full max-sm:order-first" data-line="search" placeholder="Rechercher" value={search} onChange={(event) => setSearch(event.target.value)} /></div>;
    return null;
  }
  function drawerFooter(): ReactNode {
    if (drawer === "settings" && user.role === "coordination_admin" && !subCoordination) return <button type="button" className="primary-button w-full justify-center" disabled={settingsBusy || !settingsForm.name.trim()} onClick={() => void saveSettings()}><ButtonLoading busy={settingsBusy} label="Enregistrement des paramètres…" shortLabel="Enregistrement…">{"Enregistrer les paramètres"}</ButtonLoading></button>;
    if (drawer === "years" && user.role === "coordination_admin") return <ButtonBar className="grid min-w-0 gap-2 sm:grid-cols-2"><button className="secondary-button w-full justify-center" disabled={yearBusy || !yearStatusReady} type="button" onClick={() => { setError(""); setYearConfirmation({ action: yearGovernance?.status === "closed" ? "reactivate" : "close", value: "", requestId: crypto.randomUUID() }); }}>{yearGovernance?.status === "closed" ? "Réactiver les années scolaires" : "Clôturer les années scolaires"}</button><button className="primary-button w-full justify-center" disabled={yearBusy || !yearStatusReady || !schoolYearDatesFromName(yearName)} type="button" onClick={() => void mutateYears("open")}>Ouvrir la nouvelle année</button></ButtonBar>;
    return null;
  }
  const transferDestinations = schools.filter((school) => school.id !== selectedPersonnel?.schoolId && school.status === "active");
  const transferAllowed = user.role === "coordination_admin" && selectedPersonnel?.active !== false && selectedPersonnel?.status !== "inactive" && transferDestinations.length > 0;
  const transferReady = Boolean(transferForm.destinationSchoolId && transferForm.mutationDate && transferForm.reason.trim() && transferForm.confirmation === PERSONNEL_TRANSFER_CONFIRMATION);
  // 14/12/2026 : Menu de la Coordination en familles, comme l'Administrateur. Mêmes outils, mêmes droits : seule la place change.
  const openCoordinationDrawer = (id: Drawer) => { setDrawerSchoolId(selectedSchoolId); setDrawer(id); setSearch(""); setSelectedPersonnel(undefined); setTransferMessage(""); };
  const coordinationTool = (id: Drawer, description: string): MenuTool[] => {
    const item = items.find(([itemId]) => itemId === id);
    return item ? [{ key: id, title: item[1], description, icon: item[2], onOpen: () => openCoordinationDrawer(id) }] : [];
  };
  return <RoleMenuFamilies role={user.role} onLogout={onLogout} families={[
    roleFamily("ecole", "Coordination, sous-coordinations et années scolaires.", [
      ...coordinationTool("settings", "Informations de la Coordination."),
      ...coordinationTool("subCoordinations", "Créer et suivre les sous-coordinations."),
      ...coordinationTool("years", "Année active de chaque école et alignement."),
    ], "Coordination et organisation"),
    roleFamily("personnes", "Personnel des écoles du périmètre.", coordinationTool("personnel", "Personnels des écoles, fiche et mutation.")),
    roleFamily("argent", "Frais, répartition, rapports et prises en charge.", [
      ...coordinationTool("socialSupport", "Bénéficiaires des écoles, en lecture seule."),
      ...coordinationTool("fees", "Types de frais des écoles, par devise."),
      ...coordinationTool("templates", "Modèle commun de répartition des frais."),
      ...coordinationTool("finance", "Encaissements, paiements et dépenses des écoles."),
      ...feeAllocationTool(true, (trigger) => <FeeAllocationEntry user={user} schools={schools} selectedSchoolId={selectedSchoolId} onSchoolChange={onSchoolChange} institution={coordinationPdfInstitution(coordination)} trigger={trigger} />),
    ]),
    roleFamily("communication", "Ce qui a été fait dans les écoles.", coordinationTool("history", "Activités enregistrées dans les écoles.")),
    myOwnSpaceFamily({ user }),
  ]}>
    {drawer && <AdminDrawer width={drawer === "settings" ? "default" : "wide"} title={items.find(([id]) => id === drawer)?.[1] ?? "Coordination"} closeLabel="Fermer" toolbar={drawerToolbar()} footer={drawerFooter()} onClose={() => { if (yearLock.current) return; setDrawer(null); setYearConfirmation(null); setSelectedPersonnel(undefined); setTransferOpen(false); }}>{drawer !== "templates" && <><ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Les données de cette rubrique n'ont pas pu être chargées" /><ErrorNotice error={error} />{loading && <LoadingSkeleton label="Chargement de la rubrique…" shape="rows" count={3} />}</>}{drawerContent()}</AdminDrawer>}
    {drawer === "years" && yearConfirmation && <AdminDrawer title={yearConfirmation.action === "close" ? "Confirmer la clôture des années scolaires" : "Confirmer la réactivation des années scolaires"} closeLabel="Annuler" onClose={() => { if (!yearLock.current) setYearConfirmation(null); }} footer={<button type="button" className="primary-button w-full justify-center" disabled={yearBusy || !confirmationMatches(yearConfirmation.value, YEAR_CONFIRMATIONS[yearConfirmation.action])} onClick={() => void mutateYears(yearConfirmation.action)}><ButtonLoading busy={yearBusy} label="Mise à jour des années scolaires…" shortLabel="Mise à jour…">{"Confirmer"}</ButtonLoading></button>}>
      <p className="text-sm text-slate-600">Cette opération concerne toutes les écoles du périmètre de la Coordination, indépendamment du filtre d’affichage. Les données historiques sont conservées.</p>
      <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Les données de cette rubrique n'ont pas pu être chargées" /><ErrorNotice error={error} />
      <label className="grid gap-2 text-sm font-semibold">Saisissez exactement «&nbsp;{YEAR_CONFIRMATIONS[yearConfirmation.action]}&nbsp;»<input className="input w-full min-w-0" autoComplete="off" spellCheck={false} disabled={yearBusy} value={yearConfirmation.value} onChange={(event) => setYearConfirmation({ ...yearConfirmation, value: event.target.value })} /></label>
    </AdminDrawer>}
    {selectedPersonnel && <AdminDrawer width="wide" title={`Personnel — ${selectedPersonnel.name}`} closeLabel="Fermer la fiche Personnel" toolbar={<ButtonBar className={`grid w-full min-w-0 gap-2 ${transferAllowed ? "grid-cols-2" : "grid-cols-1"}`}><button type="button" className="primary-button w-full justify-center" disabled={!personnelProfileReady} onClick={() => { const school = schools.find((item) => item.id === selectedPersonnel.schoolId); if (school) void printPersonnelProfilePdf(coordinationPdfInstitution(coordination, school), selectedPersonnel, selectedPersonnelProfile, new Date(), { personnelSchoolName: school.name }); }}><Printer className="h-4 w-4"/> <span className="pdf-word">PDF</span><span className="pdf-word-off">Imprimer</span></button>{transferAllowed && <button type="button" className="secondary-button w-full justify-center" onClick={openPersonnelTransfer}><ArrowRightLeft className="h-4 w-4"/> Muter</button>}</ButtonBar>} onClose={() => { setSelectedPersonnel(undefined); setTransferOpen(false); setTransferMessage(""); }}>
      {transferMessage && <Notice tone="info" role="status">{transferMessage}</Notice>}
      {!personnelProfileReady ? <LoadingSkeleton label="Chargement de la fiche administrative…" shape="rows" count={3} /> : <PersonnelProfileReadOnly personnel={selectedPersonnel} profile={selectedPersonnelProfile} schoolName={schoolName(selectedPersonnel.schoolId)}/>}
    </AdminDrawer>}
    {selectedPersonnel?.schoolId && transferOpen && <AdminDrawer title="Muter le personnel" closeLabel="Fermer la mutation" footer={<button type="button" className="primary-button w-full justify-center" disabled={transferBusy || !transferReady} onClick={() => void submitPersonnelTransfer()}>{transferBusy ? "Mutation…" : "Confirmer la mutation"}</button>} onClose={closePersonnelTransfer}>
      <div className="grid min-w-0 gap-3 text-sm">
        <ErrorNotice error={transferError} onRetry={() => void submitPersonnelTransfer()} />
        <label className="grid min-w-0 gap-1 font-semibold">Personnel<input className="input min-w-0 w-full" value={selectedPersonnel.name} disabled /></label>
        <label className="grid min-w-0 gap-1 font-semibold">Fonction actuelle<input className="input min-w-0 w-full" value={personFunctionLabel(selectedPersonnel)} disabled /></label>
        <label className="grid min-w-0 gap-1 font-semibold">École actuelle<input className="input min-w-0 w-full" value={schoolName(selectedPersonnel.schoolId)} disabled /></label>
        <label className="grid min-w-0 gap-1 font-semibold">École de destination<select className="input min-w-0 w-full" value={transferForm.destinationSchoolId} onChange={(event) => setTransferForm({ ...transferForm, destinationSchoolId: event.target.value, confirmation: "" })} disabled={transferBusy}><option value="">Sélectionner une école</option>{transferDestinations.map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, transferDestinations)}</option>)}</select></label>
        {transferForm.destinationSchoolId && <Notice tone="info">{schoolName(selectedPersonnel.schoolId)} → {schoolName(transferForm.destinationSchoolId)}</Notice>}
        <label className="grid min-w-0 gap-1 font-semibold">Date de mutation<input className="input min-w-0 w-full" type="date" value={transferForm.mutationDate} onChange={(event) => setTransferForm({ ...transferForm, mutationDate: event.target.value })} disabled={transferBusy} /></label>
        <label className="grid min-w-0 gap-1 font-semibold">Motif<textarea className="input min-h-24 min-w-0 w-full" maxLength={1000} value={transferForm.reason} onChange={(event) => setTransferForm({ ...transferForm, reason: event.target.value })} disabled={transferBusy} /></label>
        <label className="grid min-w-0 gap-1 font-semibold">Saisissez exactement «&nbsp;{PERSONNEL_TRANSFER_CONFIRMATION}&nbsp;»<input className="input min-w-0 w-full" autoComplete="off" spellCheck={false} value={transferForm.confirmation} onChange={(event) => setTransferForm({ ...transferForm, confirmation: event.target.value })} disabled={transferBusy || !transferForm.destinationSchoolId} /></label>
      </div>
    </AdminDrawer>}
  </RoleMenuFamilies>;
}

/** École, puis « PDF ». Téléphone (24/12/2026) : `phoneFilters` (dates, rôle, statut) rejoint la même barre, sur une ligne. */
function SchoolPdfControls({ schools, schoolId, user, onSchoolChange, onExport, phoneFilters }: { schools: School[]; schoolId: string; user: AppUser; onSchoolChange: (schoolId: string) => void; onExport: () => void; phoneFilters?: ReactNode }) { return <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" data-drawer-line-group><ButtonBar phoneOnly><select className="input min-w-0" data-line="list-school" aria-label="Filtrer le Drawer par école" value={schoolId} onChange={(event) => onSchoolChange(event.target.value)}><option value="">{user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"}</option>{schools.map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, schools)}</option>)}</select>{phoneFilters}<button className="pdf-export-button min-w-0" data-line="button" type="button" onClick={onExport}><Download className="h-4 w-4" /> PDF</button></ButtonBar></div>; }
function ReadTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) { return <ReliefTable simple><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b">{headers.map((header) => <th key={header} className="p-2">{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index} className="border-b">{row.map((cell, cellIndex) => <td key={cellIndex} className={`break-words p-2${headers[cellIndex] === "Montant" ? " text-right" : ""}`}>{cell}</td>)}</tr>)}</tbody></table>{rows.length === 0 && <p className="p-4 text-sm text-slate-500">Aucune donnée.</p>}</div></ReliefTable>; }
