import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

/**
 * Registre commun des chargements en échec. Chaque carte « … n'ont pas pu être chargés » s'y inscrit avec sa
 * fonction de reprise ; la flèche ↻ de l'en-tête, seul moyen de réessayer, relance en une fois tout ce qui est inscrit.
 */
type LoadFailure = { retry: () => unknown; cause: string; node: HTMLElement | null };
/** « full » : cause et consigne ; « cause » : cause seule ; « short » : la cause est déjà écrite plus haut. */
export type FailureCardRole = "full" | "cause" | "short";

const STEP_MS = 150;
const MAX_WAIT_MS = 30_000;
const failures = new Map<symbol, LoadFailure>();
const listeners = new Set<() => void>();
let running = false;
let inFlight = 0;

function emit() { listeners.forEach((listener) => listener()); }
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

/** Lecture en cours, lancée par un écran. La fonction renvoyée la termine (une seule fois). */
export function beginLoad() {
  inFlight += 1;
  let open = true;
  const done = () => { if (open) { open = false; inFlight -= 1; clearTimeout(limit); } };
  // Jamais de flèche qui tourne sans fin : une réponse qui n'arrive pas est oubliée.
  const limit = setTimeout(done, MAX_WAIT_MS);
  return done;
}
/** Même chose pour une lecture qui renvoie une promesse. */
export function trackLoad<T>(promise: Promise<T>): Promise<T> {
  const done = beginLoad();
  void Promise.resolve(promise).then(done, done);
  return promise;
}

/** Écran qui a déjà un indicateur de chargement : la flèche tourne tant qu'il est vrai. */
export function useTrackLoading(loading: boolean) {
  useEffect(() => (loading ? beginLoad() : undefined), [loading]);
}

const dialogOf = (failure: LoadFailure) => failure.node?.closest('[role="dialog"]') ?? null;
/** Échecs que la flèche relance : ceux de la page ouverte. Un onglet gardé mais caché n'est pas la page ouverte ; un
 * tiroir couvre l'en-tête (règle du 4/12 : ni flèche ni bouton dans un tiroir), il se relit à sa réouverture. */
const openFailures = () => [...failures.values()].filter((failure) => !failure.node?.closest("[hidden]") && !dialogOf(failure));

/** Inscrit un échec ; la fonction renvoyée le retire. */
export function addLoadFailure(id: symbol, failure: LoadFailure) {
  failures.set(id, failure);
  emit();
  return () => { failures.delete(id); emit(); };
}

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
/** Attend la fin des lectures ; deux contrôles de suite, car une lecture peut en lancer une autre. */
async function loadsSettled() {
  for (let waited = 0, quiet = 0; quiet < 2 && waited < MAX_WAIT_MS; waited += STEP_MS) {
    await pause(STEP_MS);
    quiet = inFlight === 0 ? quiet + 1 : 0;
  }
}

/** Relance tout ce qui a échoué sur la page ouverte, et seulement cela. Faux : rien à relancer. */
export async function reloadFailures(): Promise<boolean> {
  if (running) return true;
  const retries = new Set(openFailures().map((failure) => failure.retry));
  if (!retries.size) return false;
  running = true;
  emit();
  try {
    await Promise.race([
      Promise.all([...retries].map(async (retry) => { try { await retry(); } catch { /* L'écran affiche lui-même son échec. */ } })),
      pause(MAX_WAIT_MS),
    ]);
    await loadsSettled();
  } finally {
    running = false;
    emit();
  }
  return true;
}

/** Quelque chose a échoué sur la page ouverte : point rouge sur la flèche. */
export const hasLoadFailures = () => openFailures().length > 0;

/** Tiroir rouvert avec un ancien échec encore en mémoire : il est vraiment relu, une seule fois par ouverture. */
export function rereadOnReopen(node: HTMLElement | null, retry: (() => unknown) | undefined) {
  if (!node?.closest("[data-drawer-fresh]")) return;
  void Promise.resolve(retry?.()).catch(() => undefined);
}

/** État lu par la flèche : quelque chose a échoué, et reprise en cours. */
export function useLoadFailures() {
  const failed = useSyncExternalStore(subscribe, hasLoadFailures, () => false);
  const reloading = useSyncExternalStore(subscribe, () => running, () => false);
  return { failed, reloading };
}

/** Ce qu'une carte écrit, et où elle se trouve (« page » ou « drawer »). */
export function cardRole(id: symbol): `${"page" | "drawer"}:${FailureCardRole}` {
  const own = failures.get(id);
  if (!own?.node) return "page:full";
  const dialog = dialogOf(own);
  const place = dialog ? "drawer" : "page";
  const before = [...failures.values()].filter((other) => other !== own && other.node && !other.node.closest("[hidden]") && dialogOf(other) === dialog
    && Boolean(own.node!.compareDocumentPosition(other.node) & 2 /* DOCUMENT_POSITION_PRECEDING */));
  if (before.some((other) => other.cause === own.cause)) return `${place}:short`;
  return before.length ? `${place}:cause` : `${place}:full`;
}

/** À poser sur un tiroir : il vient d'être ouvert tant que ses effets n'ont pas tourné. */
export function useFreshDrawer(drawer: RefObject<HTMLElement | null>) {
  useEffect(() => { drawer.current?.removeAttribute("data-drawer-fresh"); }, [drawer]);
}

/** Inscrit un chargement en échec tant que `cause` n'est pas vide. Sans carte (`attach` non posé), il est seulement relancé. */
export function useLoadFailure(cause: string, retry: (() => unknown) | undefined) {
  const idRef = useRef<symbol | null>(null);
  if (!idRef.current) idRef.current = Symbol("load-failure");
  const id = idRef.current;
  const node = useRef<HTMLElement | null>(null);
  const attach = useCallback((element: HTMLElement | null) => { node.current = element; }, []);
  const retryRef = useRef(retry);
  useLayoutEffect(() => {
    retryRef.current = retry;
    // Deux cartes du même chargement donnent la même fonction : elle n'est appelée qu'une fois.
    const own = failures.get(id);
    if (own && retry) own.retry = retry;
  });
  const active = Boolean(cause && retry);
  useLayoutEffect(() => {
    if (!active) return undefined;
    return addLoadFailure(id, { cause, node: node.current, retry: retryRef.current! });
  }, [active, cause, id]);
  useLayoutEffect(() => {
    if (active) rereadOnReopen(node.current, retryRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [place, role] = useSyncExternalStore(subscribe, () => cardRole(id), () => "page:full" as const).split(":") as ["page" | "drawer", FailureCardRole];
  return { attach, role, place };
}

/** Garde le message affiché pendant la reprise ; à la fin il disparaît si tout est revenu. */
export function useMessageKeptWhileReloading(message: string) {
  const { reloading } = useLoadFailures();
  const last = useRef(message);
  useEffect(() => { if (message || !reloading) last.current = message; }, [message, reloading]);
  return message || (reloading ? last.current : "");
}
