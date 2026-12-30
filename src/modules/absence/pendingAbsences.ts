import { useEffect, useSyncExternalStore } from "react";
import { requestStudentAbsences } from "../../services/provisioning";
import { readStaffChildrenRefresh as readHeaderRefresh, subscribeStaffChildrenRefresh as subscribeHeaderRefresh } from "../../services/staffChildren";

/** Nombre de demandes en attente (Menu et page Présence) : une seule lecture partagée ; vidé avec la page, jamais gardé sur l'appareil. */
const counts = new Map<string, number>();
const listeners = new Set<() => void>();
/** Augmente quand une réponse change des présences : la fiche de présence est alors relue. */
let changes = 0;
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const keyOf = (schoolId: string, uid: string) => `${schoolId}|${uid}`;

export function setPendingAbsences(schoolId: string, uid: string, count: number) { counts.set(keyOf(schoolId, uid), count); emit(); }
export function absencesChanged() { changes += 1; emit(); }
export const useAbsenceChanges = () => useSyncExternalStore(subscribe, () => changes, () => 0);

export function usePendingAbsences(schoolId: string, uid: string, enabled = true) {
  const headerRefresh = useSyncExternalStore(subscribeHeaderRefresh, readHeaderRefresh, readHeaderRefresh);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    // Ce nombre est une aide : en cas d'échec rien ne s'affiche, et l'outil dit lui-même ce qui ne va pas.
    requestStudentAbsences(schoolId, { countOnly: true }).then((view) => { if (active) setPendingAbsences(schoolId, uid, view.pending ?? 0); }).catch(() => undefined);
    return () => { active = false; };
  }, [enabled, schoolId, uid, headerRefresh]);
  return useSyncExternalStore(subscribe, () => counts.get(keyOf(schoolId, uid)) ?? 0, () => 0);
}
