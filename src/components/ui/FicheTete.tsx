import type { ReactNode } from "react";

/** Haut d'une fiche (élève, membre du personnel ; Pacifique, 30/12/2026). Photo ou initiale à gauche, à la hauteur du texte et sans
 * être déformée ; nom et informations à droite ; statut dans la colonne de la croix, exactement de sa largeur (w-11).
 * La place de cette colonne est réservée dans le texte : le nom ne passe jamais dessous, et elle ne pousse rien vers le bas.
 * Informations : le point est devant chacune et disparaît quand elle commence une ligne. */
export function FicheTete({ photo, titre, infos, statut, archive, croix }: { photo: ReactNode; titre: ReactNode; infos: ReactNode; statut: string; archive: boolean; croix?: ReactNode }) {
  return <div className="relative flex min-w-0 flex-1 items-stretch gap-3" data-fiche-tete>
    <div className="relative flex w-14 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 text-xl font-bold text-ink min-[360px]:w-16 sm:w-14" data-fiche-photo>{photo}</div>
    <div className="min-h-[3.25rem] min-w-0 flex-1" data-fiche-infos>
      <span className="float-right h-[3.25rem] w-[3.125rem]" aria-hidden="true" />
      {titre}
      <div className="mt-1 overflow-hidden">
        <div className="-ml-4 flex min-w-0 flex-wrap items-center gap-y-1 text-sm text-slate-600 [&>*]:relative [&>*]:min-w-0 [&>*]:break-words [&>*]:pl-4 [&>*]:before:absolute [&>*]:before:left-1.5 [&>*]:before:content-['·']">{infos}</div>
      </div>
    </div>
    {croix}
    <span className={`absolute right-0 top-[2.125rem] block h-[1.125rem] w-11 whitespace-nowrap rounded text-center text-[11px] font-semibold leading-[1.125rem] ${archive ? "bg-slate-200 text-slate-700" : "bg-mint/10 text-mint"}`} data-fiche-statut>{statut}</span>
  </div>;
}

/** Croix d'une fiche : même largeur que le statut. */
export const ficheCroixClass = "inline-flex h-8 w-11 items-center justify-center";
