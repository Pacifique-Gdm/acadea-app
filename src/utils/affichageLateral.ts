// Lot 5 (décision de Pacifique, 17/12/2026) : appareil tourné à l'horizontale = AFFICHAGE ORDINATEUR, menu sur le côté,
// sans barre du bas. Règle de bascule :
// - menu latéral quand (vraie orientation paysage ET largeur ≥ 600 px) OU largeur ≥ 1024 px ;
// - sinon, affichage téléphone (téléphone en vertical, tablette en vertical 768×1024).
// Entre 600 et 1023 px à l'horizontale, la page porte la classe `acadea-lateral` : les styles de l'ordinateur s'y appliquent
// (postcss.affichageLateral.cjs) avec un menu latéral plus étroit (styles/lateral.css). À 1024 px et plus, les styles de
// l'ordinateur s'appliquent déjà par la largeur : aucune classe n'est posée.
// Le clavier à l'écran ne fait JAMAIS basculer : on suit la VRAIE orientation de l'appareil (screen.orientation), pas la
// zone visible (qui devient plus large que haute quand le clavier s'ouvre sur une tablette en vertical).
// Pivoter ne démonte rien : seule une classe change sur <html>, l'arbre React reste le même.
import { useSyncExternalStore } from "react";

export const LATERAL_CLASS = "acadea-lateral";
export const LATERAL_MIN_WIDTH = 600;
export const DESKTOP_MIN_WIDTH = 1024;

type Orientationish = {
  screen?: { orientation?: { type?: string } | null; width?: number; height?: number };
  orientation?: unknown;
};

/** Vraie orientation de l'appareil : l'écran, jamais la zone visible (le clavier ne compte pas). */
export function isDeviceLandscape(source: Orientationish = globalThis as Orientationish): boolean {
  const type = source.screen?.orientation?.type;
  if (typeof type === "string" && type) return type.startsWith("landscape");
  // Anciens Safari : window.orientation vaut 90 ou -90 à l'horizontale.
  if (typeof source.orientation === "number") return Math.abs(source.orientation) === 90;
  const width = source.screen?.width ?? 0, height = source.screen?.height ?? 0;
  return width > height;
}

/** Vrai quand le menu latéral s'affiche grâce à l'orientation (600 à 1023 px à l'horizontale). */
export function isLateralLayout(width: number, landscape: boolean): boolean {
  return landscape && width >= LATERAL_MIN_WIDTH && width < DESKTOP_MIN_WIDTH;
}

let current = false;
const listeners = new Set<() => void>();

function compute() {
  if (typeof window === "undefined") return false;
  return isLateralLayout(window.innerWidth, isDeviceLandscape());
}

function apply() {
  const next = compute();
  if (typeof document !== "undefined") document.documentElement.classList.toggle(LATERAL_CLASS, next);
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
}

let started = false;
/** À appeler une fois, avant le premier rendu : la bonne disposition dès le premier affichage. */
export function startLateralLayout() {
  if (started || typeof window === "undefined") return;
  started = true;
  current = compute();
  document.documentElement.classList.toggle(LATERAL_CLASS, current);
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", apply);
  (screen.orientation as { addEventListener?: (name: string, fn: () => void) => void } | undefined)?.addEventListener?.("change", apply);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Vrai quand l'appareil est à l'horizontale entre 600 et 1023 px (affichage ordinateur, menu latéral étroit). */
export function useLateralLayout() {
  return useSyncExternalStore(subscribe, () => current, () => false);
}
