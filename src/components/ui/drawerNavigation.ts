// Onglets à gauche (4/12/2026) : sur ordinateur, la colonne des onglets reste cliquable quand un drawer est ouvert.
// Cliquer sur un onglet ferme les drawers ouverts puis ouvre l'onglet ; si une saisie est en cours,
// la confirmation « Abandonner la saisie ? » du drawer s'affiche d'abord.

export type OpenDrawer = {
  /** Saisie en cours dans ce drawer. */
  isDirty: () => boolean;
  /** Enregistrement ou suppression en cours : on ne quitte pas. */
  isBlocked: () => boolean;
  /** Ferme ce drawer. */
  leave: () => void;
  /** Affiche « Abandonner la saisie ? » ; « Abandonner » lance `proceed`. */
  confirm: (proceed: () => void) => void;
};

const openDrawers: OpenDrawer[] = [];

export function registerOpenDrawer(drawer: OpenDrawer): () => void {
  openDrawers.push(drawer);
  return () => {
    const index = openDrawers.indexOf(drawer);
    if (index >= 0) openDrawers.splice(index, 1);
  };
}

/** Ferme tous les drawers ouverts (du dernier ouvert au premier), puis lance `next`. */
export function leaveDrawersThen(next: () => void): void {
  if (openDrawers.length === 0) {
    next();
    return;
  }
  const newestFirst = [...openDrawers].reverse();
  if (newestFirst.some((drawer) => drawer.isBlocked())) return;
  const closeAll = () => {
    newestFirst.forEach((drawer) => drawer.leave());
    next();
  };
  const dirty = newestFirst.find((drawer) => drawer.isDirty());
  if (dirty) dirty.confirm(closeAll);
  else closeAll();
}
