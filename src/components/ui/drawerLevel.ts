import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { usePhoneBack } from "./phoneBack";

/**
 * Ce qu'un contenu de panneau dit à la croix : revenir d'un niveau, saisie en cours, enregistrement en cours.
 * `above` : petite fenêtre ou confirmation posée par-dessus le contenu (voir `useBackLevel`) ; elle se ferme
 * la première, seule, sans question.
 */
export type DrawerLevel = { back?: () => void; dirty?: boolean; locked?: boolean; above?: boolean };

export type DrawerLevelRegistry = {
  add: (level: { current: DrawerLevel }) => () => void;
  lock: () => () => void;
};

export const DrawerLevelContext = createContext<DrawerLevelRegistry | null>(null);

/** Sans panneau autour (page simple), ne fait rien. */
export function useDrawerLevel(level: DrawerLevel) {
  const registry = useContext(DrawerLevelContext);
  const ref = useRef(level);
  useLayoutEffect(() => { ref.current = level; });
  useLayoutEffect(() => registry?.add(ref), [registry]);
  useLayoutEffect(() => (level.locked ? registry?.lock() : undefined), [registry, level.locked]);
}

/**
 * Retour en arrière, un seul niveau (23/12/2026, demande de Pacifique) : une petite fenêtre ou une confirmation
 * ouverte compte comme un niveau de plus. Dans un tiroir, la croix ✕ du tiroir, Échap et le Retour du téléphone
 * la ferment elle seule (le tiroir reste ouvert) ; hors tiroir, le Retour du téléphone la ferme.
 * Rend la fonction à donner à « Annuler » et à sa propre croix : le même chemin que le Retour.
 */
export function useBackLevel(open: boolean, close: () => void, losesInput?: () => boolean) {
  const registry = useContext(DrawerLevelContext);
  useDrawerLevel({ back: open ? close : undefined, above: true });
  const ask = usePhoneBack(open && !registry, close, "fenetre", losesInput);
  return registry ? close : ask;
}

/** Même chose que `useBackLevel`, posé dans le JSX juste à côté de la confirmation (à l'intérieur du tiroir). */
export function BackLevel({ open = true, close }: { open?: boolean; close: () => void }) {
  useBackLevel(open, close);
  return null;
}

/**
 * Ce que font la croix ✕, Échap et le Retour du téléphone d'un tiroir, du plus haut niveau au plus bas :
 * 1. une petite fenêtre ou confirmation posée dessus (la dernière) ; 2. le retour d'un niveau donné par le contenu ;
 * 3. le bouton « Annuler » d'un formulaire ouvert dans le tiroir ; 4. sinon, fermer le tiroir.
 */
export function chooseDrawerClose(levels: DrawerLevel[], hasCancel: () => boolean):
  { kind: "above" | "back"; run: () => void } | { kind: "cancel" | "leave" } {
  const above = levels.filter((level) => level.above && level.back).at(-1)?.back;
  if (above) return { kind: "above", run: above };
  const back = levels.find((level) => !level.above && level.back)?.back;
  if (back) return { kind: "back", run: back };
  return hasCancel() ? { kind: "cancel" } : { kind: "leave" };
}
