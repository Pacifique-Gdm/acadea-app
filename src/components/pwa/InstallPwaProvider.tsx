import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { installInstructions, isAppleMobileDevice, isStandaloneDisplayMode } from "../../pwaInstall";
import { InstallPwaContext } from "../../pwaInstallContext";
import { InstallHelpDialog } from "./InstallHelpDialog";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

// Bouton « Installer Acadéa » : affiché partout sauf sur iPhone/iPad et dans l'application installée.
// Un clic installe directement quand le navigateur le permet ; sinon il ouvre les instructions.
export function InstallPwaProvider({ children }: { children: ReactNode }) {
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaInstalled, setPwaInstalled] = useState(() => isStandaloneDisplayMode());
  const [appleMobile] = useState(() => typeof navigator !== "undefined" && isAppleMobileDevice(navigator));
  const [helpOpen, setHelpOpen] = useState(false);
  const prompting = useRef(false);

  useEffect(() => {
    function handleBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      if (!isStandaloneDisplayMode()) {
        setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
        setPwaInstalled(false);
      }
    }

    function handleAppInstalled() {
      setDeferredInstallPrompt(null);
      setPwaInstalled(true);
    }

    const standaloneQuery = window.matchMedia?.("(display-mode: standalone)");
    function handleStandaloneChange(event: MediaQueryListEvent) {
      if (event.matches) {
        setDeferredInstallPrompt(null);
        setPwaInstalled(true);
      } else {
        setPwaInstalled(false);
      }
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    standaloneQuery?.addEventListener("change", handleStandaloneChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      standaloneQuery?.removeEventListener("change", handleStandaloneChange);
    };
  }, []);

  const showInstallButton = !appleMobile && !pwaInstalled;

  const installPwa = useCallback(async () => {
    if (!showInstallButton || prompting.current) return;
    if (!deferredInstallPrompt) {
      setHelpOpen(true);
      return;
    }

    prompting.current = true;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setPwaInstalled(true);
      }
    } catch {
      setHelpOpen(true);
    } finally {
      // Une proposition du navigateur ne sert qu'une fois.
      setDeferredInstallPrompt(null);
      prompting.current = false;
    }
  }, [deferredInstallPrompt, showInstallButton]);

  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const value = useMemo(() => ({ showInstallButton, installPwa: () => { void installPwa(); } }), [installPwa, showInstallButton]);

  return (
    <InstallPwaContext.Provider value={value}>
      {children}
      {helpOpen && showInstallButton && <InstallHelpDialog instructions={installInstructions(navigator.userAgent)} onClose={closeHelp} />}
    </InstallPwaContext.Provider>
  );
}
