// Heure en deux listes côte à côte, « Heure » et « Minutes » (Pacifique, 31/12/2026) : l'horloge d'Android dépassait de l'écran et
// son bouton « Définir » était coupé. Même valeur qu'avant : « 10:40 ».
import { ButtonBar } from "./ButtonBar";

const pad = (value: number) => String(value).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, index) => pad(index));
const MINUTES = Array.from({ length: 60 }, (_, index) => pad(index));

/** L'heure de l'appareil, « 10:40 ». */
export const nowTime = (now = new Date()) => `${pad(now.getHours())}:${pad(now.getMinutes())}`;

export function HourMinuteSelect({ legend, value, disabled, onChange }: { legend: string; value: string; disabled?: boolean; onChange: (value: string) => void }) {
  const [hour, minute] = (value || nowTime()).split(":");
  return <div role="group" aria-label={legend} className="grid min-w-0 gap-1 text-sm font-semibold text-slate-600" data-heure-minutes>
    <span>{legend}</span>
    <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
      <label className="grid min-w-0 gap-1 text-xs">Heure<select aria-label="Heure" className="input min-w-0 w-full" value={hour} disabled={disabled} onChange={(event) => onChange(`${event.target.value}:${minute}`)}>{HOURS.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="grid min-w-0 gap-1 text-xs">Minutes<select aria-label="Minutes" className="input min-w-0 w-full" value={minute} disabled={disabled} onChange={(event) => onChange(`${hour}:${event.target.value}`)}>{MINUTES.map((item) => <option key={item}>{item}</option>)}</select></label>
    </ButtonBar>
  </div>;
}
