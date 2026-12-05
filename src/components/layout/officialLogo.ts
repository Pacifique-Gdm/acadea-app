import { useSyncExternalStore } from "react";

// Logo officiel Acadéa (le même que la page de connexion : réglé par le Super admin, `loginLogoUrl`).
// App le publie ici dès qu'il est lu ; la barre du haut (au-dessus de la colonne des onglets) l'affiche.
export const DEFAULT_OFFICIAL_LOGO = "/acadea-icon.png";

let officialLogoUrl = "";
const listeners = new Set<() => void>();

export function setOfficialLogoUrl(url: string) {
  if (url === officialLogoUrl) return;
  officialLogoUrl = url;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useOfficialLogoUrl() {
  return useSyncExternalStore(subscribe, () => officialLogoUrl, () => officialLogoUrl);
}
