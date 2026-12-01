import { useEffect, useRef } from "react";
import { doc, onSnapshot, type Firestore } from "@firebase/firestore";
import { db } from "../firebase";

/** Version 1.15.2 : compteur de changements tenu par le serveur, un document par école et par année. */
export const changeCounterPath = (schoolId: string, schoolYearId: string) => `feeAllocationChangeCounters/${schoolId}__${schoolYearId}`;
export type CounterScope = { schoolId: string; schoolYearId: string };

/**
 * Décide s'il faut recharger : jamais au premier relevé d'un compteur (les montants affichés viennent d'être
 * vérifiés à l'ouverture), puis seulement quand la valeur d'un compteur change.
 */
export function counterChanged(seen: Map<string, number>, key: string, count: number): boolean {
  const previous = seen.get(key);
  seen.set(key, count);
  return previous !== undefined && previous !== count;
}

/** Lot lectures 3, étape 5 : retrouve l'école et l'année d'un compteur (`école__année`). */
export function counterScopeOf(id: string): CounterScope | undefined {
  const index = id.indexOf("__");
  return index > 0 && index < id.length - 2 ? { schoolId: id.slice(0, index), schoolYearId: id.slice(index + 2) } : undefined;
}

/** Écoute les compteurs des écoles affichées ; `onChange` n'est appelé que lorsqu'un compteur bouge,
 * avec l'école et l'année de ce compteur. */
export function useAllocationChangeCounters(scopes: CounterScope[], onChange: (scope?: CounterScope) => void, database: unknown = db) {
  const callback = useRef(onChange);
  callback.current = onChange;
  const key = scopes.map((s) => `${s.schoolId}__${s.schoolYearId}`).sort().join("|");
  useEffect(() => {
    if (!database || !key) return;
    const seen = new Map<string, number>();
    const store = database as unknown as Firestore;
    const stops = key.split("|").map((id) => onSnapshot(doc(store, "feeAllocationChangeCounters", id), (snapshot) => {
      const count = Number(snapshot.data()?.count ?? 0);
      if (counterChanged(seen, id, count)) callback.current(counterScopeOf(id));
    }, () => { /* Compteur indisponible : le drawer garde ses montants et l'actualisation manuelle reste possible. */ }));
    return () => stops.forEach((stop) => stop());
  }, [key, database]);
}
