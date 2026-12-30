const CACHE_VERSION = "acadea-pwa-v6";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const BRAND_CACHE = `${CACHE_VERSION}-brand`;
// Dernière page d'accueil dont TOUS les fichiers sont gardés : seule sûre quand le site ne répond pas.
const COMPLETE_SHELL = "/__acadea-page-complete";
const COMPLETE_FILES = "/__acadea-fichiers-complets";
// Fichier de la construction dont le nom porte l'empreinte de son contenu : il ne change jamais sous ce nom.
const IMMUTABLE_ASSET = /^\/assets\/[a-zA-Z0-9_./-]+-[a-zA-Z0-9_-]{8,}\.(js|css)$/;

function acceptedAssetType(path, type) {
  return (path.endsWith(".js") && type.includes("javascript")) || (path.endsWith(".css") && type.includes("css"));
}

const APP_SHELL = [
  "/manifest.webmanifest",
  "/favicon.png",
  "/acadea-icon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      // Sans page d'accueil reçue, l'installation échoue : l'ancien service worker et sa copie restent en place.
      // Une page déjà gardée n'est pas remplacée ici : ses fichiers ne sont pas encore reçus.
      if (!(await cache.match("/"))) await cache.add("/");
      await cache.addAll(APP_SHELL).catch(() => undefined);
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !key.startsWith(CACHE_VERSION)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  // Juste avant de passer à la nouvelle version, déjà entièrement reçue : les fichiers des anciennes versions partent.
  if (event.data?.type === "DROP_OLD_ASSETS") {
    event.waitUntil((async () => {
      const files = await (await caches.open(SHELL_CACHE)).match(COMPLETE_FILES);
      if (!files) return;
      const kept = new Set(await files.json());
      const assetCache = await caches.open(ASSET_CACHE);
      const stored = await assetCache.keys();
      await Promise.all(stored.filter((request) => {
        const path = new URL(request.url).pathname;
        return path.startsWith("/assets/") && !kept.has(path);
      }).map((request) => assetCache.delete(request)));
    })());
  }
  if (event.data?.type === "PREPARE_OFFLINE_SHELL") {
    const version = event.data.version;
    const reply = event.ports?.[0];
    event.waitUntil((async () => {
      try {
        if (typeof version !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(version)) throw new Error("Version invalide.");
        const manifestResponse = await fetch(`/offline-assets.json?build=${encodeURIComponent(version)}`, { cache: "no-store" });
        if (!manifestResponse.ok || !manifestResponse.headers.get("content-type")?.includes("application/json")) throw new Error("Manifeste indisponible.");
        const manifest = await manifestResponse.json();
        if (manifest.version !== version || !Array.isArray(manifest.assets) ||
          !manifest.assets.every((path) => typeof path === "string" && /^\/assets\/[a-zA-Z0-9_./-]+\.(js|css)$/.test(path))) {
          throw new Error("Manifeste invalide.");
        }
        const shell = await fetch("/", { cache: "no-store", credentials: "same-origin" });
        if (!shell.ok || !shell.headers.get("content-type")?.includes("text/html")) throw new Error("Interface indisponible.");
        const shellCache = await caches.open(SHELL_CACHE);
        const assetCache = await caches.open(ASSET_CACHE);
        const assets = await Promise.all(manifest.assets.map(async (path) => {
          // Gain 1 (22/12/2026) : un fichier déjà gardé n'est pas retéléchargé. Son nom contient l'empreinte de son
          // contenu (« index-Ce_ry8lX.js ») : un fichier modifié porte un autre nom, donc il manque et il est téléchargé.
          if (IMMUTABLE_ASSET.test(path)) {
            const kept = await assetCache.match(path, { ignoreVary: true });
            if (kept && kept.ok && acceptedAssetType(path, kept.headers.get("content-type") || "")) return [path, null];
          }
          const response = await fetch(path, { cache: "no-store", credentials: "same-origin" });
          if (!response.ok || !acceptedAssetType(path, response.headers.get("content-type") || "")) {
            throw new Error(`Fichier indisponible : ${path}`);
          }
          return [path, response];
        }));
        // Les fichiers d'abord, la page ensuite : la copie gardée reste utilisable à chaque instant.
        await Promise.all(assets.filter(([, response]) => response).map(([path, response]) => assetCache.put(path, response)));
        await shellCache.put(COMPLETE_SHELL, shell.clone());
        await shellCache.put("/", shell);
        await shellCache.put(COMPLETE_FILES, new Response(JSON.stringify(manifest.assets), { headers: { "Content-Type": "application/json" } }));
        reply?.postMessage({ ok: true, version });
      } catch (error) {
        reply?.postMessage({ ok: false, error: error instanceof Error ? error.message : "Préparation impossible." });
      }
    })());
  }
});

function allowedPushData(payload) {
  const data = payload?.data;
  if (!data || data.destination !== "/dashboard") return null;
  if (data.module === "payments" && data.event === "payment_recorded" && data.notificationId && data.studentId) return data;
  if (
    data.module === "messages" &&
    (data.event === "school_message_received" || data.event === "parent_message_received") &&
    data.notificationId && data.messageId && data.schoolId && data.schoolYearId && data.parentId
  ) return data;
  if (data.module === "attendance" && (data.event === "student_absent" || data.event === "student_late") && data.notificationId && data.attendanceId && data.studentId && data.parentId) return data;
  if (data.module === "discipline" && data.event === "discipline_incident_created" && data.notificationId && data.disciplineSanctionId && data.studentId && data.parentId) return data;
  if (data.module === "announcements" && data.event === "announcement_published" && data.notificationId && data.announcementId) return data;
  // Lot 24 : notifications personnelles (messages de tous les rôles, corrections et annulations de paiement, notes).
  if (data.module === "personal" && ["message_received", "payment_corrected", "payment_cancelled", "grades_published", "first_course", "timetable_changed", "timetable_change_cancelled", "presence", "staff_meeting"].includes(data.event) && data.notificationId) return data;
  return null;
}

/** Badge de l'icône de l'application (nombre de notifications non lues), quand le téléphone le permet. */
function updateAppBadge(data) {
  const count = Number(data?.badge);
  if (!Number.isFinite(count) || !self.navigator?.setAppBadge) return Promise.resolve();
  return (count > 0 ? self.navigator.setAppBadge(count) : self.navigator.clearAppBadge()).catch(() => undefined);
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    return;
  }
  const data = allowedPushData(payload);
  if (!data) return;
  const notification = payload.notification ?? {};
  const isMessage = data.module === "messages";
  event.waitUntil(Promise.all([
    self.registration.showNotification(notification.title || "Paiement enregistré", {
      body: notification.body || "Un paiement a été enregistré.",
      icon: "/icons/icon-192.png",
      badge: "/icons/notification-badge.png",
      tag: data.module === "personal" ? `personal-${data.notificationId}` : isMessage ? `message-${data.notificationId}` : `payment-recorded-${data.notificationId || "unknown"}`,
      data,
    }),
    updateAppBadge(data),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  const data = allowedPushData({ data: event.notification?.data });
  if (!data) return;
  event.notification.close();
  const destinationUrl = new URL("/dashboard", self.location.origin);
  if (data.module === "messages" || (data.module === "personal" && data.event === "message_received" && data.messageId)) {
    destinationUrl.searchParams.set("push", "message");
    destinationUrl.searchParams.set("messageId", data.messageId);
  } else if (data.module === "personal" && data.event === "presence" && data.open === "arrival-time") {
    destinationUrl.searchParams.set("push", "arrival-time");
  } else if (data.module === "personal" && !["first_course", "timetable_changed", "timetable_change_cancelled", "presence", "staff_meeting"].includes(data.event)) {
    destinationUrl.searchParams.set("push", data.event === "grades_published" ? "grades" : "payment");
    destinationUrl.searchParams.set("notificationId", data.notificationId);
  } else if (data.module === "attendance") {
    destinationUrl.searchParams.set("push", "attendance");
    destinationUrl.searchParams.set("attendanceId", data.attendanceId);
  } else if (data.module === "discipline") {
    destinationUrl.searchParams.set("push", "discipline");
    destinationUrl.searchParams.set("disciplineSanctionId", data.disciplineSanctionId);
  } else if (data.module === "announcements") {
    destinationUrl.searchParams.set("push", "announcement");
    destinationUrl.searchParams.set("announcementId", data.announcementId);
  }
  const destination = destinationUrl.href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existingClient = clients.find((client) => new URL(client.url).origin === self.location.origin);
      if (existingClient) {
        return existingClient.focus().then(() => existingClient.navigate(destination));
      }
      return self.clients.openWindow(destination);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // /version.json ouvert dans le navigateur est une « navigation » : il passe toujours par le réseau, sans mémoire.
  if (url.pathname === "/version.json") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Seule une vraie page HTML devient la page d'accueil gardée pour le mode hors ligne.
          if (response.ok && (response.headers.get("content-type") || "").includes("text/html")) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(COMPLETE_SHELL)) || (await caches.match("/")) || Response.error()),
    );
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.png" ||
    url.pathname === "/acadea-icon.png";

  if (!isStaticAsset) return;

  event.respondWith(
    caches.open(BRAND_CACHE).then((brandCache) => brandCache.match(url.pathname)).then((branded) => {
      if (branded) return branded;
      // Hashed build assets are immutable; module/CSS requests can carry a
      // different Accept/Origin variant from the prefetch performed by this worker.
      return caches.match(url.href, { ignoreVary: true });
    }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response || response.status !== 200) return response;
        const copy = response.clone();
        caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy));
        return response;
      });
    }),
  );
});
