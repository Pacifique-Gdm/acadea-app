import { useEffect, useSyncExternalStore } from "react";

// Messages d'erreur visibles dans une carte : l'en-tête n'écrit pas le même une seconde fois.
const shown = new Map<string, number>();
const listeners = new Set<() => void>();
function change(message: string, step: number) {
  const next = (shown.get(message) ?? 0) + step;
  if (next > 0) shown.set(message, next); else shown.delete(message);
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

export function useDeclareNotice(message: string) {
  useEffect(() => {
    if (!message) return undefined;
    change(message, 1);
    return () => change(message, -1);
  }, [message]);
}

export function useNoticeShown(message: string) {
  return useSyncExternalStore(subscribe, () => shown.has(message), () => false);
}
