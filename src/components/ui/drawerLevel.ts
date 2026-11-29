import { createContext, useContext, useLayoutEffect, useRef } from "react";

/** Ce qu'un contenu de panneau dit à la croix : revenir d'un niveau, saisie en cours, enregistrement en cours. */
export type DrawerLevel = { back?: () => void; dirty?: boolean; locked?: boolean };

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
