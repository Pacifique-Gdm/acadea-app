import type { ReactNode } from "react";
import { SocialSupportCreateForm } from "./SocialSupportCreateForm";
import { beneficiariesPdfTable, supportFeeRows, supportNatureLabel, supportNatures, supportReasonLabel, supportReasons, supportResponsibleName } from "./socialSupportRows";
import { socialBeneficiaryLabel } from "./socialBeneficiary";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { AdminDrawer, MoneyInput } from "../../components/ui";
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
  personnelRoleLabels,
} from "../../services/personnel";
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
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; role?: string; kind?: "service"; jobTitle?: string }>>([]),
    [staff, setStaff] = useState<Array<{ id: string; name: string; role?: string; kind?: "service"; jobTitle?: string }>>([]);
  const [studentId] = useState(editingDecision?.studentId ?? ""),
    [nature, setNature] = useState(editingDecision?.nature ?? "fixed"),
    [reason, setReason] = useState(editingDecision?.reason ?? ""),
    [personnelId, setPersonnelId] = useState(editingDecision?.personnelId ?? ""),
    [observation, setObservation] = useState(editingDecision?.observation ?? ""),
    [otherReasonText, setOtherReasonText] = useState(editingDecision?.otherReasonText ?? ""),
    [responsibleName, setResponsibleName] = useState(editingDecision?.responsibleName ?? ""),
    [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(editingDecision?.lines ?? {}).map(([id, line]) => [id, String(line.value)]))),
    [editing, setEditing] = useState<SupportDecision | null>(editingDecision ?? null);
  const [editTarget, setEditTarget] = useState<SupportDecision | null>(null);
  const [editDirty, setEditDirty] = useState(false);
  const initialEditFingerprint = useRef(JSON.stringify([nature, reason, personnelId, observation, values, otherReasonText, responsibleName]));
  useLayoutEffect(() => {
    onDirtyChange?.(busy || initialEditFingerprint.current !== JSON.stringify([nature, reason, personnelId, observation, values, otherReasonText, responsibleName]));
  }, [busy, nature, reason, personnelId, observation, values, otherReasonText, responsibleName, onDirtyChange]);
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
  const [detail, setDetail] = useState<SupportDecision | null>(null);
  const request = useRef({ fingerprint: "", id: "" });
  const [editConfirmation, setEditConfirmation] = useState("");
  const [confirmEditOpen, setConfirmEditOpen] = useState(false);
  const [filterCriterion, setFilterCriterion] = useState("class");
  const batchRequests = useRef(new Map<string, string>());
  const savingRef = useRef(false);
  const [createFormKey, setCreateFormKey] = useState(0);
  const [responsibleTarget, setResponsibleTarget] = useState<SupportDecision | null>(null);
  const [responsibleDraft, setResponsibleDraft] = useState("");
  const responsibleRequest = useRef({ fingerprint: "", id: "" });
  useEffect(() => {
    if (readOnly) return;
    void reconcileSupport().catch((e) =>
      setError(userFacingError(e, "Actualisation impossible.")),
    );
  }, [school.id, readOnly]);
  useEffect(() => {
    const snapshots = new Map<string, SupportDecision[]>();
    setLoading(true);
    const stops = scopeKey.split("|").filter(Boolean).map((id) => subscribeSupport(id, (rows) => {
      snapshots.set(id, rows);
      setDecisions([...snapshots.values()].flat());
      if (snapshots.size === scopeKey.split("|").filter(Boolean).length) setLoading(false);
    }, (cause) => { setError(userFacingError(cause, "Chargement impossible. Veuillez réessayer.")); setLoading(false); }));
    return () => stops.forEach((stop) => stop());
  }, [scopeKey]);
  useEffect(() => {
    if (readOnly) return;
    if (user.role === "cashier" || user.role === "secretary") {
      void loadSupportPersonnel().then(setAccounts).catch((cause) => setError(userFacingError(cause, "Personnel indisponible.")));
      return;
    }
    const onError = (e: Error) => setError(userFacingError(e, "Chargement impossible. Veuillez réessayer."));
    const a = subscribeToSchoolPersonnel({
      user,
      schoolId: school.id,
      onData: setAccounts,
      onError,
    });
    const b = subscribeToServicePersonnel({
      user,
      schoolId: school.id,
      onData: setStaff,
      onError,
    });
    return () => {
      a();
      b();
    };
  }, [user, school.id, readOnly]);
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
        setError(userFacingError(e, "Chargement impossible. Veuillez réessayer."));
      },
    );
  }, [school.id, readOnly]);
  const year = years.find(
    (y) =>
      y.id === school.activeSchoolYearId &&
      y.schoolId === school.id &&
      y.status === "active",
  );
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
  const status = (d: SupportDecision) =>
    d.status === "cancelled"
      ? "Annulée"
      : d.status === "expired"
        ? "Expirée"
        : years.find((y) => y.id === d.schoolYearId)?.status === "archived" ||
            Date.parse(`${d.validUntil.slice(0, 10)}T23:59:59Z`) < Date.now()
          ? "Expirée"
          : "Active";
  const filtered = decisions.filter((d) => {
    const text = [
      d.studentName,
      d.matricule,
      d.className,
      supportReasonLabel(d),
      supportResponsibleName(d),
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
    .flatMap((d) => d.history.map((event) => ({ decision: d, event })))
    .filter((row) => !filterAction || row.event.action === filterAction)
    .sort((a, b) => b.event.at.localeCompare(a.event.at));
  function reset() {
    setConfirmEditOpen(false);
    setEditConfirmation("");
    setEditing(null);
    setValues({});
    setReason("");
    setPersonnelId("");
    setObservation("");
    setOtherReasonText("");
    setResponsibleName("");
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
    setSuccess(requests.length === 1 && completed === 1 ? "Prise en charge confirmée par le serveur." : `${completed} décision(s) confirmée(s) par le serveur.`);
    setError(failures.join("\n"));
    if (!failures.length) { setCreateFormKey((key) => key + 1); setTab("Bénéficiaires"); }
    setBusy(false);
    savingRef.current = false;
    return !failures.length;
  }
  /** « Indiquer le responsable » : n'écrit que le nom ; aucun montant n'est envoyé ni recalculé. */
  async function saveResponsible() {
    const target = responsibleTarget;
    const name = responsibleDraft.trim();
    if (!target || readOnly || busy || savingRef.current) return;
    if (!name || name.length > 160) { setError("Indiquez le responsable (160 caractères au plus)."); return; }
    savingRef.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    const input = { action: "set-social-support-responsible", decisionId: target.id, expectedVersion: target.version, responsibleName: name };
    const fingerprint = JSON.stringify(input);
    if (responsibleRequest.current.fingerprint !== fingerprint) responsibleRequest.current = { fingerprint, id: crypto.randomUUID() };
    try {
      const decision = await saveSupport({ ...input, clientRequestId: responsibleRequest.current.id });
      setDecisions((rows) => rows.map((row) => (row.id === decision.id ? decision : row)));
      setSuccess("Responsable enregistré. Les montants n'ont pas changé.");
      setResponsibleTarget(null);
      setResponsibleDraft("");
    } catch (cause) {
      setError(userFacingError(cause, "Enregistrement impossible."));
    } finally {
      setBusy(false);
      savingRef.current = false;
    }
  }
  async function exportPdf() {
    setBusy(true);
    setError("");
    const title =
      tab === "Historique"
        ? "Historique des prises en charge"
        : "Liste des bénéficiaires";
    const pdfSchool = scopedSchools.length > 1
      ? { ...school, name: "Établissements de la coordination", address: "", phone: "", email: "", logoUrl: undefined, logoVersion: undefined }
      : school;
    try {
      await renderAcadPdfPreview({
        filename: `prises-en-charge-${tab}.pdf`,
        title,
        school: pdfSchool,
        year: years.find((y) => y.id === (tab === "Historique" ? filterYear : activeYearOf(filterSchool || school.id))),
        subtitle: `Recherche : ${search || "Toutes"} · Classe : ${filterClass || "Toutes"} · Frais : ${filterFee || "Tous"} · Motif : ${supportReasons[filterReason] || "Tous"} · Statut : ${filterStatus || "Tous"}${tab === "Historique" ? ` · Année : ${years.find((y) => y.id === filterYear)?.name || "Toutes"} · Opération : ${filterAction || "Toutes"}` : ""}`,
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
                  { header: "Opération", render: (r) => r.event.action },
                  {
                    header: "Date",
                    render: (r) => new Date(r.event.at).toLocaleString("fr"),
                  },
                  { header: "Auteur", render: (r) => `${r.event.actorName} (${r.event.actorRole ?? "rôle historique inconnu"})` },
                  {
                    header: "Montants (unités monétaires)",
                    render: (r) =>
                      Object.values(r.event.after.lines)
                        .map(
                          (l) =>
                            `${formatCurrencyMoney(l.reductionMinor / 100, r.decision.currency)} de réduction`,
                        )
                        .join("; "),
                  },
                  { header: "Devise", render: (r) => r.decision.currency },
                  { header: "Statut", render: (r) => status(r.decision) },
                ],
                history,
                "Aucune opération.",
              )
            : beneficiariesPdfTable(
                filtered,
                data,
                scopedSchools.length > 1 ? (d) => scopedSchools.find((item) => item.id === d.schoolId)?.name ?? d.schoolId : undefined,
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
  return (
    <div className="grid min-w-0 gap-4">
      {!editingDecision && <div role="tablist" className={`grid gap-1 ${readOnly ? "grid-cols-2" : "grid-cols-3"}`}>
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
      </div>}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="text-green-700">
          {success}
        </p>
      )}
      {!readOnly && !editingDecision && (
        <div hidden={tab !== "Nouveau"} className="min-w-0">
          <SocialSupportCreateForm key={createFormKey} students={students}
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
            <h3 className="font-bold">3. Nature de l’avantage</h3>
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
                  <p role="alert" className="text-red-700">
                    {p.error}
                  </p>
                )}
              </div>
            ))}
          </section>
          <section className="grid gap-2">
            <h3 className="font-bold">4. Motif et décision administrative</h3>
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
                      {p.kind === "service"
                        ? p.jobTitle
                        : (personnelRoleLabels[
                            p.role as keyof typeof personnelRoleLabels
                          ] ?? p.role)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Responsable (personne ou organisme qui prend l’enfant en charge)">
              <input className="input" maxLength={160} value={responsibleName} onChange={(e) => setResponsibleName(e.target.value)} />
            </Field>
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
            <h3 className="font-bold">5. Validité et récapitulatif</h3>
            <p>Année scolaire : {year?.name ?? "Aucune année active"}</p>
            <p>Valable jusqu’au : Clôture de l'année active</p>
            {!yearValid && (
              <p role="alert">
                La clôture officielle est absente ou l’année est clôturée.
                Confirmation impossible.
              </p>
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
                ...(responsibleName.trim() ? { responsibleName: responsibleName.trim() } : {}),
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
            {busy ? "Enregistrement…" : editing ? (confirmEditOpen ? "Confirmer la modification" : "Modifier") : "Confirmer la prise en charge"}
          </button>
        </>
      ) : tab !== "Nouveau" || readOnly ? (
        <>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <input
              aria-label="Rechercher les décisions"
              className="input col-span-2 min-w-0 flex-1 sm:col-span-1"
              placeholder="Recherche"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              className="secondary-button order-2 !px-2 sm:order-4"
              disabled={loading || busy || !contextReady}
              onClick={() => void exportPdf()}
            >
              PDF
            </button>
            <select aria-label="Filtres" className="input order-3 min-w-0 !px-1 text-xs sm:order-2" value={filterCriterion} onChange={(event) => setFilterCriterion(event.target.value)}>
              {tab === "Historique" && <option value="year">Année scolaire</option>}<option value="class">Classe</option><option value="fee">Frais</option><option value="reason">Motif</option><option value="status">Statut</option>
              {scopedSchools.length > 1 && <option value="school">Établissement</option>}
              {tab === "Historique" && <option value="action">Opération</option>}
            </select>
            {scopedSchools.length > 1 && <select hidden={filterCriterion !== "school"} aria-label="Établissement" title="Choix" className="input order-4 col-span-2 min-w-0 !px-1 text-xs sm:order-3 sm:col-span-1" value={filterSchool} onChange={(event) => setFilterSchool(event.target.value)}><option value="">Tous les établissements</option>{scopedSchools.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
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
                <option value="create">Création</option>
                <option value="update">Modification</option>
                <option value="cancel">Annulation</option>
                <option value="expire">Expiration</option>
                <option value="validity-update">Clôture modifiée</option>
                <option value="responsible">Responsable indiqué</option>
              </select>
            )}
          </div>
          {tab !== "Historique" && (
            <p className="min-w-0 break-words rounded bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="support-active-year">
              Année scolaire {coordinationActiveYearLabel(years, scopedSchools.filter((item) => !filterSchool || item.id === filterSchool))}. Les années passées sont dans l’onglet « Historique ».
            </p>
          )}
          <div className="flex flex-wrap gap-2 text-xs" aria-label="Filtres actifs">
            {[
              { value: filterSchool, label: scopedSchools.find((item) => item.id === filterSchool)?.name, clear: () => setFilterSchool("") },
              { value: tab === "Historique" ? filterYear : "", label: years.find((item) => item.id === filterYear)?.name, clear: () => setFilterYear("") },
              { value: filterClass, label: filterClass, clear: () => setFilterClass("") },
              { value: filterFee, label: data.feeTypes.find((item) => item.id === filterFee)?.name, clear: () => setFilterFee("") },
              { value: filterReason, label: supportReasons[filterReason], clear: () => setFilterReason("") },
              { value: filterStatus, label: filterStatus, clear: () => setFilterStatus("") },
              { value: tab === "Historique" ? filterAction : "", label: filterAction, clear: () => setFilterAction("") },
            ].map((item, index) => item.value && <button key={index} className="rounded bg-slate-100 px-2 py-1" onClick={item.clear} aria-label={`Retirer le filtre ${item.label}`}>{item.label || "Filtre actif"} ×</button>)}
          </div>
          {loading ? (
            <p>Chargement…</p>
          ) : tab === "Historique" ? (
            history.map(({ decision, event }) => (
              <article className="min-w-0 rounded border p-3" key={event.id} data-testid="support-history-event">
                <strong className="min-w-0 break-words">
                  {decision.studentName} — {event.action} · {years.find((y) => y.id === decision.schoolYearId)?.name ?? decision.schoolYearId}
                </strong>
                <p className="min-w-0 break-words">
                  {new Date(event.at).toLocaleString("fr")} · {event.actorName} ({event.actorRole ?? "rôle historique inconnu"}){" "}
                  {/* 01/12 : l'identifiant (long mot sans espace) passe à la ligne au lieu d'élargir le tiroir à 320. */}
                  · <span className="break-all">{decision.id}</span>
                </p>
                <button
                  className="secondary-button"
                  onClick={() => setDetail(event.after)}
                >
                  Consulter les nouvelles valeurs
                </button>
                {event.before && (
                  <button
                    className="secondary-button"
                    onClick={() => setDetail(event.before)}
                  >
                    Anciennes valeurs
                  </button>
                )}
              </article>
            ))
          ) : (
            filtered.map((d) => {
              const responsible = supportResponsibleName(d);
              const rows = feeRowsOf(d);
              const fmt = (n: number | null) => (n === null ? "—" : formatCurrencyMoney(n, d.currency));
              return (
              <article className="grid min-w-0 gap-2 rounded border p-3" key={d.id}>
                <strong className="min-w-0 break-words">
                  {scopedSchools.length > 1 && `${scopedSchools.find((item) => item.id === d.schoolId)?.name ?? d.schoolId} — `}{d.studentName} — {d.matricule} — {d.className}
                </strong>
                <div className="flex min-w-0 flex-wrap gap-1 text-xs font-semibold">
                  <span className="max-w-full break-words rounded-full bg-teal-50 px-2 py-0.5">{supportReasonLabel(d)}</span>
                  <span className="max-w-full break-words rounded-full bg-teal-50 px-2 py-0.5">{supportNatureLabel(d)}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5">{status(d)}</span>
                </div>
                <p className="min-w-0 break-words text-sm" data-testid="support-responsible">
                  Responsable : {responsible ? <b>{responsible}</b> : <span className="italic text-slate-500">Non renseigné</span>}
                </p>
                {!readOnly && !responsible && d.schoolId === school.id && responsibleTarget?.id !== d.id && (
                  <button type="button" className="secondary-button w-full" disabled={busy} onClick={() => { setResponsibleTarget(d); setResponsibleDraft(""); }}>
                    Indiquer le responsable
                  </button>
                )}
                {responsibleTarget?.id === d.id && !readOnly && (
                  <div className="grid min-w-0 gap-2 rounded border border-dashed p-2">
                    <Field label="Responsable (personne ou organisme qui prend l’enfant en charge) *">
                      <input className="input" maxLength={160} value={responsibleDraft} disabled={busy} onChange={(event) => setResponsibleDraft(event.target.value)} />
                    </Field>
                    <p className="text-xs text-slate-600">Seul le responsable est enregistré ; les montants ne changent pas.</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" className="secondary-button min-w-0" disabled={busy} onClick={() => { setResponsibleTarget(null); setResponsibleDraft(""); }}>Annuler</button>
                      <button type="button" className="primary-button min-w-0" disabled={busy} onClick={() => void saveResponsible()}>Enregistrer</button>
                    </div>
                  </div>
                )}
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
      {editTarget && !readOnly && <AdminDrawer title="Modifier la décision sociale" closeLabel="Fermer la modification sociale"
        onClose={() => { if (!editDirty || window.confirm("Abandonner les modifications non enregistrées ?")) setEditTarget(null); }}>
        <SocialSupportDrawer key={`${editTarget.id}:${editTarget.version}`} user={user} school={school} years={years} data={data}
          editingDecision={editTarget} onDirtyChange={setEditDirty} onEdited={(decision) => {
            setDecisions((rows) => rows.map((row) => row.id === decision.id ? decision : row));
            setDetail((current) => current?.id === decision.id ? decision : current);
            setSuccess("Modification confirmée par le serveur."); setEditTarget(null);
          }} />
      </AdminDrawer>}
      {detail && (
        <section className="rounded border p-4">
          <h3 className="font-bold">{detail.studentName} — {detail.className}</h3>
          <p>{scopedSchools.find((item) => item.id === detail.schoolId)?.name} · {years.find((item) => item.id === detail.schoolYearId)?.name}</p>
          <p>
            {supportReasonLabel(detail)} · {supportNatureLabel(detail)}
          </p>
          <p>Responsable : {supportResponsibleName(detail) || "Non renseigné"}</p>
          <p>{status(detail)}</p>
          {detail.observation && <p className="whitespace-pre-wrap">{detail.observation}</p>}
          {Object.entries(detail.lines).map(([id, l]) => (
            <p key={id}>
              {data.feeTypes.find((fee) => fee.id === id)?.name ?? l.feeName ?? "Frais historique"} : réduction {formatCurrencyMoney(l.reductionMinor / 100, detail.currency)}
            </p>
          ))}
          <button className="secondary-button" onClick={() => setDetail(null)}>
            Fermer les détails
          </button>
        </section>
      )}
    </div>
  );
}
