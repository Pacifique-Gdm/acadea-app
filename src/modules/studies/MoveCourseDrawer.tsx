import { useMemo, useState } from "react";
import { AdminDrawer } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { placeFreeHourText } from "./changeFreeHours";
import type { FreeHourPlacementSetting } from "./freeHourPlacement";
import { className, placesFor, sameSlot, slotText, subjectName, teacherName, type ChangeContext, type CourseSession, type Slot } from "./publishedChange";

/** « Déplacer un cours » : places libres, puis places avec un conflit et leur raison. Rien n'est enregistré ici. */
export function MoveCourseDrawer({ context, sessions, session, placement, onPlace, onClose }: { context: ChangeContext; sessions: readonly CourseSession[]; session: CourseSession; placement?: FreeHourPlacementSetting; onPlace: (slot?: Slot) => void; onClose: () => void }) {
  const { problem } = context, assignment = problem.assignments.find((item) => item.id === session.assignmentId);
  const places = useMemo(() => placesFor(context, sessions, session), [context, sessions, session]);
  // Place des heures libres : un avertissement, jamais un refus.
  const warnings = useMemo(() => places.free.map((item) => placeFreeHourText(problem, sessions, session, item.slot, placement)), [problem, sessions, session, places, placement]);
  const [chosen, setChosen] = useState<Slot | undefined>(() => places.free[0]?.slot);
  if (!assignment) return null;
  const choice = (slot: Slot, reasons: string[]) => {
    const on = sameSlot(slot, chosen);
    return <button key={`${slot.day}|${slot.periodIds[0]}`} type="button" aria-pressed={on} className={`secondary-button justify-start text-left ${on ? "horaire-choisi" : ""}`} onClick={() => setChosen(slot)}>
      <span className="grid min-w-0"><span>{slotText(slot, problem.periods)}</span>{reasons.length > 0 && <span className="text-xs font-normal text-amber-800 dark:text-amber-200">{reasons.join(" ")}</span>}</span></button>;
  };
  return <AdminDrawer title="Déplacer un cours" closeLabel="Fermer le déplacement" onClose={onClose}
    footer={<ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center disabled:cursor-not-allowed disabled:opacity-50" disabled={!session.slot} onClick={() => onPlace(undefined)}>Mettre à replacer</button><button type="button" className="primary-button justify-center disabled:cursor-not-allowed disabled:opacity-50" disabled={!chosen} onClick={() => onPlace(chosen)}>Déplacer ici</button></ButtonBar>}>
    <div><h3>{subjectName(problem, assignment.subjectId)} · {className(problem, assignment.classId)}</h3><p className="note-titre">{teacherName(problem, assignment.teacherId)}</p>
      <p className="note-titre">{session.slot ? <>Place actuelle&nbsp;: {slotText(session.slot, problem.periods)}</> : "Ce cours n’a pas de place pour le moment."}</p>
      {session.size > 1 && <p className="note-titre">Cours de {session.size} heures qui se suivent&nbsp;: il se déplace en entier.</p>}</div>
    <div className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3"><h3>Places libres</h3>
      <p className="note-titre">{places.free.length ? "La classe et l’enseignant sont libres tous les deux à ces heures." : "Aucune heure où la classe et l’enseignant sont libres tous les deux."}{warnings.some(Boolean) ? " Une remarque n’empêche pas de choisir la place." : ""}</p>
      {places.free.length > 0 && <div className="grid gap-2">{places.free.map((item, index) => choice(item.slot, warnings[index] ? [warnings[index]!] : []))}</div>}</div>
    {places.conflicted.length > 0 && <div className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3"><h3>Places avec un conflit</h3>
      <p className="note-titre">Vous pouvez les choisir, mais il faudra régler le conflit avant de publier.</p>
      <div className="grid gap-2">{places.conflicted.map((item) => choice(item.slot, item.reasons))}</div></div>}
    <div className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3"><h3>Places impossibles</h3>
      <p className="note-titre">La récréation, les heures réservées, les jours sans cours et les heures hors de la vacation de la classe ne sont jamais proposés.</p></div>
  </AdminDrawer>;
}
