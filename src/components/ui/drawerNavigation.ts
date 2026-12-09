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

/** La page sous les drawers (9/12/2026) : du texte tapé y serait perdu en changeant d'onglet. */
export type PageInput = { isDirty: () => boolean; confirm: (proceed: () => void) => void };
let pageInput: PageInput | null = null;

/** Branche la page (une seule barre d'onglets à la fois) ; rend la fonction qui la débranche. */
export function registerPageInput(page: PageInput): () => void {
  pageInput = page;
  return () => { if (pageInput === page) pageInput = null; };
}

/**
 * Ferme tous les drawers ouverts (du dernier ouvert au premier), puis lance `next`.
 * Une seule question « Abandonner la saisie ? » : celle du drawer en saisie, sinon celle de la page.
 */
export function leaveDrawersThen(next: () => void, page: PageInput | null = pageInput): void {
  const newestFirst = [...openDrawers].reverse();
  if (newestFirst.some((drawer) => drawer.isBlocked())) return;
  const closeAll = () => {
    newestFirst.forEach((drawer) => drawer.leave());
    next();
  };
  const dirty = newestFirst.find((drawer) => drawer.isDirty());
  if (dirty) dirty.confirm(closeAll);
  else if (page?.isDirty()) page.confirm(closeAll);
  else closeAll();
}
