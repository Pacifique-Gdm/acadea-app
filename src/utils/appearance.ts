// Esthétique point 5 (5/12/2026) : apparence Clair / Sombre / Automatique, choisie dans le Menu.
// Le choix est gardé sur l'appareil (localStorage). « Automatique » (par défaut) suit le réglage de l'appareil.
// La page reçoit html.dark (sombre) ou html.light (clair choisi) ; les PDF restent toujours clairs.
import { useSyncExternalStore } from "react";

export type Appearance = "light" | "dark" | "auto";
export const APPEARANCE_STORAGE_KEY = "acadea-apparence";
export const appearanceChoices: { value: Appearance; label: string }[] = [
  { value: "light", label: "Clair" },
  { value: "dark", label: "Sombre" },
  { value: "auto", label: "Automatique" },
];

const listeners = new Set<() => void>();
let media: MediaQueryList | null = null;

function isAppearance(value: unknown): value is Appearance {
  return value === "light" || value === "dark" || value === "auto";
}

export function readAppearance(): Appearance {
  try {
    const stored = globalThis.localStorage?.getItem(APPEARANCE_STORAGE_KEY);
    return isAppearance(stored) ? stored : "auto";
  } catch {
    return "auto";
  }
}

function deviceIsDark() {
  return Boolean(media?.matches);
}

/** Classes de la page : sombre = html.dark ; clair choisi = html.light ; automatique = selon l'appareil. */
export function applyAppearance(choice: Appearance = readAppearance()) {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  const dark = choice === "dark" || (choice === "auto" && deviceIsDark());
  root.classList.toggle("dark", dark);
  root.classList.toggle("light", choice === "light");
  root.style.colorScheme = dark ? "dark" : "light";
  const meta = globalThis.document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    if (!meta.dataset.lightColor) meta.dataset.lightColor = meta.content;
    meta.content = dark ? "#0f172a" : meta.dataset.lightColor;
  }
}

export function setAppearance(choice: Appearance) {
  try { globalThis.localStorage?.setItem(APPEARANCE_STORAGE_KEY, choice); } catch { /* stockage refusé : le choix vaut pour cette visite */ }
  current = choice;
  applyAppearance(choice);
  for (const listener of listeners) listener();
}

let current: Appearance = "auto";

/** Au démarrage : applique le choix gardé et suit l'appareil quand le choix est « Automatique ». */
export function initAppearance() {
  current = readAppearance();
  media = globalThis.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
  media?.addEventListener?.("change", () => { if (current === "auto") applyAppearance("auto"); });
  applyAppearance(current);
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => current,
    () => "auto",
  );
}
