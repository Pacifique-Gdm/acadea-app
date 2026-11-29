// Bouton « Installer Acadéa » : reconnaissance de l'appareil et du navigateur, textes de la fenêtre.

type DeviceInfo = { userAgent: string; platform?: string; maxTouchPoints?: number };

export type InstallInstructions = { browserName: string; steps: [string, string] };

/** iPhone et iPad (le bouton y est caché). Un iPad récent se présente comme un Mac, mais il est tactile. */
export function isAppleMobileDevice({ userAgent, platform = "", maxTouchPoints = 0 }: DeviceInfo) {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return (platform === "MacIntel" || userAgent.includes("Macintosh")) && maxTouchPoints > 1;
}

/** Acadéa est-il ouvert comme application installée ? */
export function isStandaloneDisplayMode() {
  if (typeof window === "undefined") return false;
  const navigatorWithStandalone = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.("(display-mode: standalone)").matches || navigatorWithStandalone.standalone === true;
}

type Browser = "chrome" | "edge" | "opera" | "samsung" | "firefox" | "safari" | "other";

const browserNames: Record<Browser, string> = {
  chrome: "Chrome",
  edge: "Edge",
  opera: "Opera",
  samsung: "Samsung Internet",
  firefox: "Firefox",
  safari: "Safari",
  other: "Autre navigateur",
};

function detectBrowser(userAgent: string): Browser {
  // L'ordre compte : Edge, Opera et Samsung Internet contiennent aussi « Chrome ».
  if (/Edg(A|e)?\//.test(userAgent)) return "edge";
  if (/OPR\/|Opera/.test(userAgent)) return "opera";
  if (userAgent.includes("SamsungBrowser/")) return "samsung";
  if (userAgent.includes("Firefox/")) return "firefox";
  // « ; wv) » : navigateur intégré à une autre application Android.
  if (userAgent.includes("; wv)")) return "other";
  if (userAgent.includes("Chrome/")) return "chrome";
  if (userAgent.includes("Safari/") && userAgent.includes("Macintosh")) return "safari";
  return "other";
}

const desktopSteps: Record<Browser, [string, string]> = {
  chrome: ["Ouvrez le menu ⋮, en haut à droite.", "« Caster, enregistrer et partager », puis « Installer la page en tant qu'application »."],
  edge: ["Ouvrez le menu ⋯, en haut à droite.", "« Applications », puis « Installer ce site en tant qu'application »."],
  opera: ["Cliquez sur l'icône d'installation, dans la barre d'adresse.", "Pas d'icône ? Ouvrez Acadéa avec Chrome ou Edge."],
  samsung: ["Ouvrez Acadéa avec Chrome ou Edge.", "Cliquez ensuite sur « Installer Acadéa »."],
  firefox: ["Cliquez sur l'icône « Ajouter à la barre des tâches », dans la barre d'adresse.", "Pas d'icône ? Ouvrez Acadéa avec Chrome ou Edge."],
  safari: ["Ouvrez le menu « Fichier », en haut de l'écran.", "Choisissez « Ajouter au Dock », puis « Ajouter »."],
  other: ["Ouvrez Acadéa avec Chrome ou Edge.", "Cliquez ensuite sur « Installer Acadéa »."],
};

const genericPhoneSteps: [string, string] = ["Ouvrez le menu du navigateur.", "Choisissez « Ajouter à l'écran d'accueil » ou « Ajouter au téléphone »."];

const androidSteps: Record<Browser, [string, string]> = {
  chrome: ["Ouvrez le menu ⋮, en haut à droite.", "Choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil »."],
  samsung: ["Ouvrez le menu ☰, en bas à droite.", "Choisissez « Ajouter la page à », puis « Écran d'accueil »."],
  firefox: ["Ouvrez le menu ⋮ du navigateur.", "Choisissez « Installer » ou « Ajouter à l'écran d'accueil »."],
  edge: genericPhoneSteps,
  opera: genericPhoneSteps,
  safari: genericPhoneSteps,
  other: genericPhoneSteps,
};

/** Les deux lignes à suivre quand le navigateur ne peut pas installer en un clic. */
export function installInstructions(userAgent: string): InstallInstructions {
  const browser = detectBrowser(userAgent);
  const steps = userAgent.includes("Android") ? androidSteps[browser] : desktopSteps[browser];
  return { browserName: browserNames[browser], steps };
}
