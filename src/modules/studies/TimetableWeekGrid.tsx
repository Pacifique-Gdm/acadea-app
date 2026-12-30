import { useState } from "react";
import { BLOCKED_HOUR_LABEL } from "./blockedHours";
import { studyDayLabel } from "./studySchedule";
import { ButtonBar } from "../../components/ui/ButtonBar";

export interface TimetableGridCell { kind: "course" | "blocked" | "free"; dayOfWeek: string; startTime: string; endTime: string; title: string; subtitle: string; /** « Enseignant en congé » ou « Enseignant indisponible », cette semaine. */ absence?: string;
  /** Modifier l'horaire publié : étiquette bleue (« Déplacé ») et cours à toucher. */
  tag?: string; onPick?: () => void }

const cellClass = { course: "border-slate-200 bg-white text-ink", blocked: "horaire-bloquee", free: "horaire-libre" };
const hour = (value: string) => value.replace(":", "\u00a0h\u00a0");
const range = (cell: Pick<TimetableGridCell, "startTime" | "endTime">) => `${hour(cell.startTime)}\u00a0–\u00a0${hour(cell.endTime)}`;

/** Absence de l'enseignant à la date de ce cours, dans la semaine en cours (Pacifique, 25/12/2026). */
export function AbsenceTag({ text }: { text: string }) {
  return <span className="mt-1 block w-fit max-w-full break-words rounded bg-amber-100 px-1.5 py-0.5 text-left text-xs font-semibold text-amber-900" data-teacher-absence>{text}</span>;
}

function Cell({ cell }: { cell: TimetableGridCell }) {
  const shown = `min-w-0 break-words rounded border p-2 text-left text-sm ${cellClass[cell.kind]}`;
  const subtitle = cell.kind === "blocked" ? BLOCKED_HOUR_LABEL : cell.kind === "free" ? "Pas de cours" : cell.subtitle;
  if (cell.onPick) return <button type="button" className={shown} onClick={cell.onPick} aria-label={`Déplacer ${cell.title}, ${studyDayLabel(cell.dayOfWeek)}, ${range(cell)}`}><span className="block font-bold">{cell.title}</span><span className="block text-xs opacity-90">{subtitle}</span>{cell.tag && <span className="mt-1 block w-fit max-w-full break-words rounded bg-blue-100 px-1.5 py-0.5 text-xs font-semibold text-blue-900">{cell.tag}</span>}</button>;
  return <div className={shown}><p className="font-bold">{cell.title}</p><p className="text-xs opacity-90">{subtitle}</p>{cell.absence && <AbsenceTag text={cell.absence} />}</div>;
}

/** Couleurs de l'horaire ; affichée dès qu'un horaire montre ses heures réservées ou libres. */
export function TimetableLegend({ free = true }: { free?: boolean }) {
  return <div className={`grid ${free ? "grid-cols-3" : "grid-cols-2"} gap-2 text-left text-xs`} aria-label="Couleurs de l’horaire"><span className="rounded border border-slate-200 bg-white p-2">Cours</span><span className="horaire-bloquee rounded border p-2 font-semibold">Heure réservée</span>{free && <span className="horaire-libre rounded border p-2 font-semibold">Heure libre</span>}</div>;
}

/** Semaine d'une classe : grille entière quand la place suffit, sinon un jour à la fois. */
export function TimetableWeekGrid({ cells, days, label }: { cells: TimetableGridCell[]; days: string[]; label: string }) {
  const [chosenDay, setChosenDay] = useState(days[0] ?? "");
  const day = days.includes(chosenDay) ? chosenDay : days[0] ?? "";
  const slots = [...new Map(cells.map((cell) => [`${cell.startTime}|${cell.endTime}`, { startTime: cell.startTime, endTime: cell.endTime }])).values()]
    .sort((left, right) => left.startTime.localeCompare(right.startTime) || left.endTime.localeCompare(right.endTime));
  const at = (dayOfWeek: string, slot: { startTime: string; endTime: string }) => cells.filter((cell) => cell.dayOfWeek === dayOfWeek && cell.startTime === slot.startTime && cell.endTime === slot.endTime);
  return <div className="horaire-grille min-w-0 rounded border border-slate-200 bg-white p-3" role="region" aria-label={label}>
    <div className="horaire-jour grid gap-2">
      <ButtonBar className="grid gap-1" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>{days.map((item) => <button key={item} type="button" aria-pressed={item === day} aria-label={studyDayLabel(item)} className={`secondary-button min-w-0 justify-center px-0 ${item === day ? "horaire-choisi" : ""}`} onClick={() => setChosenDay(item)}>{studyDayLabel(item).slice(0, 3)}</button>)}</ButtonBar>
      <h3>{studyDayLabel(day)}</h3>
      {slots.filter((slot) => at(day, slot).length).map((slot) => <div key={`${slot.startTime}|${slot.endTime}`} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2"><span className="whitespace-nowrap text-xs text-slate-500">{range(slot)}</span><div className="grid min-w-0 gap-1">{at(day, slot).map((cell, index) => <Cell key={index} cell={cell} />)}</div></div>)}
      {!cells.some((cell) => cell.dayOfWeek === day) && <p className="text-sm text-slate-500">Aucun cours ce jour.</p>}
    </div>
    <div className="horaire-semaine gap-2" style={{ gridTemplateColumns: `6.5rem repeat(${days.length}, minmax(0, 1fr))` }}>
      <span />{days.map((item) => <h3 key={item}>{studyDayLabel(item)}</h3>)}
      {slots.map((slot) => [<span key={`${slot.startTime}|${slot.endTime}`} className="self-center whitespace-nowrap text-xs text-slate-500">{range(slot)}</span>,
        ...days.map((item) => <div key={`${slot.startTime}|${slot.endTime}|${item}`} className="grid min-w-0 gap-1">{at(item, slot).map((cell, index) => <Cell key={index} cell={cell} />)}</div>)])}
    </div>
  </div>;
}
