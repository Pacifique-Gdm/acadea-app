import type { ReactNode } from "react";
import type { StudentAbsence, StudentAbsenceStatus } from "../../services/provisioning";
import { datesLine, daysList, reasonText, STATUS_LABEL, traceLines } from "./absenceView";

const PILL: Record<StudentAbsenceStatus, string> = { pending: "border-amber-200 bg-amber-50 text-amber-900", validated: "border-emerald-200 bg-emerald-50 text-emerald-800", refused: "border-red-200 bg-red-50 text-red-800", cancelled: "border-slate-200 bg-slate-100 text-slate-700", revoked: "border-slate-200 bg-slate-100 text-slate-700" };

/** Une demande : la même carte pour le parent, les directeurs et l'Administrateur. `children` : les boutons permis. */
export function AbsenceCard({ item, parent = false, timeZone, children }: { item: StudentAbsence; parent?: boolean; timeZone: string; children?: ReactNode }) {
  return <article className="grid min-w-0 content-start gap-2 rounded border border-slate-300 bg-white p-3 text-sm text-ink sm:p-4" data-absence-card={item.status}>
    <div className="flex min-w-0 items-start justify-between gap-2">
      <div className="min-w-0"><h3>{item.studentName}</h3>{item.className && <p className="note-titre">{item.className}</p>}</div>
      <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${PILL[item.status]}`}>{STATUS_LABEL[item.status]}</span>
    </div>
    <div className="min-w-0"><p className="font-bold">{datesLine(item)}</p><p>Motif : {reasonText(item)}</p></div>
    {item.refusal && <p className={parent ? "rounded border border-red-200 bg-red-50 p-2 text-red-800" : "text-slate-600"}><span className="block font-semibold">Raison du refus :</span>{item.refusal}</p>}
    {Boolean(item.presentDays?.length) && <p className="text-slate-600">L'élève a pointé {daysList(item.presentDays!)} : il est compté présent {item.presentDays!.length > 1 ? "ces jours-là" : "ce jour-là"}.</p>}
    {children}
    {/* Pacifique, 25/12/2026 : ces lignes restent à gauche, jamais justifiées. */}
    <p data-texte-non className="break-words border-t border-slate-200 pt-2 text-left text-xs text-slate-600" data-absence-trace>{traceLines(item, { parent, timeZone }).map((line) => <span key={line} className="block">{line}</span>)}</p>
  </article>;
}
export const CARD_GRID = "grid min-w-0 items-start gap-3 md:grid-cols-2 lg:grid-cols-3";
