import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";

type DocumentData = Record<string, unknown>;
import { db } from "../firebase";
import { clearPlatformRecipientCache, loadSchoolMessageRecipients, type SchoolMessageRecipient } from "../services/schoolMessaging";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../services/staffChildren";
import { clearCoordinationRecipientMemory } from "../modules/coordination/coordinationRecipientMemory";
import type { AppUser, School } from "../types";
import { userFacingError } from "../utils/userFacingError";
import { useLoadRetry } from "./useLoadRetry";

type DirectoryState = {
  recipients: SchoolMessageRecipient[];
  loading: boolean;
  error: string;
  /** Relance la lecture (bouton « Réessayer »). */
  retry: () => void;
  /** Vrai dès que l'école est rattachée à une Coordination (connu tout de suite, sans attendre la liste). */
  hasCoordination: boolean;
};

/*
 * Petit lot « Message » (9/12/2026), sur le modèle des arriérés du Parent (useChildArrears) : la liste est gardée en
 * mémoire pendant la session. Revenir sur l'onglet ou changer de choix l'affiche tout de suite, SANS lecture Firebase.
 * Relecture seulement : flèche ↻ de l'en-tête, vrai changement (personnel de l'école, Coordination), ou échec à relancer.
 * Les écoutes en direct de l'Administrateur sont ouvertes une seule fois par session (plus à chaque ouverture).
 * Changement de compte ou d'école : tout est oublié (une école ne voit jamais la liste d'une autre).
 */
const memory = new Map<string, SchoolMessageRecipient[]>();
const pending = new Map<string, Promise<SchoolMessageRecipient[]>>();
/** Valeur de la flèche ↻ au moment de la lecture gardée. */
const refreshAt = new Map<string, number>();
/** Empreinte du personnel de l'école connue de l'écran (sert à voir un vrai changement). */
const staffSignals = new Map<string, string>();
const storeListeners = new Set<() => void>();
let storeVersion = 0;
function notify() { storeVersion += 1; storeListeners.forEach((listener) => listener()); }
const subscribeStore = (listener: () => void) => { storeListeners.add(listener); return () => { storeListeners.delete(listener); }; };
const readStore = () => storeVersion;

export const recipientsMemoryKey = (userId: string, schoolId: string, schoolYearId?: string) => `${userId}|${schoolId}|${schoolYearId ?? ""}`;
export function forgetSchoolMessageRecipients() {
  memory.clear(); pending.clear(); refreshAt.clear(); staffSignals.clear();
  stopRecipientWatch();
  notify();
}
/** Changement de compte : toutes les listes de destinataires gardées (école, Coordination, Plateforme) sont oubliées. */
export function forgetAllMessageRecipients() {
  forgetSchoolMessageRecipients();
  clearCoordinationRecipientMemory();
  clearPlatformRecipientCache();
}
export function peekSchoolMessageRecipients(key: string) { return memory.get(key) ?? null; }
/** La liste gardée suffit, sauf appui sur ↻ depuis la lecture. */
export const recipientsAreFresh = (key: string, refresh: number) => memory.has(key) && refreshAt.get(key) === refresh;
/** Un seul appel à la fois pour la même liste (plusieurs écrans ouverts ne relisent pas en double). */
export function fetchSchoolMessageRecipients(key: string, schoolYearId?: string, load = loadSchoolMessageRecipients) {
  const running = pending.get(key);
  if (running) return running;
  const refresh = readStaffChildrenRefresh();
  const request = load(schoolYearId).then((next) => {
    // Une réponse arrivée après un changement de compte (mémoire vidée) n'est pas gardée.
    if (pending.get(key) === request) { memory.set(key, next); refreshAt.set(key, refresh); notify(); }
    return next;
  }).finally(() => { if (pending.get(key) === request) pending.delete(key); });
  pending.set(key, request);
  return request;
}
/** Empreinte des seuls champs qui changent la liste des destinataires (nom, rôle, statut, rattachements). */
export function recipientFingerprint(data: DocumentData | undefined) {
  if (!data) return "absent";
  return JSON.stringify([data.name ?? null, data.lastName ?? null, data.firstName ?? null, data.role ?? null, data.active ?? null, data.status ?? null,
    data.coordinationId ?? null, data.subCoordinationId ?? null, data.coordinatorUserId ?? null, data.activeCoordinationId ?? null, data.schoolId ?? null]);
}
/** Empreinte du personnel de l'école déjà chargé par l'application (aucune lecture en plus). */
export function schoolStaffSignal(users: readonly Pick<AppUser, "id" | "role" | "name" | "schoolId" | "status">[] | undefined, schoolId: string) {
  return (users ?? []).filter((item) => item.schoolId === schoolId)
    .map((item) => `${item.id}:${item.role}:${item.name ?? ""}:${item.status ?? ""}:${(item as { active?: unknown }).active ?? ""}`)
    .sort().join("|");
}
/** Un vrai changement du personnel (nouveau membre, rôle, nom, statut) relit la liste ; la première empreinte est seulement notée. */
export function noteSchoolStaffSignal(key: string, signal: string, schoolYearId?: string, load = loadSchoolMessageRecipients) {
  const known = staffSignals.get(key);
  staffSignals.set(key, signal);
  if (!known || known === signal || !memory.has(key)) return false;
  void fetchSchoolMessageRecipients(key, schoolYearId, load).catch(() => undefined);
  return true;
}

/* Écoutes en direct de l'Administrateur d'école (Coordination, Sous-coordinations, coordinateurs) : une seule fois par
 * session, gardées ouvertes quand l'onglet se ferme. Elles ne relisent la liste que si un champ utile change. */
type Watch = { key: string; coordinationId: string; failure: string; stop: () => void };
let currentWatch: Watch | null = null;
function stopRecipientWatch() { currentWatch?.stop(); currentWatch = null; }
export const watchedCoordinationId = (key: string) => currentWatch?.key === key ? currentWatch.coordinationId : null;
const watchFailure = (key: string) => currentWatch?.key === key ? currentWatch.failure : "";

function watchDocument(ref: Parameters<typeof onSnapshot>[0], onChange: (data: DocumentData | undefined) => void, reload: () => void, fail: () => void) {
  let last: string | null = null;
  return onSnapshot(ref as never, (snapshot: { data: () => DocumentData | undefined }) => {
    const data = snapshot.data();
    const print = recipientFingerprint(data);
    const changed = last !== null && last !== print;
    last = print;
    onChange(data);
    if (changed) reload();
  }, fail);
}

export function startRecipientWatch(key: string, schoolId: string, schoolYearId: string | undefined, initialCoordinationId: string) {
  if (!db || currentWatch?.key === key) return;
  stopRecipientWatch();
  const watch: Watch = { key, coordinationId: initialCoordinationId, failure: "", stop: () => undefined };
  currentWatch = watch;
  const reload = () => { if (currentWatch === watch) void fetchSchoolMessageRecipients(key, schoolYearId).catch(() => undefined); };
  const failWith = (message: string) => () => { if (currentWatch === watch) { watch.failure = message; notify(); } };
  let stopCoordination: () => void = () => undefined;
  let stopSubs: () => void = () => undefined;
  let stopCoordinators: () => void = () => undefined;
  let subKey = "";
  let coordinatorKey = "";

  const watchSubCoordinations = (ids: string[]) => {
    const next = ids.join("|");
    if (next === subKey) return;
    subKey = next; stopSubs();
    const stops = ids.map((id) => watchDocument(doc(db!, "subCoordinations", id), () => undefined, reload, failWith("Actualisation temps réel des Sous-coordinateurs indisponible.")));
    stopSubs = () => stops.forEach((stop) => stop());
  };
  const watchCoordination = (coordinationId: string) => {
    stopCoordination(); watchSubCoordinations([]);
    if (!db || !coordinationId) { stopCoordination = () => undefined; return; }
    const stopDocument = watchDocument(doc(db, "coordinations", coordinationId), () => undefined, reload, failWith("Actualisation temps réel de la Coordination indisponible."));
    let lastRelations: string | null = null;
    const stopRelations = onSnapshot(query(
      collection(db, "subCoordinationSchools"),
      where("schoolId", "==", schoolId),
      where("coordinationId", "==", coordinationId),
    ), (snapshot) => {
      const ids = [...new Set(snapshot.docs.map((item) => item.data()).filter((relation) => relation.active === true).map((relation) => relation.subCoordinationId).filter((value): value is string => typeof value === "string" && Boolean(value)))].sort();
      const print = ids.join("|");
      const changed = lastRelations !== null && lastRelations !== print;
      lastRelations = print;
      watchSubCoordinations(ids);
      if (changed) reload();
    }, failWith("Actualisation temps réel des Sous-coordinations indisponible."));
    stopCoordination = () => { stopDocument(); stopRelations(); };
  };
  /** Les comptes des coordinateurs de la liste sont écoutés ; la liste change, les écoutes suivent. */
  const watchCoordinators = () => {
    const next = (memory.get(key) ?? []).filter((recipient) => recipient.role === "coordination_admin" || recipient.role === "sub_coordination_admin")
      .map((recipient) => recipient.uid).sort().join("|");
    if (next === coordinatorKey) return;
    coordinatorKey = next; stopCoordinators();
    const stops = next ? next.split("|").map((id) => watchDocument(doc(db!, "users", id), () => undefined, reload, failWith("Actualisation temps réel des destinataires indisponible."))) : [];
    stopCoordinators = () => stops.forEach((stop) => stop());
  };

  let coordinationStarted = false;
  const stopSchool = watchDocument(doc(db, "schools", schoolId), (data) => {
    const next = typeof data?.activeCoordinationId === "string" ? data.activeCoordinationId : "";
    if (coordinationStarted && next === watch.coordinationId) return;
    coordinationStarted = true;
    const changed = next !== watch.coordinationId;
    watch.coordinationId = next;
    watchCoordination(next);
    if (changed) notify();
  }, reload, failWith("Actualisation temps réel des destinataires indisponible."));
  const unsubscribe = subscribeStore(watchCoordinators);
  watchCoordinators();
  watch.stop = () => { stopSchool(); stopCoordination(); stopSubs(); stopCoordinators(); unsubscribe(); };
}

export function useSchoolMessageRecipients(user: AppUser, school: School, schoolYearId?: string, enabled = true): DirectoryState {
  const key = recipientsMemoryKey(user.id, school.id, schoolYearId);
  const version = useSyncExternalStore(subscribeStore, readStore, readStore);
  const refresh = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh);
  const [failure, setFailure] = useState({ key: "", message: "" });
  const loadError = failure.key === key ? failure.message : "";
  // Échec : relance par « Réessayer », au retour du réseau ou après quelques secondes.
  const { token: loadRetryToken, retry } = useLoadRetry(Boolean(loadError), () => setFailure({ key: "", message: "" }));
  const isSchoolAdmin = user.role === "school_admin";

  useEffect(() => {
    if (!enabled || recipientsAreFresh(key, refresh)) return undefined;
    let cancelled = false;
    fetchSchoolMessageRecipients(key, schoolYearId)
      .then(() => { if (!cancelled) setFailure({ key: "", message: "" }); })
      .catch((cause) => { if (!cancelled) setFailure({ key, message: userFacingError(cause, "Destinataires indisponibles. Veuillez réessayer.") }); });
    return () => { cancelled = true; };
    // `version` : une mémoire vidée (changement de compte) pendant une lecture relance la lecture.
  }, [enabled, key, refresh, schoolYearId, loadRetryToken, version]);

  useEffect(() => {
    if (enabled && isSchoolAdmin) startRecipientWatch(key, school.id, schoolYearId, school.activeCoordinationId ?? "");
  }, [enabled, isSchoolAdmin, key, school.id, schoolYearId, school.activeCoordinationId]);

  const kept = peekSchoolMessageRecipients(key);
  const coordinationId = watchedCoordinationId(key) ?? school.activeCoordinationId ?? "";
  return {
    recipients: kept ?? [],
    // Blocs flous seulement au tout premier chargement : une liste gardée reste affichée pendant une relecture.
    loading: enabled && !kept && !loadError,
    error: loadError || watchFailure(key),
    retry,
    hasCoordination: Boolean(coordinationId),
  };
}

/** L'écran signale le personnel déjà chargé : un vrai changement (nouveau membre…) relit la liste, sinon rien. */
export function useSchoolStaffChangeSignal(user: Pick<AppUser, "id">, schoolId: string, schoolYearId: string | undefined, users: AppUser[] | undefined) {
  const key = recipientsMemoryKey(user.id, schoolId, schoolYearId);
  const signal = schoolStaffSignal(users, schoolId);
  useEffect(() => { noteSchoolStaffSignal(key, signal, schoolYearId); }, [key, signal, schoolYearId]);
}

/** Préparation discrète pour l'Administrateur d'école : la liste est prête quand il ouvre Messages. */
export function usePrefetchSchoolMessageRecipients(user: Pick<AppUser, "id" | "role"> | null | undefined, schoolId?: string, schoolYearId?: string) {
  const key = user?.role === "school_admin" && schoolId && schoolYearId ? recipientsMemoryKey(user.id, schoolId, schoolYearId) : "";
  // Déconnexion, autre compte ou autre école : la mémoire des destinataires est vidée.
  const account = user ? `${user.id}|${schoolId ?? ""}` : "";
  const seenAccount = useRef(account);
  useEffect(() => {
    if (seenAccount.current === account && account) return;
    seenAccount.current = account;
    forgetAllMessageRecipients();
  }, [account]);
  useEffect(() => {
    if (!key || peekSchoolMessageRecipients(key)) return;
    const timer = window.setTimeout(() => { void fetchSchoolMessageRecipients(key, schoolYearId).catch(() => undefined); }, 2500);
    return () => window.clearTimeout(timer);
  }, [key, schoolYearId]);
}
