/** Vérification de la version ouverte sur l'appareil, par rapport à /version.json du site. */
export type VersionState = {
  /** `outdated` : une version plus récente est en ligne. `unverifiable` : le site ne répond pas, plusieurs fois de suite. */
  status: "unknown" | "current" | "outdated" | "unverifiable";
  /** Identifiant de la version en ligne, quand il est connu. */
  version?: string;
};

/** Nombre d'échecs de suite avant de prévenir : une seule coupure ne suffit pas. */
export const VERSION_FAILURES_BEFORE_NOTICE = 3;

export function createVersionCheck({ currentVersion, readVersion, isOnline }: {
  currentVersion: string;
  /** Version en ligne ; échoue si le site ne répond pas ou répond autre chose. */
  readVersion: () => Promise<string>;
  isOnline: () => boolean;
}) {
  let state: VersionState = { status: "unknown" };
  let failures = 0;
  let foundByBrowser = false;
  let running: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function set(next: VersionState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  async function run() {
    // Sans Internet du tout, le mode hors connexion a déjà ses propres messages.
    if (!isOnline()) return;
    try {
      const version = await readVersion();
      failures = 0;
      if (version !== currentVersion) set({ status: "outdated", version });
      else if (!foundByBrowser && state.status !== "current") set({ status: "current", version });
    } catch {
      failures += 1;
      // Une version déjà connue comme dépassée le reste, même si le site ne répond plus.
      if (failures >= VERSION_FAILURES_BEFORE_NOTICE && state.status !== "unverifiable" && state.status !== "outdated") {
        set({ status: "unverifiable" });
      }
    }
  }

  return {
    check() {
      running ??= run().finally(() => { running = null; });
      return running;
    },
    /** Le navigateur a lui-même trouvé une version plus récente. */
    markOutdated() { foundByBrowser = true; set({ status: "outdated", version: state.status === "outdated" ? state.version : undefined }); },
    /** Échec isolé : à revérifier vite, sans attendre la prochaine vérification habituelle. */
    needsQuickRecheck: () => failures > 0 && failures < VERSION_FAILURES_BEFORE_NOTICE,
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
