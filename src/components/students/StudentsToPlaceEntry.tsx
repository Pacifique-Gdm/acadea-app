import { useState } from "react";
import { Users } from "lucide-react";
import type { School } from "../../types";
import type { MenuToolTrigger } from "../ui/MenuFamilies";
import type { StudentsToPlaceState } from "../../hooks/useStudentsToPlace";
import { StudentsToPlaceDrawer } from "./StudentsToPlaceDrawer";

export const STUDENTS_TO_PLACE_DESCRIPTION = "Élèves sans classe, sans sous-classe ou sans option : placez-les avant de créer les frais.";

/** Outil « Élèves à placer » : carte du Menu (Administrateur) ou bouton du Menu du Secrétaire, puis le tiroir. */
export function StudentsToPlaceEntry({ school, schoolYearId, placement, trigger, buttonClassName, iconClassName }: {
  school: School;
  schoolYearId: string;
  placement: StudentsToPlaceState;
  trigger?: MenuToolTrigger;
  buttonClassName?: string;
  iconClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!placement.enabled) return null;
  const card = trigger
    ? trigger(() => setOpen(true))
    : <button type="button" onClick={() => setOpen(true)} className={buttonClassName} data-menu-tool="studentsToPlace">
      <span className={iconClassName}><Users className="h-5 w-5" /></span>
      <span className="font-bold text-ink">Élèves à placer</span>
      {placement.count > 0 && <StudentsToPlaceBadge count={placement.count} />}
    </button>;
  return <>
    {card}
    {open && <StudentsToPlaceDrawer school={school} schoolYearId={schoolYearId} placement={placement} onClose={() => setOpen(false)} />}
  </>;
}

export function StudentsToPlaceBadge({ count }: { count: number }) {
  return <span className="ml-1.5 inline-flex min-w-[22px] items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold leading-5 text-white" aria-label={`${count} à placer`} data-menu-tool-badge>{count}</span>;
}
