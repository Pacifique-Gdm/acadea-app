import { savedClassLabel, studentClassLabel } from "../../utils/studentClassLabel";
import { useSchoolClasses } from "../../hooks/useSchoolClasses";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { PdfButton } from "../../components/ui/PdfButton";
import { countLabel } from "../../utils/plural";
import { useTeacherReadScope } from "../../hooks/useTeacherReadScope";
import type { ReactNode } from "react";
import { SocialSupportCreateForm } from "./SocialSupportCreateForm";
import { beneficiariesPdfHeading, beneficiariesPdfTable, historyPdfHeading, supportFeeRows, supportNatureLabel, supportNatures, supportReasonLabel, supportReasons, supportResponsibleLabel } from "./socialSupportRows";
import { supportHistoryActionLabel, toSupportPeople } from "./supportPersonnel";
import { SUPPORT_BEFORE_TITLE, SUPPORT_DETAIL_CLOSE_LABEL, SUPPORT_DETAIL_TITLE, SupportDetailGuard, SupportHistoryDetail } from "./supportHistoryDetail";
import { supportStatusLabel } from "./supportHistoryDetailView";
import { socialBeneficiaryLabel } from "./socialBeneficiary";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FinancialWaiting, useFinancialReadiness } from "../../components/finance/FinancialReadiness";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { AdminDrawer, MoneyInput, LoadingSkeleton } from "../../components/ui";
import {
  subscribeSupport,
  subscribeSupportContext,
  reconcileSupport,
  saveSupport,
  loadSupportPersonnel,
  type SupportDecision,
} from "../../services/socialSupport";
import {
  subscribeToSchoolPersonnel,
  subscribeToServicePersonnel,
} from "../../services/personnel";
import { formatDateAtHour, personFunctionLabel, roleLabel } from "../../utils/roleLabels";
import { getApplicableFeeTypes } from "../../utils/stats";
import {
  supportAmount,
  supportBalance,
  supportReductionCeiling,
  supportCeilingMessage,
} from "../../../api/_lib/socialSupportMath.js";
import { toMoneyMinor, fromMoneyMinor } from "../../utils/money";
import {
  formatCurrencyMoney,
  resolveSchoolYearCurrency,
} from "../../utils/currency";
import { pdfTable, renderAcadPdfPreview } from "../../utils/pdf";
import { coordinationActiveYearLabel } from "../../services/coordinationStudentPagination";
import { SUPPORT_ACTIVE_YEAR, supportActiveYearOf, supportDecisionMatchesYear } from "./socialSupportYearFilter";
import { userFacingError } from "../../utils/userFacingError";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { Matricule } from "../../components/ui/Matricule";
import { ButtonBar } from "../../components/ui/ButtonBar";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-sm">
      <span>{label}</span>
      {children}
    </label>
  );
}

// 30/11/2026 : mêmes mots que la liste déroulante de la 1.46.4 (« Réduction en montant fixe », « Réduction en pourcentage », « Exonération totale »).
const natures: Record<string, string> = supportNatures;
export function SocialSupportDrawer({
  user,
  school,
  years,
  data: initialData,
  readOnly: readOnlyRequested = false,
  scopeSchools,
  editingDecision,
  onEdited,
  onDirtyChange,
}: {
  user: AppUser;
  school: School;
  years: SchoolYear[];
  data: Pick<AppData, "students" | "feeTypes" | "payments">;
  readOnly?: boolean;
  scopeSchools?: School[];
  editingDecision?: SupportDecision;
  onEdited?: (decision: SupportDecision) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  // Soldes des frais : jamais calculés avant l'arrivée de tous les paiements de l'année.
  const financialReadiness = useFinancialReadiness();
  // Lot 26c : seul l'Administrateur accorde, modifie ou retire ; les autres rôles consultent seulement.
  const readOnly = readOnlyRequested || !["school_admin", "admin"].includes(user.role);
  const scopedSchools = scopeSchools?.length ? scopeSchools : [school];
  const scopeIds = scopedSchools.map((item) => item.id);
  const scopeKey = scopeIds.join("|");
  const activeYearOf = (schoolId: string) => supportActiveYearOf(scopedSchools, schoolId);
  const [data, setData] = useState(initialData);
  const [contextReady, setContextReady] = useState(false);
  const [tab, setTab] = useState("Bénéficiaires"),
    [decisions, setDecisions] = useState<SupportDecision[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; role?: string; studyFunction?: string; kind?: "service"; jobTitle?: string }>>([]),
    [staff, setStaff] = useState<Array<{ id: string; name: string; role?: string; studyFunction?: string; kind?: "service"; jobTitle?: string }>>([]);
  const [studentId] = useState(editingDecision?.studentId ?? ""),
    [nature, setNature] = useState(editingDecision?.nature ?? "fixed"),
    [reason, setReason] = useState(editingDecision?.reason ?? ""),
    [personnelId, setPersonnelId] = useState(editingDecision?.personnelId ?? ""),
    [observation, setObservation] = useState(editingDecision?.observation ?? ""),
    [otherReasonText, setOtherReasonText] = useState(editingDecision?.otherReasonText ?? ""),
    [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(editingDecision?.lines ?? {}).map(([id, line]) => [id, String(line.value)]))),
    [editing, setEditing] = useState<SupportDecision | null>(editingDecision ?? null);
  const [editTarget, setEditTarget] = useState<SupportDecision | null>(null);
  const [editDirty, setEditDirty] = useState(false);
  const initialEditFingerprint = useRef(JSON.stringify([nature, reason, personnelId, observation, values, otherReasonText]));
  useLayoutEffect(() => {
    onDirtyChange?.(busy || initialEditFingerprint.current !== JSON.stringify([nature, reason, personnelId, observation, values, otherReasonText]));
  }, [busy, nature, reason, personnelId, observation, values, otherReasonText, onDirtyChange]);
  const [search, setSearch] = useState(""),
    [filterSchool, setFilterSchool] = useState(""),
    // 30/11/2026 : « Bénéficiaires » = toujours l'année active ; « Historique » = toutes les années
    // par défaut, avec le filtre « Année scolaire » à cet endroit seulement.
    [filterYear, setFilterYear] = useState(""),
    [filterClass, setFilterClass] = useState(""),
    [filterFee, setFilterFee] = useState(""),
    [filterReason, setFilterReason] = useState(""),
    [filterStatus, setFilterStatus] = useState(""),
    [filterAction, setFilterAction] = useState("");
  // 01/12/2026 (1.52.1) : instantané de l'historique tel qu'enregistré, lu prudemment (champs parfois absents).
  const [detail, setDetail] = useState<{ snapshot: unknown; decision: SupportDecision; key: string; title: string } | null>(null);
  const request = useRef({ fingerprint: "", id: "" });
  const [editConfirmation, setEditConfirmation] = useState("");
  const [confirmEditOpen, setConfirmEditOpen] = useState(false);
  const [filterCriterion, setFilterCriterion] = useState("class");
  const batchRequests = useRef(new Map<string, string>());
  const savingRef = useRef(false);
  const [createFormKey, setCreateFormKey] = useState(0);
  const [loadError, setLoadError] = useState("");
  // 01/12/2026 : la liste du personnel sert aussi à écrire le responsable calculé (« enfant de [nom], [fonction] »).
  // null tant qu'elle n'est pas connue (ou jamais pour la Coordination) : on écrit alors seulement « Personnel de l'école ».
  const [accountsReady, setAccountsReady] = useState(false),
    [staffReady, setStaffReady] = useState(false);
  useEffect(() => {
    if (readOnly) return;
    void reconcileSupport().catch((e) =>
      setLoadError(loadErrorMessage(e)),
    );
  }, [school.id, readOnly]);
  useEffect(() => {
    const snapshots = new Map<string, SupportDecision[]>();
    setLoading(true);
    const stops = scopeKey.split("|").filter(Boolean).map((id) => subscribeSupport(id, (rows) => {
      snapshots.set(id, rows);
      setDecisions([...snapshots.values()].flat());
      if (snapshots.size === scopeKey.split("|").filter(Boolean).length) setLoading(false);
    }, (cause) => { setLoadError(loadErrorMessage(cause)); setLoading(false); }));
    return () => stops.forEach((stop) => stop());
  }, [scopeKey]);
  // 14/12/2026 : Directeur ou Préfet : enseignants lus seulement dans ses sections (toutes = toute l'école).
  const teacherScope = useTeacherReadScope(user, school);
  useEffect(() => {
    // Caissier, Secrétaire : liste lue par le serveur (sans montant), seulement pour écrire le responsable.
    if (user.role === "cashier" || user.role === "secretary") {
      void loadSupportPersonnel().then((list) => { setAccounts(list); setAccountsReady(true); setStaffReady(true); }).catch(() => undefined);
      return;
    }
    const onError = (e: Error) => setLoadError(loadErrorMessage(e));
    const a = subscribeToSchoolPersonnel({
      user,
      schoolId: school.id,
      teacherScope,
      onData: (list) => { setAccounts(list); setAccountsReady(true); },
      onError,
    });
    const b = subscribeToServicePersonnel({
      user,
      schoolId: school.id,
      onData: (list) => { setStaff(list); setStaffReady(true); },
      onError,
    });
    return () => {
      a();
      b();
    };
  }, [user, school.id, teacherScope]);
  const people = useMemo(() => (accountsReady && staffReady ? toSupportPeople([...accounts, ...staff]) : null), [accountsReady, staffReady, accounts, staff]);
  useEffect(() => { if (readOnly) setData(initialData); }, [initialData, readOnly]);
  useEffect(() => {
    if (readOnly) { setContextReady(true); return; }
    const ready = new Set<string>();
    return subscribeSupportContext(
      school.id,
      (patch) => {
        Object.keys(patch).forEach((k) => ready.add(k));
        setData((old) => ({ ...old, ...patch }));
        setContextReady(ready.size === 3);
      },
      (e) => {
        setContextReady(false);
        setLoadError(loadErrorMessage(e));
      },
    );
  }, [school.id, readOnly]);
  const year = years.find(
    (y) =>
      y.id === school.activeSchoolYearId &&
      y.schoolId === school.id &&
      y.status === "active",
  );
  const schoolClasses = useSchoolClasses(scopeSchools?.length ? "" : school.id, year?.id);
  const currency = resolveSchoolYearCurrency(year, school);
  const money = (value: number) => formatCurrencyMoney(value, currency);
  const students = data.students.filter(
    (s) =>
      s.schoolId === school.id &&
      s.schoolYearId === year?.id &&
      s.status === "ACTIVE",
  );
  const student = students.find((s) => s.id === studentId);
  const fees = useMemo(
    () =>
      student
        ? getApplicableFeeTypes(
            student,
            data.feeTypes.filter(
              (f) => f.schoolId === school.id && f.schoolYearId === year?.id,
            ),
          )
        : [],
    [student, data.feeTypes, school.id, year?.id],
  );
  const balances = useMemo(() => {
    if (!student) return [];
    const financialSupport = { ...student.financialSupport };
    if (editing) delete financialSupport[editing.id];
    return fees.map((fee) => ({
      fee,
      balance: supportBalance(
        { ...student, financialSupport },
        fee,
        data.payments,
      ),
    }));
  }, [student, fees, data.payments, editing]);
  const preview = balances
    .filter(({ fee }) => Object.hasOwn(values, fee.id))
    .map(({ fee, balance }) => {
      try {
        const raw = values[fee.id];
        if (
          nature !== "full" &&
          (!raw.trim() || !/^\d+(?:\.\d{1,2})?$/.test(raw))
        )
          throw new Error("Saisir un nombre valide.");
        const ceiling = supportReductionCeiling(balance);
        const basis = toMoneyMinor(Math.max(0, balance.net - balance.commitment));
        const amountMinor = supportAmount(nature, Number(raw), basis);
        if (amountMinor > ceiling) throw new Error(supportCeilingMessage(ceiling, currency));
        const amount = fromMoneyMinor(amountMinor);
        const net = balance.net - amount;
        return {
          fee,
          balance,
          amount,
          net,
          remaining: Math.max(0, net - balance.paid),
          error: "",
        };
      } catch (e) {
        return {
          fee,
          balance,
          amount: 0,
          net: balance.net,
          remaining: balance.remaining,
          error: userFacingError(e, "Valeur invalide."),
        };
      }
    });
  const yearValid =
    year?.endsAt &&
    Number.isFinite(Date.parse(year.endsAt)) &&
    Date.parse(`${year.endsAt.slice(0, 10)}T23:59:59Z`) >= Date.now();
  const valid =
    contextReady &&
    student &&
    preview.length > 0 &&
    reason &&
    preview.every((p) => !p.error) &&
    yearValid &&
    (reason !== "personnel" || personnelId) &&
    (reason !== "other" || otherReasonText.trim()) &&
    !busy;
  // 01/12/2026 (1.52.1) : même règle qu'avant, sans erreur quand la date de fin manque.
  const status = (d: SupportDecision) => supportStatusLabel(d, years);
  /** Classe complète de l'élève (« 1ère Sciences A ») s'il est toujours dans la classe de la décision, sinon la classe enregistrée. */
  const supportClassLabel = (d: SupportDecision) => {
    const pupil = data.students.find((item) => item.id === d.studentId && item.schoolId === d.schoolId && item.className === d.className);
    return pupil ? studentClassLabel(pupil, scopedSchools.find((item) => item.id === d.schoolId), schoolClasses) : savedClassLabel(d.className);
  };
  const filtered = decisions.filter((d) => {
    const text = [
      d.studentName,
      d.matricule,
      d.className,
      supportReasonLabel(d),
      supportResponsibleLabel(d, people),
      ...Object.keys(d.lines).map(
        (id) => data.feeTypes.find((f) => f.id === id)?.name ?? id,
      ),
    ]
      .join(" ")
      .toLocaleLowerCase("fr");
    return (
      scopeIds.includes(d.schoolId) &&
      (!filterSchool || d.schoolId === filterSchool) &&
      supportDecisionMatchesYear(d, tab === "Historique" ? filterYear : SUPPORT_ACTIVE_YEAR, scopedSchools) &&
      (!filterClass || d.className === filterClass) &&
      (!filterFee || d.lines[filterFee]) &&
      (!filterReason || d.reason === filterReason) &&
      (!filterStatus || status(d) === filterStatus) &&
      text.includes(search.toLocaleLowerCase("fr"))
    );
  });
  const feeRowsOf = (d: SupportDecision) => supportFeeRows(d, data);
  const history = filtered
    .flatMap((d) => (Array.isArray(d.history) ? d.history : []).map((event) => ({ decision: d, event })))
    .filter((row) => !filterAction || row.event.action === filterAction)
    .sort((a, b) => String(b.event.at ?? "").localeCompare(String(a.event.at ?? "")));
  function reset() {
    setConfirmEditOpen(false);
    setEditConfirmation("");
    setEditing(null);
    setValues({});
    setReason("");
    setPersonnelId("");
    setObservation("");
    setOtherReasonText("");
    setNature("fixed");
  }
  async function mutate(input: Record<string, unknown>) {
    if (readOnly || busy || savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    const fingerprint = JSON.stringify(input);
    if (request.current.fingerprint !== fingerprint)
      request.current = { fingerprint, id: crypto.randomUUID() };
    try {
      const decision = await saveSupport({
        ...input,
        clientRequestId: request.current.id,
      });
      setDecisions((rows) => [
        ...rows.filter((d) => d.id !== decision.id),
        decision,
      ]);
      setSuccess("Prise en charge confirmée par le serveur.");
      if (editingDecision) {
        onEdited?.(decision);
        return;
      }
      reset();
      setTab("Bénéficiaires");
      request.current = { fingerprint: "", id: "" };
    } catch (e) {
      setError(userFacingError(e, "Enregistrement impossible."));
    } finally {
      setBusy(false);
      savingRef.current = false;
    }
  }
  /** Onglet « Nouveau » : une décision par élève, confirmée par le serveur. Les clés de requête
   * sont gardées en cas d'échec partiel : un nouvel essai rejoue sans doublon. */
  async function createBatch(requests: Array<Record<string, unknown> & { studentId: string }>) {
    if (readOnly || busy || savingRef.current) return false;
    savingRef.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    const failures: string[] = [];
    let completed = 0;
    for (const payload of requests) {
      const pupil = students.find((item) => item.id === payload.studentId);
      try {
        if (!pupil) throw new Error("Élève indisponible dans le périmètre autorisé.");
        const fingerprint = JSON.stringify(payload);
        let key = batchRequests.current.get(fingerprint);
        if (!key) { key = crypto.randomUUID(); batchRequests.current.set(fingerprint, key); }
        const decision = await saveSupport({ ...payload, clientRequestId: key });
        setDecisions((rows) => [...rows.filter((item) => item.id !== decision.id), decision]);
        completed++;
      } catch (cause) {
        failures.push(`${pupil ? `${pupil.nom} ${pupil.prenom}` : "Élève indisponible"} : ${userFacingError(cause, "Confirmation indisponible")}`);
      }
    }
    setSuccess(requests.length === 1 && completed === 1 ? "Prise en charge confirmée par le serveur." : `${countLabel(completed, "décision confirmée", "décisions confirmées")} par le serveur.`);
    setError(failures.join("\n"));
    if (!failures.length) { setCreateFormKey((key) => key + 1); setTab("Bénéficiaires"); }
    setBusy(false);
    savingRef.current = false;
    return !failures.length;
  }
  async function exportPdf() {
    setBusy(true);
    setError("");
    const pdfSchool = scopedSchools.length > 1
      ? { ...school, name: "Établissements de la coordination", address: "", phone: "", email: "", logoUrl: undefined, logoVersion: undefined }
      : school;
    // 01/12/2026 (décision de Pacifique, 1.52.2) : Bénéficiaires = « Liste des cas sociaux et prises en charge »,
    // année scolaire en cours sous le titre, seulement les filtres choisis, date sans les secondes.
    // 07/12/2026 : l'Historique suit la même présentation ; son année est celle de son filtre (toutes par défaut).
    const filters = [
      { label: "Établissement", value: scopedSchools.length > 1 ? scopedSchools.find((item) => item.id === filterSchool)?.name : "" },
      { label: "Recherche", value: search },
      { label: "Classe", value: filterClass },
      { label: "Frais", value: filterFee ? data.feeTypes.find((item) => item.id === filterFee)?.name ?? filterFee : "" },
      { label: "Motif", value: supportReasons[filterReason] },
      { label: "Statut", value: filterStatus },
    ];
    const heading = tab === "Historique"
      ? historyPdfHeading({
          schoolName: pdfSchool.name,
          yearName: filterYear ? years.find((y) => y.id === filterYear)?.name ?? "" : null,
          filters: [...filters, { label: "Opération", value: filterAction ? supportHistoryActionLabel(filterAction) : "" }],
        })
      : beneficiariesPdfHeading({
          schoolName: pdfSchool.name,
          yearNames: scopedSchools
            .filter((item) => !filterSchool || item.id === filterSchool)
            .map((item) => years.find((y) => y.id === activeYearOf(item.id))?.name ?? ""),
          filters,
        });
    try {
      await renderAcadPdfPreview({ vectorText: true,
        filename: heading.filename,
        title: heading.title,
        school: pdfSchool,
        year: years.find((y) => y.id === (tab === "Historique" ? filterYear : activeYearOf(filterSchool || school.id))),
        subtitle: heading.subtitle,
        generatedAtLabel: formatDateAtHour(new Date()),
        throwOnError: true,
        orientation: "landscape",
        sections: [
          tab === "Historique"
            ? pdfTable(
                [
                  ...(scopedSchools.length > 1 ? [{ header: "Établissement", render: (r: { decision: SupportDecision }) => scopedSchools.find((item) => item.id === r.decision.schoolId)?.name ?? r.decision.schoolId }] : []),
                  {
                    header: "Élève",
                    render: (r) =>
                      r.decision.studentName,
                  },
                  { header: "Opération", render: (r) => supportHistoryActionLabel(r.event.action) },
                  {
                    header: "Date",
                    render: (r) => formatDateAtHour(r.event.at),
                  },
                  { header: "Auteur", render: (r) => `${r.event.actorName} (${roleLabel(r.event.actorRole, "rôle historique inconnu")})` },
                  {
                    header: "Montants (unités monétaires)",
                    render: (r) =>
                      // 01/12/2026 (1.52.1) : ancienne ligne sans frais lisibles → texte clair, jamais d'erreur.
                      Object.values(r.event.after?.lines ?? {})
                        .map((l) =>
                          typeof l?.reductionMinor === "number" && Number.isFinite(l.reductionMinor)
                            ? `${formatCurrencyMoney(l.reductionMinor / 100, r.decision.currency)} de réduction`
                            : "Montant non renseigné",
                        )
                        .join("; ") || "Non renseigné",
                  },
                  { header: "Devise", render: (r) => r.decision.currency },
                  { header: "Statut", render: (r) => status(r.decision) },
                ],
                history,
                "Aucune opération.",
                { fitContent: true },
              )
            : beneficiariesPdfTable(
                filtered,
                data,
                scopedSchools.length > 1 ? (d) => scopedSchools.find((item) => item.id === d.schoolId)?.name ?? d.schoolId : undefined,
                people,
                supportClassLabel,
              ),
        ],
      });
    } catch (e) {
      setError(userFacingError(e, "Export impossible."));
    } finally {
      setBusy(false);
    }
  }
  function edit(d: SupportDecision) {
    if (readOnly || d.schoolId !== school.id || d.schoolYearId !== year?.id || status(d) !== "Active") return;
    setEditDirty(false);
    setEditTarget(d);
  }
  if (financialReadiness.pending || financialReadiness.error) return <FinancialWaiting readiness={financialReadiness} />;
  return (
    <div className="grid min-w-0 gap-4" data-social-line>
      {!editingDecision && <ButtonBar role="tablist" data-social-tabs className={`grid gap-1 ${readOnly ? "grid-cols-2" : "grid-cols-3"}`}>
        {(readOnly ? ["Bénéficiaires", "Historique"] : ["Bénéficiaires", "Nouveau", "Historique"]).map(
          (t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={`${tab === t ? "primary-button" : "secondary-button"} min-w-0 !px-1 text-xs sm:text-sm`}
              onClick={() => { setTab(t); if (t !== "Historique" && (filterCriterion === "action" || filterCriterion === "year")) setFilterCriterion("class"); }}
            >
              {t}
            </button>
          ),
        )}
      </ButtonBar>}
      <ErrorNotice error={loadError} load="Les données des cas sociaux n'ont pas pu être chargées" />
      {error && (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      )}
      {success && (
        <Notice tone="info" role="status">
          {success}
        </Notice>
      )}
      {!readOnly && !editingDecision && (
        <div hidden={tab !== "Nouveau"} className="min-w-0">
          <SocialSupportCreateForm key={createFormKey} students={students} classLabel={(item) => studentClassLabel(item, school, schoolClasses)}
            feeTypes={data.feeTypes.filter((fee) => fee.schoolId === school.id && fee.schoolYearId === year?.id)}
            payments={data.payments} currency={currency} yearId={year?.id} yearName={year?.name} yearValid={!!yearValid}
            contextReady={contextReady} busy={busy} personnel={[...accounts, ...staff]} onConfirm={createBatch} />
        </div>
      )}
      {editingDecision && !readOnly ? (
        <>
          <section className="grid gap-2">
            <h3 className="font-bold">1. Élève bénéficiaire</h3>
            {editing && (
              <p className="min-w-0 break-words font-semibold text-ink" data-testid="social-support-beneficiary">
                {socialBeneficiaryLabel(student, editing)}
              </p>
            )}
          </section>
          <section className="grid gap-2">
            <h3 className="font-bold">2. Frais concernés</h3>
            {balances.map(({ fee, balance }) => (
              <label key={fee.id} className="flex gap-2">
                <input
                  type="checkbox"
                  checked={Object.hasOwn(values, fee.id)}
                  onChange={(e) =>
                    setValues((old) => {
                      const next = { ...old };
                      if (e.target.checked) next[fee.id] = "";
                      else delete next[fee.id];
                      return next;
                    })
                  }
                />
                <span>
                  {fee.name} — Officiel : {money(fee.amount)} — Montant maximal de réduction :{" "}
                  {money(fromMoneyMinor(supportReductionCeiling(balance)))} · Réductions déjà accordées : {money(balance.reduction)} · Paiements : {money(balance.paid)} · Solde restant : {money(balance.remaining)}
                </span>
              </label>
            ))}
            {student && !fees.length && <p>Aucun frais applicable.</p>}
          </section>
          <section className="grid gap-2">
            <h3>3. Nature de l’avantage</h3>
            <select
              aria-label="Nature de l’avantage"
              className="input"
              value={nature}
              onChange={(e) => {
                setNature(e.target.value);
                setValues((old) =>
                  Object.fromEntries(Object.keys(old).map((id) => [id, ""])),
                );
              }}
            >
              {Object.entries(natures).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            {preview.map((p) => (
              <div key={p.fee.id}>
                <Field
                  label={`${p.fee.name} — ${nature === "percent" ? "Pourcentage entier" : "Montant"}`}
                >
                  {nature === "full" ? (
                    <p>{money(p.amount)}</p>
                  ) : nature === "percent" ? (
                    <input
                      className="input"
                      inputMode="numeric"
                      value={values[p.fee.id]}
                      onChange={(e) => {
                        if (
                          /^\d{0,3}$/.test(e.target.value) &&
                          Number(e.target.value) <= 100
                        )
                          setValues({ ...values, [p.fee.id]: e.target.value });
                      }}
                    />
                  ) : (
                    <MoneyInput
                      value={values[p.fee.id]}
                      onChange={(value) => {
                        const normalized = value.replace(",", ".");
                        if (!normalized || /^\d*(?:\.\d{0,2})?$/.test(normalized))
                          setValues({ ...values, [p.fee.id]: normalized });
                      }}
                    />
                  )}
                </Field>
                {p.error && (
                  <Notice tone="error" role="alert">
                    {p.error}
                  </Notice>
                )}
              </div>
            ))}
          </section>
          <section className="grid gap-2">
            <h3>4. Motif et décision administrative</h3>
            <Field label="Motif de l’avantage *">
              <select
                className="input"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setPersonnelId("");
                  if (e.target.value !== "other") setOtherReasonText("");
                }}
              >
                <option value="">Sélectionner un motif</option>
                {Object.entries(supportReasons).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {reason === "other" && (
              <Field label="Précisez le motif *">
                <input className="input" maxLength={160} value={otherReasonText} onChange={(e) => setOtherReasonText(e.target.value)} />
              </Field>
            )}
            {reason === "personnel" && (
              <Field label="Personnel concerné *">
                <select
                  className="input"
                  value={personnelId}
                  onChange={(e) => setPersonnelId(e.target.value)}
                >
                  <option value="">Sélectionner un personnel</option>
                  {[...accounts, ...staff].map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} —{" "}
                      {p.kind === "service" ? p.jobTitle : personFunctionLabel(p)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Observation administrative">
              <textarea
                className="input"
                maxLength={2000}
                value={observation}
                onChange={(e) => setObservation(e.target.value)}
              />
            </Field>
          </section>
          <section className="grid gap-2">
            <h3>5. Validité et récapitulatif</h3>
            <p>Année scolaire : {year?.name ?? "Aucune année active"}</p>
            <p>Valable jusqu’au : Clôture de l'année active</p>
            {!yearValid && (
              <Notice tone="error" role="alert">
                La clôture officielle est absente ou l’année est clôturée.
                Confirmation impossible.
              </Notice>
            )}
            {preview.map((p) => (
              <article key={p.fee.id} className="rounded border p-3">
                <strong>{p.fee.name}</strong>
                <p>
                  Officiel : {money(p.fee.amount)} · Réductions antérieures :{" "}
                  {money(p.balance.reduction)}
                </p>
                <p>
                  Nouvel avantage : {money(p.amount)}{" "}
                  (réduction)
                </p>
                <p>
                  Net exigible : {money(p.net)} · Encaissé :{" "}
                  {money(p.balance.paid)} · Solde : {money(p.remaining)}
                </p>
              </article>
            ))}
            <p>
              Total officiel : {money(fromMoneyMinor(preview.reduce((s,p)=>s+toMoneyMinor(p.fee.amount),0)))} · Réductions antérieures : {money(fromMoneyMinor(preview.reduce((s,p)=>s+toMoneyMinor(p.balance.reduction),0)))} · Nouvel avantage : {money(fromMoneyMinor(preview.reduce((s,p)=>s+toMoneyMinor(p.amount),0)))} · Encaissé : {money(fromMoneyMinor(preview.reduce((s,p)=>s+toMoneyMinor(p.balance.paid),0)))} · Total net :{" "}
              {money(
                fromMoneyMinor(
                  preview.reduce((s, p) => s + toMoneyMinor(p.net), 0),
                ),
              )}{" "}
              · Solde :{" "}
              {money(
                fromMoneyMinor(
                  preview.reduce((s, p) => s + toMoneyMinor(p.remaining), 0),
                ),
              )}
            </p>
          </section>
          {editing && (
            <p>
              Chaque modification est conservée dans l’historique.
            </p>
          )}
          {editing && confirmEditOpen && <Field label="Saisissez JE CONFIRME LA MODIFICATION">
            <input className="input" autoComplete="off" value={editConfirmation} onChange={(event) => setEditConfirmation(event.target.value)} />
          </Field>}
          <button
            className="primary-button w-full"
            disabled={!valid || (!!editing && confirmEditOpen && editConfirmation !== "JE CONFIRME LA MODIFICATION")}
            onClick={() => {
              if (editing && (!confirmEditOpen || editConfirmation !== "JE CONFIRME LA MODIFICATION")) {
                setConfirmEditOpen(true);
                return;
              }
              void mutate({
                action: "save-social-support",
                studentId,
                schoolYearId: year?.id,
                nature,
                reason,
                personnelId,
                observation,
                ...(reason === "other" ? { otherReasonText: otherReasonText.trim() } : {}),
                lines: preview.map((p) => ({
                  feeTypeId: p.fee.id,
                  value: Number(values[p.fee.id]),
                })),
                ...(editing
                  ? { decisionId: editing.id, expectedVersion: editing.version, confirmation: editConfirmation }
                  : {}),
              });
            }}
          >
            <ButtonLoading busy={busy} label="Enregistrement de la prise en charge…" shortLabel="Enregistrement…">{editing ? (confirmEditOpen ? "Confirmer la modification" : "Modifier") : "Confirmer la prise en charge"}</ButtonLoading>
          </button>
        </>
      ) : tab !== "Nouveau" || readOnly ? (
        <>
          {/* Téléphone (24/12/2026) : la recherche seule au-dessus, puis « PDF » et les listes dans la barre commune. */}
          <div data-social-filters className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <input
              aria-label="Rechercher les décisions"
              className="input col-span-3 min-w-0 flex-1 sm:col-span-1"
              placeholder="Recherche"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <ButtonBar phoneOnly className="col-span-3">
            <PdfButton
              className="pdf-export-button order-2 !px-2 sm:order-4"
              disabled={loading || busy || !contextReady}
              onClick={() => void exportPdf()} />
            <select aria-label="Filtres" className="input order-3 min-w-0 !px-1 text-xs sm:order-2" value={filterCriterion} onChange={(event) => setFilterCriterion(event.target.value)}>
              {/* 01/12/2026 (maquette validée par Pacifique) : « Par classe »… pour qu'on comprenne que cette liste choisit le type de filtre. */}
              {tab === "Historique" && <option value="year">Par année scolaire</option>}<option value="class">Par classe</option><option value="fee">Par frais</option><option value="reason">Par motif</option><option value="status">Par statut</option>
              {scopedSchools.length > 1 && <option value="school">Par établissement</option>}
              {tab === "Historique" && <option value="action">Par opération</option>}
            </select>
            {scopedSchools.length > 1 && <select hidden={filterCriterion !== "school"} aria-label="Établissement" title="Choix" className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1" value={filterSchool} onChange={(event) => setFilterSchool(event.target.value)}><option value="">Tous les établissements</option>{scopedSchools.map((item) => <option key={item.id} value={item.id}>{schoolChoiceLabel(item, scopedSchools)}</option>)}</select>}
            {tab === "Historique" && <select
              hidden={filterCriterion !== "year"}
              aria-label="Année scolaire"
              title="Choix"
              className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1"
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
            >
              <option value="">Toutes les années</option>
              {years
                .filter((y) => scopeIds.includes(y.schoolId) && (!filterSchool || y.schoolId === filterSchool))
                .map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}{y.id === activeYearOf(y.schoolId) ? " (année active)" : ""}
                  </option>
                ))}
            </select>}
            <select
              hidden={filterCriterion !== "class"}
              aria-label="Classe"
              title="Choix"
              className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1"
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
            >
              <option value="">Toutes les classes</option>
              {[...new Set(decisions.map((d) => d.className))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select
              hidden={filterCriterion !== "fee"}
              aria-label="Frais"
              title="Choix"
              className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1"
              value={filterFee}
              onChange={(e) => setFilterFee(e.target.value)}
            >
              <option value="">Tous les frais</option>
              {data.feeTypes
                .filter((f) => scopeIds.includes(f.schoolId) && (!filterSchool || f.schoolId === filterSchool))
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </select>
            <select
              hidden={filterCriterion !== "reason"}
              aria-label="Motif"
              title="Choix"
              className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1"
              value={filterReason}
              onChange={(e) => setFilterReason(e.target.value)}
            >
              <option value="">Tous les motifs</option>
              {Object.entries(supportReasons).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <select
              hidden={filterCriterion !== "status"}
              aria-label="Statut"
              title="Choix"
              className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="">Tous les statuts</option>
              {["Active", "Annulée", "Expirée"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            {tab === "Historique" && (
              <select
                hidden={filterCriterion !== "action"}
                aria-label="Opération"
                title="Choix"
                className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1"
                value={filterAction}
                onChange={(e) => setFilterAction(e.target.value)}
              >
                <option value="">Toutes les opérations</option>
                {(["create", "update", "cancel", "expire", "validity-update", "responsible"] as const).map((action) => (
                  <option key={action} value={action}>{supportHistoryActionLabel(action)}</option>
                ))}
              </select>
            )}
            </ButtonBar>
          </div>
          {tab !== "Historique" && (
            <p className="min-w-0 break-words rounded bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="support-active-year">
              Année scolaire {coordinationActiveYearLabel(years, scopedSchools.filter((item) => !filterSchool || item.id === filterSchool))}. Les années passées sont dans l’onglet «&nbsp;Historique&nbsp;».
            </p>
          )}
          <ButtonBar className="flex flex-wrap gap-2 text-xs" aria-label="Filtres actifs">
            {[
              { value: filterSchool, label: scopedSchools.find((item) => item.id === filterSchool)?.name, clear: () => setFilterSchool("") },
              { value: tab === "Historique" ? filterYear : "", label: years.find((item) => item.id === filterYear)?.name, clear: () => setFilterYear("") },
              { value: filterClass, label: filterClass, clear: () => setFilterClass("") },
              { value: filterFee, label: data.feeTypes.find((item) => item.id === filterFee)?.name, clear: () => setFilterFee("") },
              { value: filterReason, label: supportReasons[filterReason], clear: () => setFilterReason("") },
              { value: filterStatus, label: filterStatus, clear: () => setFilterStatus("") },
              { value: tab === "Historique" ? filterAction : "", label: filterAction ? supportHistoryActionLabel(filterAction) : "", clear: () => setFilterAction("") },
            ].map((item, index) => item.value && <button key={index} className="rounded bg-slate-100 px-2 py-1" onClick={item.clear} aria-label={`Retirer le filtre ${item.label}`}>{item.label || "Filtre actif"} ×</button>)}
          </ButtonBar>
          {loading ? (
            <LoadingSkeleton label="Chargement des prises en charge…" shape="rows" />
          ) : tab === "Historique" ? (
            history.map(({ decision, event }) => (
              <article className="min-w-0 rounded border p-3" key={event.id} data-testid="support-history-event">
                <strong className="min-w-0 break-words">
                  {decision.studentName} — {supportHistoryActionLabel(event.action)} · {years.find((y) => y.id === decision.schoolYearId)?.name ?? "Année inconnue"}
                </strong>
                {/* 01/12/2026 (maquette validée par Pacifique) : heure sans secondes, rôle en français, plus de numéro technique support_…. */}
                <p className="min-w-0 break-words">
                  {formatDateAtHour(event.at)} · {event.actorName} ({roleLabel(event.actorRole, "rôle historique inconnu")})
                </p>
                {/* 01/12/2026 : petit espace entre les deux boutons, à toutes les largeurs. */}
                <ButtonBar className="mt-2 flex flex-wrap gap-2" data-testid="support-history-actions">
                  <button
                    className="secondary-button"
                    onClick={() => setDetail({ snapshot: event.after, decision, key: `${event.id}:after`, title: SUPPORT_DETAIL_TITLE })}
                  >
                    Voir le détail
                  </button>
                  {event.before && (
                    <button
                      className="secondary-button"
                      onClick={() => setDetail({ snapshot: event.before, decision, key: `${event.id}:before`, title: SUPPORT_BEFORE_TITLE })}
                    >
                      Anciennes valeurs
                    </button>
                  )}
                </ButtonBar>
              </article>
            ))
          ) : (
            filtered.map((d) => {
              const rows = feeRowsOf(d);
              const fmt = (n: number | null) => (n === null ? "—" : formatCurrencyMoney(n, d.currency));
              return (
              <article className="grid min-w-0 gap-2 rounded border p-3" key={d.id}>
                <strong className="min-w-0 break-words">
                  {scopedSchools.length > 1 && `${scopedSchools.find((item) => item.id === d.schoolId)?.name ?? d.schoolId} — `}{d.studentName} — <Matricule value={d.matricule} /> — {supportClassLabel(d)}
                </strong>
                <div className="flex min-w-0 flex-wrap gap-1 text-xs font-semibold">
                  <span className="max-w-full break-words rounded-full bg-teal-50 px-2 py-0.5">{supportReasonLabel(d)}</span>
                  <span className="max-w-full break-words rounded-full bg-teal-50 px-2 py-0.5">{supportNatureLabel(d)}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5">{status(d)}</span>
                </div>
                {/* 01/12/2026 : responsable calculé (personnel choisi ou section de l'enfant), jamais écrit ; plus de bouton. */}
                <p className="min-w-0 break-words text-sm" data-testid="support-responsible">
                  Responsable : <b>{supportResponsibleLabel(d, people)}</b>
                </p>
                <div className="grid min-w-0 text-sm" data-testid="support-fee-rows">
                  <div className="hidden grid-cols-[minmax(0,1.3fr)_repeat(4,minmax(0,1fr))] gap-2 border-b py-1 text-xs font-bold uppercase text-slate-500 sm:grid">
                    <span>Frais</span><span className="text-right">Officiel</span><span className="text-right">Réduction</span><span className="text-right">Encaissé</span><span className="text-right">Solde</span>
                  </div>
                  {rows.map((row) => (
                    <div key={row.id} className="grid min-w-0 grid-cols-2 gap-x-2 border-b py-2 sm:grid-cols-[minmax(0,1.3fr)_repeat(4,minmax(0,1fr))] sm:py-1">
                      <span className="col-span-2 min-w-0 break-words font-bold sm:col-span-1 sm:font-normal">{row.name}</span>
                      {([["Officiel", row.official], ["Réduction", row.reduction], ["Encaissé", row.paid], ["Solde", row.remaining]] as const).map(([label, value]) => (
                        <span key={label} className="min-w-0 break-words sm:text-right"><span className="block text-xs text-slate-500 sm:hidden">{label}</span>{fmt(value)}</span>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="grid gap-2">
                  {!readOnly && <button
                    className="secondary-button w-full"
                    disabled={
                      busy ||
                      status(d) !== "Active" ||
                      d.schoolYearId !== year?.id
                    }
                    onClick={() => edit(d)}
                  >
                    Modifier
                  </button>}
                </div>
              </article>
              );
            })
          )}
          {!loading &&
            (tab === "Historique" ? history.length : filtered.length) === 0 && (
              <p>Aucun résultat.</p>
            )}
        </>
      ) : null}
      {editTarget && !readOnly && <AdminDrawer title="Modifier la décision sociale" closeLabel="Fermer la modification sociale" asksBeforeClose={editDirty} onDiscard={() => setEditTarget(null)}
        onClose={() => { if (!editDirty || window.confirm("Abandonner les modifications non enregistrées\u00a0?")) setEditTarget(null); }}>
        <SocialSupportDrawer key={`${editTarget.id}:${editTarget.version}`} user={user} school={school} years={years} data={data}
          editingDecision={editTarget} onDirtyChange={setEditDirty} onEdited={(decision) => {
            setDecisions((rows) => rows.map((row) => row.id === decision.id ? decision : row));
            setDetail((current) => current?.decision.id === decision.id ? { snapshot: decision, decision, key: "edited:" + decision.id, title: SUPPORT_DETAIL_TITLE } : current);
            setSuccess("Modification confirmée par le serveur."); setEditTarget(null);
          }} />
      </AdminDrawer>}
      {/* 01/12/2026 (1.52.1) : détail protégé ; une ligne ancienne incomplète affiche un message clair, jamais une page blanche.
          01/12/2026 (maquette validée par Pacifique) : le détail s'ouvre dans un drawer superposé, fermé par sa croix ou Échap. */}
      {detail && (
        <AdminDrawer title={detail.title} closeLabel={SUPPORT_DETAIL_CLOSE_LABEL} onClose={() => setDetail(null)}>
          <SupportDetailGuard key={detail.key}>
            <SupportHistoryDetail
              snapshot={detail.snapshot}
              ctx={{ schools: scopedSchools, years, feeTypes: data.feeTypes, people, fallbackCurrency: detail.decision.currency }}
            />
          </SupportDetailGuard>
        </AdminDrawer>
      )}
    </div>
  );
}
