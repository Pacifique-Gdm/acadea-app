import { noteInternetWorks } from "./utils/internetWitness";
import { createVersionCheck } from "./utils/versionCheck";

const CURRENT_BUILD_ID = __ACADEA_BUILD_ID__;
const VERSION_CHECK_INTERVAL = 5 * 60 * 1000;
const VERSION_RECHECK_DELAY = 20 * 1000;
const VERSION_TIMEOUT = 15 * 1000;
/** Téléchargement complet de la nouvelle version, sur un réseau lent. */
const DOWNLOAD_TIMEOUT = 90 * 1000;
let serviceWorkerRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

async function readDeployedVersion() {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), VERSION_TIMEOUT);
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const payload = response.ok ? (await response.json()) as { version?: unknown } : {};
    if (typeof payload.version !== "string" || !payload.version) throw new Error("Version en ligne illisible.");
    noteInternetWorks();
    return payload.version;
  } finally {
    window.clearTimeout(timer);
  }
}

/** État de la version ouverte, lu par le message « Nouvelle version » (PwaUpdatePrompt). */
export const versionCheck = createVersionCheck({
  currentVersion: CURRENT_BUILD_ID,
  readVersion: readDeployedVersion,
  isOnline: () => navigator.onLine !== false,
});

async function checkVersion() {
  const before = versionCheck.getState();
  await versionCheck.check();
  const after = versionCheck.getState();
  if (after !== before && after.status === "outdated") {
    void getServiceWorkerRegistration().then((registration) => registration?.update()).catch(() => undefined);
  }
  if (versionCheck.needsQuickRecheck()) window.setTimeout(() => { void checkVersion(); }, VERSION_RECHECK_DELAY);
}

/** Indépendant du service worker : un appareil qui ne peut pas l'installer est prévenu aussi. */
function watchVersion() {
  window.setInterval(() => { void checkVersion(); }, VERSION_CHECK_INTERVAL);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkVersion();
  });
  window.addEventListener("online", () => { void checkVersion(); });
  // Le serveur vient de refuser cette copie, trop ancienne (voir serverRequest.ts).
  window.addEventListener("acadea:update-required", () => { void checkVersion(); });
  void checkVersion();
}

function watchRegistration(registration: ServiceWorkerRegistration) {
  if (registration.waiting && navigator.serviceWorker.controller) versionCheck.markOutdated();

  registration.addEventListener("updatefound", () => {
    const nextWorker = registration.installing;
    if (!nextWorker) return;

    nextWorker.addEventListener("statechange", () => {
      if (nextWorker.state === "installed" && navigator.serviceWorker.controller) versionCheck.markOutdated();
    });
  });

  const update = () => { void registration.update().catch(() => undefined); };
  window.setInterval(update, 60 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") update(); });
}

export function registerServiceWorker() {
  if (!import.meta.env.DEV) window.addEventListener("load", watchVersion);
  if (!("serviceWorker" in navigator)) return;

  if (import.meta.env.DEV) {
    window.addEventListener("load", () => {
      void clearDevelopmentPwaState();
    });
    return;
  }

  window.addEventListener("load", () => {
    serviceWorkerRegistrationPromise = navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        watchRegistration(registration);
        return registration;
      })
      .catch((error) => {
        console.warn("Service worker Acadéa indisponible.", error);
        return null;
      });
  });
}

export async function getServiceWorkerRegistration() {
  if (!("serviceWorker" in navigator) || import.meta.env.DEV) return null;
  if (serviceWorkerRegistrationPromise) return serviceWorkerRegistrationPromise;
  const existingRegistration = await navigator.serviceWorker.getRegistration("/");
  if (existingRegistration) return existingRegistration;
  serviceWorkerRegistrationPromise = navigator.serviceWorker.register("/sw.js").catch((error) => {
    console.warn("Service worker Acadéa indisponible pour les notifications.", error);
    return null;
  });
  return serviceWorkerRegistrationPromise;
}

/** Demande au service worker de télécharger TOUTE la version, puis seulement de remplacer la copie gardée. */
function downloadVersion(worker: ServiceWorker, version: string) {
  const channel = new MessageChannel();
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Téléchargement trop long.")), DOWNLOAD_TIMEOUT);
    channel.port1.onmessage = (event: MessageEvent<{ ok?: boolean; version?: string; error?: string }>) => {
      window.clearTimeout(timer);
      if (event.data?.ok && event.data.version === version) resolve();
      else reject(new Error(event.data?.error || "Téléchargement impossible."));
    };
    worker.postMessage({ type: "PREPARE_OFFLINE_SHELL", version }, [channel.port2]);
  }).finally(() => channel.port1.close());
}

/**
 * Reçoit entièrement la version en ligne, sans toucher à l'écran ouvert ni effacer la copie gardée ; puis rend la
 * fonction qui recharge. En cas d'échec, rien n'a changé. Les brouillons hors connexion ne sont jamais touchés
 * (ils ne sont pas dans cette copie).
 */
export async function preparePwaUpdate(): Promise<() => void> {
  const version = await readDeployedVersion();
  const registration = await getServiceWorkerRegistration();
  const worker = registration?.waiting ?? registration?.active;
  if (worker) await downloadVersion(worker, version);
  return () => {
    const waiting = registration?.waiting;
    // Les anciens fichiers ne partent que maintenant : l'écran ouvert en avait encore besoin.
    (waiting ?? registration?.active)?.postMessage({ type: "DROP_OLD_ASSETS" });
    let reloaded = false;
    const reload = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    if (!waiting) { reload(); return; }
    navigator.serviceWorker.addEventListener("controllerchange", reload);
    waiting.postMessage({ type: "SKIP_WAITING" });
    window.setTimeout(reload, 8_000);
  };
}

/** Développement seulement : en ligne, la copie gardée n'est jamais vidée d'avance. */
async function clearPwaCaches() {
  if (!("caches" in window)) return;
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith("acadea-pwa-")).map((key) => caches.delete(key)));
}

async function clearDevelopmentPwaState() {
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
    await clearPwaCaches();
  } catch (error) {
    console.warn("Nettoyage du Service Worker Acadéa en développement impossible.", error);
  }
}
