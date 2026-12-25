import { countLabel } from "../../utils/plural";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CloudOff, X } from "lucide-react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../../firebase";
import { abandonFailedOfflineOperation, inspectOfflineOperations, type OfflineOperation, type OfflineOperationKind, type OfflineScope } from "../../services/offlineQueue";
import { offlineRetryDelay, syncOfflineOperations } from "../../services/offlineSync";
import type { OfflineAccess } from "../../services/offlineAccess";
import { OfflineDraftForms } from "./OfflineDraftForms";
import { useAsyncAction } from "../../hooks/useAsyncAction";
import { ErrorNotice } from "../ui/ErrorNotice";
import { userFacingError } from "../../utils/userFacingError";
import { formatDateAtHour } from "../../utils/roleLabels";
import { registerOfflineQueueOpener } from "./offlineQueueOpener";
import { offlineInterventionNeeded, refusedPaymentsNoticeKey } from "./offlineIntervention";
import { paymentDetails, refusedPaymentMessage, refusedPayments, refusedPaymentsLabel, stalePaymentsMessage, waitingPayments, waitingPaymentsLabel } from "./offlinePaymentNotices";
import { loadOfflineContext, type OfflineContext } from "../../services/offlineContext";
import { OPERATIONS_CHANGED_EVENT } from "../../services/onlinePaymentGuard";
import { offlineEnrollmentStudentName } from "../../utils/offlineFormChoices";
import { Notice } from "../ui/Notice";
import { useLoadFailure } from "../ui/loadFailures";
import { LoadingSkeleton } from "../ui/Skeleton";
import { ButtonLoading } from "../ui";
import { useBackLevel } from "../ui/drawerLevel";
import { ButtonBar } from "../ui/ButtonBar";

const kindLabel: Record<OfflineOperationKind, string> = {
  grade: "Cote", attendance: "Présence", staff_attendance: "Présence du personnel", student_enrollment: "Inscription d'élève",
  payment_proposal: "Proposition provisoire de paiement",
};
const statusLabel: Record<OfflineOperation["status"], string> = {
  LOCAL_PENDING: "En attente d'envoi", SYNCING: "Vérification serveur en cours",
  SERVER_CONFIRMED: "Confirmée par le serveur", CONFLICT: "Conflit — intervention nécessaire",
  REJECTED: "Refusée — intervention nécessaire", RETRYABLE_ERROR: "En attente de reprise automatique",
};

/** Première vérification automatique d'un paiement en ligne sans réponse : 10 s, le temps de laisser finir le premier envoi. */
const FIRST_PAYMENT_CHECK_MS = 10_000;

const AUTH_NOTICE = "Votre session doit être rétablie pour synchroniser les opérations en attente. Aucune opération n'a été supprimée.";
const INTERVENTION_NOTICE = "Des opérations nécessitent votre intervention.";
const OPERATION_NOTICES = [AUTH_NOTICE, INTERVENTION_NOTICE];

/** Paiement en ligne resté sans réponse : état en mots simples, avec le reçu officiel une fois vérifié. */
function onlineStatusLabel(operation: OfflineOperation) {
  if (operation.status === "SERVER_CONFIRMED") return `Vérifié et enregistré une seule fois${operation.receiptNumber ? `\u00a0: reçu\u00a0${operation.receiptNumber}` : ""}`;
  return operation.status === "CONFLICT" || operation.status === "REJECTED" ? statusLabel[operation.status] : "Vérification automatique en attente : ne le saisissez pas une deuxième fois";
}

function PaymentIdentity({ payload, names }: { payload: unknown; names: OfflineContext | null }) {
  const details = paymentDetails(payload, names);
  return <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
    <span className="min-w-0 break-words font-semibold text-ink">{details.student}</span>
    <span className="shrink-0 whitespace-nowrap font-semibold text-ink">{details.amount}</span>
    {details.fee && <span className="w-full break-words text-xs text-slate-600">{details.fee}</span>}
  </div>;
}

/** Refus déjà lus depuis le lancement : gardés ici, car l'en-tête peut être recréé en changeant d'écran. */
let refusalsReadSinceLaunch = "";

export function OfflineQueuePanel({ scope, autoSync, role, initialOpen = false }: { scope: OfflineScope; autoSync: boolean; role: OfflineAccess["role"]; initialOpen?: boolean }) {
  const stableScope = useMemo(() => ({ userId: scope.userId, schoolId: scope.schoolId,
    schoolYearId: scope.schoolYearId }), [scope.userId, scope.schoolId, scope.schoolYearId]);
  const [open, setOpen] = useState(initialOpen);
  const [notice, setNotice] = useState("");
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [operations, setOperations] = useState<OfflineOperation[]>([]);
  const [unreadableCount, setUnreadableCount] = useState(0);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState("");
  const [abandonId, setAbandonId] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loadedScope, setLoadedScope] = useState("");
  const scopeKey = `${stableScope.userId}/${stableScope.schoolId}/${stableScope.schoolYearId}`;
  const loading = loadedScope !== scopeKey;
  const [names, setNames] = useState<OfflineContext | null>(null);
  const requestVersion = useRef(0);
  const lastReadableScope = useRef("");
  const invalidateRequests = useCallback(() => { requestVersion.current++; }, []);
  const action = useAsyncAction();
  const run = action.run;
  const refresh = useCallback(() => {
    const version = ++requestVersion.current;
    void inspectOfflineOperations(stableScope).then(({ operations: items, unreadableCount: unreadable }) => {
      if (version !== requestVersion.current) return;
      lastReadableScope.current = scopeKey;
      setOperations(items); setUnreadableCount(unreadable); setLoadedScope(scopeKey); setError("");
    }).catch(() => {
      if (version !== requestVersion.current) return;
      // A failed read must not reveal the previous account's cached list.
      if (lastReadableScope.current !== scopeKey) { setOperations([]); setUnreadableCount(0); }
      setLoadedScope(scopeKey); setError("Lecture du stockage local indisponible. Les opérations enregistrées restent conservées.");
    });
  }, [stableScope, scopeKey]);
  const sync = useCallback((automatic = false) => {
    // A manual retry may succeed even when navigator.onLine is stale.
    if (automatic && (!autoSync || navigator.onLine === false)) return Promise.resolve();
    return run("sync", async () => {
      const before = await inspectOfflineOperations(stableScope);
      const result = await syncOfflineOperations(stableScope, refresh);
      const after = await inspectOfflineOperations(stableScope);
      if (result === "AUTH_REQUIRED") {
        setAuthRequired(true);
        setNotice(AUTH_NOTICE);
        refresh();
        return;
      }
      setAuthRequired(false);
      const prior = before.operations;
      const current = after.operations;
      if (current.some((item) => item.status === "CONFLICT" || item.status === "REJECTED")) {
        setNotice(INTERVENTION_NOTICE);
      } else if (current.some((item) => item.status === "SERVER_CONFIRMED" && prior.find((old) => old.id === item.id)?.status !== "SERVER_CONFIRMED")) {
        setNotice("Opérations synchronisées et confirmées par le serveur.");
      } else if (current.some((item) => item.status === "RETRYABLE_ERROR")) {
        setNotice("Connexion instable. Vos opérations sont conservées. La synchronisation reprendra automatiquement.");
      }
      refresh();
    }, "Synchronisation indisponible. Les brouillons restent conservés localement.");
  }, [autoSync, refresh, stableScope, run]);
  useEffect(() => {
    refresh();
    void sync(true);
    const onOnline = () => { setOnline(true); setNotice("Connexion détectée. Vérification de la session et des services en cours."); refresh(); void sync(true); };
    const onOffline = () => { setOnline(false); setNotice("Connexion interrompue. Les opérations compatibles restent locales."); refresh(); };
    const onFocus = () => { refresh(); void sync(true); };
    const onVisible = () => { if (document.visibilityState === "visible") onFocus(); };
    const unsubscribeAuth = auth ? onAuthStateChanged(auth, (user) => {
      if (user?.uid === stableScope.userId) { setAuthRequired(false); void sync(true); }
    }) : undefined;
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("acadea:offline-operation-queued", onFocus);
    window.addEventListener(OPERATIONS_CHANGED_EVENT, refresh);
    return () => {
      invalidateRequests();
      unsubscribeAuth?.();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("acadea:offline-operation-queued", onFocus);
      window.removeEventListener(OPERATIONS_CHANGED_EVENT, refresh);
    };
  }, [refresh, sync, invalidateRequests, stableScope.userId]);
  useEffect(() => {
    const retryable = operations.filter((item) => item.status === "RETRYABLE_ERROR");
    if (!autoSync || !online || authRequired || loading || !retryable.length) return;
    const firstCheck = retryable.some((item) => item.online && item.attempts <= 1);
    const timer = window.setTimeout(() => void sync(true), Math.max(firstCheck ? FIRST_PAYMENT_CHECK_MS : 0,
      offlineRetryDelay(Math.max(...retryable.map((item) => item.attempts)))));
    return () => window.clearTimeout(timer);
  }, [autoSync, online, authRequired, loading, operations, sync]);
  // « Voir les brouillons » de l'avertissement de déconnexion ouvre cette liste.
  useEffect(() => initialOpen ? undefined : registerOfflineQueueOpener(() => { refresh(); setOpen(true); }), [initialOpen, refresh]);
  const hasRetryable = !loading && operations.some((item) => item.status === "RETRYABLE_ERROR");
  // PR 330 : la flèche ↻ de l'en-tête lance seulement l'envoi habituel (même numéro interne, un seul envoi à la fois).
  // Elle ne reprend que ce qui attend ou a été refusé par le réseau ; un refus de montant, de règle ou un doute reste arrêté.
  const waitingToSend = autoSync && !loading && operations.some((item) => item.status === "LOCAL_PENDING" || item.status === "RETRYABLE_ERROR");
  const sendFromArrow = useCallback(() => sync(), [sync]);
  useLoadFailure(waitingToSend ? "Des opérations hors connexion attendent l'envoi" : "", sendFromArrow);
  const outstanding = loading ? 0 : operations.filter((operation) => operation.status !== "SERVER_CONFIRMED").length + unreadableCount;
  // 14/12/2026 : compteur des paiements pas encore envoyés, et message bien visible après 24 h d'attente.
  const waitingPaymentCount = loading ? 0 : waitingPayments(operations).length;
  // 14/12/2026 (Pacifique) : les paiements refusés ont leur propre compteur, en rouge.
  const refusedPaymentCount = loading ? 0 : refusedPayments(operations).length;
  // Anciennes saisies sans nom d'élève : le nom vient de la liste préchargée sur cet appareil.
  const missingNames = !loading && operations.some((item) => item.kind === "payment_proposal" && !(item.payload as { studentName?: string }).studentName);
  useEffect(() => {
    if (!missingNames) return;
    let active = true;
    void loadOfflineContext(stableScope).then((value) => { if (active) setNames(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [missingNames, stableScope]);
  const staleMessage = loading ? "" : stalePaymentsMessage(operations);
  // Message fermé par le Caissier : il ne doit jamais bloquer un bouton (Déconnexion…). Le compteur du haut reste, en rouge ;
  // le message revient au prochain lancement ou si le nombre de paiements en retard change.
  const [closedStaleMessage, setClosedStaleMessage] = useState("");
  const needsIntervention = offlineInterventionNeeded({ loading, operations, unreadableCount, authRequired, readError: error, syncError: action.error });
  // Liste des paiements refusés déjà lue (ouverte puis fermée) : l'avis libère les boutons, le compteur rouge reste en haut.
  const [readRefusals, setReadRefusals] = useState(refusalsReadSinceLaunch);
  const refusalsKey = loading ? "" : refusedPaymentsNoticeKey({ operations, unreadableCount, authRequired, readError: error, syncError: action.error });
  const refusalsRead = refusalsKey !== "" && refusalsKey === readRefusals;
  const closeOperations = () => { setOpen(false); if (refusalsKey) { refusalsReadSinceLaunch = refusalsKey; setReadRefusals(refusalsKey); } };
  // Panneau flottant : le Retour du téléphone le ferme, lui seul (un niveau).
  useBackLevel(open && !initialOpen, closeOperations);
  const showOperations = needsIntervention || !online || hasRetryable || authRequired;
  const canHideNotice = !needsIntervention && waitingPaymentCount > 0;
  useEffect(() => {
    if (!notice || needsIntervention || !online) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice, needsIntervention, online]);
  // Petit lot 4 : plus aucune opération → les avis qui parlent d'opérations à traiter disparaissent aussitôt.
  useEffect(() => {
    if (!loading && outstanding === 0 && OPERATION_NOTICES.includes(notice)) setNotice("");
  }, [loading, outstanding, notice]);
  const content = <div>
    {staleMessage && staleMessage !== closedStaleMessage && !open && <div role="alert" className="fixed bottom-32 left-3 right-3 z-[80] rounded border-2 border-red-300 bg-red-50 p-3 pr-12 text-left text-sm font-semibold text-red-800 shadow-lg sm:bottom-4 sm:left-auto sm:right-4 sm:max-w-sm">
      <span className="break-words">{staleMessage}</span>
      <button type="button" className="mt-1 block text-left underline" onClick={() => { refresh(); setOpen(true); }}>Voir les paiements</button>
      <button type="button" aria-label="Fermer ce message" title="Fermer" className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded" onClick={() => setClosedStaleMessage(staleMessage)}><X className="h-4 w-4" aria-hidden="true" /></button>
    </div>}
    {/* PR 330 : sous l'en-tête, jamais sur la flèche ↻ (seul moyen de réessayer). */}
    {(needsIntervention ? !refusalsRead : notice) && !open && <Notice tone="wait" data-offline-notice role={needsIntervention ? "alert" : "status"} className="fixed left-3 right-3 top-[4.5rem] z-[80] w-auto shadow-lg sm:left-auto sm:right-4 sm:max-w-sm"
      action={showOperations || canHideNotice ? <ButtonBar className={showOperations && canHideNotice ? "grid grid-cols-2 gap-2 sm:grid-cols-1" : "grid"}>
        {showOperations && <button type="button" className="secondary-button justify-center" onClick={() => { refresh(); setOpen(true); }}>Voir les opérations</button>}
        {canHideNotice && <button type="button" className="secondary-button justify-center" onClick={() => setNotice("")}>Masquer</button>}
      </ButtonBar> : undefined}>
      <span>{needsIntervention ? error || action.error || `Des opérations nécessitent votre intervention (${outstanding}).` : notice}</span>
    </Notice>}
    {open && <section className={initialOpen ? "w-full rounded-lg border border-slate-200 bg-white p-4 text-ink shadow-xl" : "fixed bottom-32 left-3 right-3 z-[80] max-h-[70vh] overflow-y-auto rounded-lg border border-slate-200 bg-white p-4 text-ink shadow-xl sm:bottom-4 sm:left-auto sm:right-4 sm:w-[min(90vw,26rem)]"}
      aria-label="État des opérations hors connexion">
      <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Opérations locales</h2>{!initialOpen && <button type="button" className="text-sm underline" onClick={closeOperations}>Fermer</button>}</div>
      {waitingPaymentCount > 0 && <p role="status" className="mt-2 rounded bg-amber-50 px-2 py-1 text-sm font-semibold text-amber-900">{waitingPaymentsLabel(waitingPaymentCount)}</p>}
      {refusedPaymentCount > 0 && <p role="status" className="mt-2 rounded bg-red-50 px-2 py-1 text-sm font-semibold text-red-800">{refusedPaymentsLabel(refusedPaymentCount)}</p>}
      {staleMessage && <p role="alert" className="mt-2 rounded border border-red-300 bg-red-50 px-2 py-1 text-sm font-semibold text-red-800">{staleMessage}</p>}
      <p className="mt-1 text-xs text-slate-600">Seul un accusé serveur confirme une opération. Un paiement provisoire ne produit jamais de reçu local.</p>
      <ErrorNotice error={error} />
      <ErrorNotice error={action.error} />
      {authRequired && <Notice tone="wait" role="status" className="mt-2">Votre session doit être rétablie pour synchroniser les opérations en attente. Aucune opération n'a été supprimée.</Notice>}
      {unreadableCount > 0 && <Notice tone="error" role="alert" className="mt-2">{countLabel(unreadableCount, "opération ancienne ou illisible est conservée", "opérations anciennes ou illisibles sont conservées")} localement. Les autres opérations peuvent continuer ; contactez l'assistance avant toute manipulation du stockage.</Notice>}
      {loading && <LoadingSkeleton label="Lecture des opérations locales…" shape="rows" count={2} />}
      {!loading && !error && !operations.length && unreadableCount === 0 && <p className="mt-3 text-sm">Aucune opération locale pour ce compte et cette année.</p>}
      <ul className="mt-3 grid gap-2">
        {(loading ? [] : operations).map((operation) => <li key={operation.id} className="rounded border border-slate-200 p-2 text-sm">
          <div className="font-semibold break-words">{operation.online ? "Paiement en ligne sans réponse" : kindLabel[operation.kind]}{operation.kind === "student_enrollment" && offlineEnrollmentStudentName(operation.payload) ? ` — ${offlineEnrollmentStudentName(operation.payload)}` : ""}</div>
          {operation.kind === "payment_proposal" && <PaymentIdentity payload={operation.payload} names={names} />}
          <div>{operation.online ? onlineStatusLabel(operation) : statusLabel[operation.status]}</div>
          <div className="text-xs text-slate-500">Créée le {formatDateAtHour(operation.createdAt)}</div>
          {/* Paiement refusé = argent déjà reçu en main : jamais effacé de l'appareil, message simple pour l'Administrateur. */}
          {operation.kind === "payment_proposal" && (operation.status === "CONFLICT" || operation.status === "REJECTED")
            ? <Notice tone="error" role="alert" className="mt-1">{refusedPaymentMessage(operation.error)}</Notice>
            : operation.error && <Notice tone="wait" className="mt-1">{userFacingError(operation.error, operation.error)}</Notice>}
          {operation.kind !== "payment_proposal" && (operation.status === "CONFLICT" || operation.status === "REJECTED") && <div className="mt-2 grid gap-1">
            <p className="text-xs">Comparez ce brouillon avec les données serveur avant de ressaisir. Aucun écrasement automatique n'a lieu.</p>
            {abandonId === operation.id ? <>
              <input className="input" aria-label="Confirmation d'abandon du brouillon" placeholder="ABANDONNER LE BROUILLON"
                value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
              <button type="button" className="secondary-button justify-center" disabled={action.isPending(operation.id)} onClick={() => {
                void run(operation.id, async () => { await abandonFailedOfflineOperation(stableScope, operation.id, confirmation); setAbandonId(""); setConfirmation(""); refresh(); });
              }}><ButtonLoading busy={action.isPending(operation.id)} label="Abandon de l'opération…" shortLabel="Abandon…">{"Confirmer l'abandon"}</ButtonLoading></button>
            </> : <button type="button" className="secondary-button justify-center" onClick={() => setAbandonId(operation.id)}>Abandonner après vérification</button>}
          </div>}
        </li>)}
      </ul>
      {(autoSync || initialOpen) && operations.some((item) => ["LOCAL_PENDING", "SYNCING", "RETRYABLE_ERROR"].includes(item.status)) && <button type="button" className="primary-button mt-3 justify-center" disabled={action.isPending("sync")} onClick={() => sync()}><ButtonLoading busy={action.isPending("sync")} label="Synchronisation des envois en attente…" shortLabel="Synchronisation…">{"Réessayer la synchronisation"}</ButtonLoading></button>}
      <OfflineDraftForms scope={stableScope} role={role} />
    </section>}
  </div>;
  if (initialOpen) return content;
  return <>
    {refusedPaymentCount > 0 && <button type="button" onClick={() => { refresh(); setOpen(true); }} title={refusedPaymentsLabel(refusedPaymentCount)} aria-label={refusedPaymentsLabel(refusedPaymentCount)}
      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 text-xs font-bold text-red-800">
      <CircleAlert className="h-4 w-4" aria-hidden="true" /><span>{refusedPaymentCount}</span><span className="hidden sm:inline">{refusedPaymentCount > 1 ? "refusés" : "refusé"}</span>
    </button>}
    {waitingPaymentCount > 0 && <button type="button" onClick={() => { refresh(); setOpen(true); }} title={waitingPaymentsLabel(waitingPaymentCount)} aria-label={waitingPaymentsLabel(waitingPaymentCount)}
      className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-bold ${staleMessage ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
      <CloudOff className="h-4 w-4" aria-hidden="true" /><span>{waitingPaymentCount}</span><span className="hidden sm:inline">en attente d'envoi</span>
    </button>}
    {createPortal(content, document.body)}
  </>;
}
