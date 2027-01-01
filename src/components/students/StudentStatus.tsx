import type { Student } from "../../types";
import { isArchivedStudent } from "../../utils/studentUtils";

/** Statut d'un élève dans une liste (décision de Pacifique, 31/12/2026 : plus de colonne « Archivage ») : « Actif », ou « Archivé »
 * avec dessous, en petit, le motif et le jour. `archivedAt` : date déjà écrite en français ; l'heure reste dans la fiche.
 * Écran seulement : un motif de départ n'est jamais écrit dans un PDF. */
export function StudentStatus({ student, archivedAt }: { student: Student; archivedAt: string }) {
  if (!isArchivedStudent(student)) return <span className="inline-block whitespace-nowrap rounded bg-mint/10 px-2 py-1 text-xs font-semibold text-mint">Actif</span>;
  const day = archivedAt.split(" à")[0];
  return <div className="min-w-[10rem] max-w-[260px] text-xs" data-statut-archive>
    <span className="inline-block whitespace-nowrap rounded bg-slate-200 px-2 py-1 font-semibold text-slate-700">Archivé</span>
    <span className="mt-1 block whitespace-normal break-words text-slate-600">{student.exitReasonDetails || student.exitReason || "Motif non renseigné"}{day && <> · <span className="whitespace-nowrap">{day}</span></>}</span>
  </div>;
}
