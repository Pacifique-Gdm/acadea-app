import { ChevronRight, TriangleAlert } from "lucide-react";

const plural = (count: number) => (count >= 2 ? "élèves à placer" : "élève à placer");

/** Rappel de l'Accueil (Administrateur, Secrétaire) : disparaît quand tout est placé. */
export function StudentsToPlaceReminder({ count, onOpen }: { count: number; onOpen: () => void }) {
  if (count <= 0) return null;
  return (
    <button type="button" onClick={onOpen} data-students-to-place-reminder
      className="mb-4 flex w-full min-w-0 items-center gap-3 rounded-lg border border-orange-300 border-l-[6px] border-l-orange-500 bg-orange-50 p-3 text-left text-ink transition hover:bg-orange-100">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-orange-500 text-white"><TriangleAlert className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block break-words font-bold">{count} {plural(count)} dans une sous-classe ou une option</span>
        <span className="block break-words text-sm text-orange-900">Touchez pour les placer. Rien n'est bloqué en attendant.</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-orange-800" aria-hidden="true" />
    </button>
  );
}
