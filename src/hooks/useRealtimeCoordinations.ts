import { useTrackLoading } from "../components/ui/loadFailures";
import { useEffect, useState } from "react";
import { collection, onSnapshot, type Firestore } from "@firebase/firestore";
import { db } from "../firebase";
import { useLoadRetry } from "./useLoadRetry";
import type { Coordination } from "../types";

export function subscribeToRealtimeCoordinations(
  database: Firestore | null,
  onData: (coordinations: Coordination[]) => void,
  onError: (message: string) => void,
) {
  if (!database) return undefined;
  return onSnapshot(
    collection(database, "coordinations"),
    (snapshot) => {
      onData(snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Coordination)).sort((a, b) => a.name.localeCompare(b.name, "fr")));
      onError("");
    },
    () => onError("Impossible de charger les Coordinations."),
  );
}

export function useRealtimeCoordinations() {
  const [coordinations, setCoordinations] = useState<Coordination[]>([]);
  // Lot SA-3 : vrai seulement après la première réponse, pour ne jamais afficher « 0 » provisoire.
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const { token, retry } = useLoadRetry(Boolean(error));
  useTrackLoading(!loaded && !error);
  useEffect(() => subscribeToRealtimeCoordinations(db as Firestore | null, (items) => { setCoordinations(items); setLoaded(true); }, setError), [token]);
  return { coordinations, loaded, error, retry };
}
