// Heure en deux listes côte à côte, « Heure » et « Minutes » (Pacifique, 31/12/2026) : l'horloge d'Android dépassait de l'écran et
// son bouton « Définir » était coupé. Même valeur qu'avant : « 10:40 ».
import { useState } from "react";
import { ButtonBar } from "./ButtonBar";

const pad = (value: number) => String(value).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, index) => pad(index));
const MINUTES = Array.from({ length: 60 }, (_, index) => pad(index));

/** L'heure de l'appareil, « 10:40 ». */
export const nowTime = (now = new Date()) => `${pad(now.getHours())}:${pad(now.getMinutes())}`;

/** Début et fin : l'un sous l'autre au téléphone ; côte à côte ensuite, à gauche, sans s'étirer sur tout l'écran. */
export const HOUR_PAIR = "grid min-w-0 gap-3 sm:grid-cols-[repeat(2,minmax(0,14rem))]";

const NOTHING = { hour: "", minute: "" };

/**
 * `optional` (01/01/2027) : l'heure peut manquer. Les listes ont alors un choix vide « -- », l'heure actuelle n'est jamais proposée à la place
 * d'une heure absente, et rien n'est transmis tant que l'heure ET les minutes ne sont pas choisies. `label` : nom complet lu à voix haute.
 */
export function HourMinuteSelect({ legend, label = legend, value, optional = false, disabled, onChange }: { legend: string; label?: string; value: string; optional?: boolean; disabled?: boolean; onChange: (value: string) => void }) {
  // Une seule des deux listes est choisie : gardé ici, pas encore une heure.
  const [half, setHalf] = useState(NOTHING);
  const [savedHour = "", savedMinute = ""] = (value || (optional ? "" : nowTime())).split(":");
  const hour = savedHour ? savedHour.padStart(2, "0") : half.hour, minute = savedMinute || half.minute;
  const pick = (next: typeof NOTHING) => {
    const complete = Boolean(next.hour && next.minute), time = complete ? `${next.hour}:${next.minute}` : "";
    setHalf(complete ? NOTHING : next);
    if (time !== value) onChange(time);
  };
  const missing = !disabled && Boolean(hour) !== Boolean(minute);
  return <div role="group" aria-label={label} className="grid min-w-0 content-start gap-1 text-sm font-semibold text-slate-600" data-heure-minutes>
    <span>{legend}</span>
    <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
      <label className="grid min-w-0 gap-1 text-xs">Heure<select aria-label="Heure" className="input min-w-0 w-full" value={hour} disabled={disabled} onChange={(event) => pick({ hour: event.target.value, minute })}>{optional && <option value="">--</option>}{HOURS.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="grid min-w-0 gap-1 text-xs">Minutes<select aria-label="Minutes" className="input min-w-0 w-full" value={minute} disabled={disabled} onChange={(event) => pick({ hour, minute: event.target.value })}>{optional && <option value="">--</option>}{MINUTES.map((item) => <option key={item}>{item}</option>)}</select></label>
    </ButtonBar>
    {missing && <span className="text-xs font-normal text-amber-800" data-heure-incomplete>{hour ? "Choisissez aussi les minutes." : "Choisissez aussi l'heure."}</span>}
  </div>;
}
