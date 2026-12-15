/** Liste des brouillons présente à l'écran (en-tête) : permet de l'ouvrir depuis l'avertissement de déconnexion. */
let opener: (() => void) | null = null;

export function registerOfflineQueueOpener(open: () => void): () => void {
  opener = open;
  return () => { if (opener === open) opener = null; };
}

export const canOpenOfflineQueue = () => opener !== null;
export const openOfflineQueue = () => opener?.();
