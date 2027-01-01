// Départ anticipé noté à la main (Pacifique, 26/12/2026, D4) : heure et motif écrit, mêmes champs pour les élèves et le personnel.
import { useEffect } from "react";
import { DEPARTURE_REASON_MAX, OTHER_REASON, type EarlyDeparture, departuresText } from "../../../api/_lib/earlyDeparture.js";
import { HourMinuteSelect, nowTime } from "../ui/HourMinuteSelect";

/** Un départ ne se note jamais à l'avance : heure future refusée, comme au serveur. */
export const FUTURE_DEPARTURE = "Choisissez une heure qui n'est pas dans le futur.";
export const isFutureDeparture = (date: string, today: string, time: string, now = nowTime()) => date > today || (date === today && time > now);

/** Heure du départ, et motif écrit si le motif choisi est « Autre » ; empilés sous le jour, le statut et le motif. */
export function DepartureFields({ time, reason, other, disabled, onTime, onOther }: {
  time: string; reason: string; other: string; disabled?: boolean; onTime: (value: string) => void; onOther: (value: string) => void;
}) {
  // Par défaut, l'heure actuelle (31/12/2026).
  useEffect(() => { if (!time) onTime(nowTime()); }, [onTime, time]);
  return <div className="grid min-w-0 gap-3" data-depart-champs>
    <HourMinuteSelect legend="Heure du départ" value={time} disabled={disabled} onChange={onTime} />
    {reason === OTHER_REASON && <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-600">Écrire le motif<input className="input min-w-0" maxLength={DEPARTURE_REASON_MAX} value={other} disabled={disabled} onChange={(event) => onOther(event.target.value)} /></label>}
  </div>;
}

/** « Départ anticipé à 10 h 40 (Malade) » sous l'état du jour ; rien s'il n'y a pas de départ. */
export function DepartureText({ departures, gender, className = "" }: { departures?: readonly EarlyDeparture[]; gender?: string | null; className?: string }) {
  return departures?.length ? <span className={`block break-words text-xs font-bold text-amber-800 ${className}`} data-depart-anticipe>{departuresText(departures, gender)}</span> : null;
}
