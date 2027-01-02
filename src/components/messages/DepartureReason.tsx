import { useEffect, useState } from "react";
import { requestDepartureReasons } from "../../services/provisioning";
import type { AppNotification } from "../../types";
import { readReasons, reasonLines, type ReasonState } from "./departureReasonText";

// Motif d'un départ anticipé, pour le parent (Pacifique, 26/12/2026) : il n'est pas dans le message, il est demandé au serveur et n'est
// jamais gardé sur l'appareil. Le retour de la connexion relance la lecture tout seul.
export function DepartureReason({ notification }: { notification: AppNotification }) {
  const [state, setState] = useState<ReasonState>("loading");
  const { id, schoolId } = notification;
  useEffect(() => {
    let active = true;
    const load = () => { setState("loading"); void readReasons({ id, schoolId }, requestDepartureReasons).then((value) => { if (active) setState(value); }); };
    const lost = () => setState((current) => (Array.isArray(current) ? current : "offline"));
    load();
    window.addEventListener("online", load);
    window.addEventListener("offline", lost);
    return () => { active = false; window.removeEventListener("online", load); window.removeEventListener("offline", lost); };
  }, [id, schoolId]);
  return <div className="mt-1" data-motif-depart aria-live="polite">
    {reasonLines(state).map((line) => <p key={line} className="break-words text-sm leading-6 text-slate-600">{line}</p>)}
  </div>;
}
