import type { ReactNode } from "react";

/** Haut d'une fiche (élève, membre du personnel ; Pacifique, 30/12/2026). À gauche : photo ou initiale, puis le statut juste dessous,
 * exactement de la même largeur ; rien d'autre sous la photo. À droite : nom et informations ; la croix reste seule en haut à droite.
 * Le bloc de gauche va jusqu'au bas de la carte : la photo grandit avec le texte, sans être déformée.
 * La croix est posée par l'écran ; sa place, plus 8 px, est réservée dans le texte : le nom ne passe jamais dessous et ne la touche pas.
 * Informations : le point est devant chacune et disparaît quand elle commence une ligne. */
export function FicheTete({ photo, titre, infos, statut, archive }: { photo: ReactNode; titre: ReactNode; infos: ReactNode; statut: string; archive: boolean }) {
  return <div className="relative flex min-w-0 flex-1 items-stretch gap-2 min-[360px]:gap-3" data-fiche-tete>
    <div className="flex w-[3.25rem] shrink-0 flex-col gap-0.5 min-[360px]:w-16">
      <div className="relative flex min-h-14 flex-1 items-center justify-center overflow-hidden rounded bg-slate-100 text-xl font-bold text-ink" data-fiche-photo>{photo}</div>
      <span className={`block h-5 shrink-0 whitespace-nowrap rounded text-center text-xs font-semibold leading-5 ${archive ? "bg-slate-200 text-slate-700" : "bg-mint/10 text-mint"}`} data-fiche-statut>{statut}</span>
    </div>
    <div className="min-w-0 flex-1 self-center" data-fiche-infos>
      <span className="float-right h-8 w-10" aria-hidden="true" />
      {titre}
      <div className="mt-1 overflow-hidden">
        <div className="-ml-4 flex min-w-0 flex-wrap items-center gap-y-1 text-sm text-slate-600 [&>*]:relative [&>*]:min-w-0 [&>*]:break-words [&>*]:pl-4 [&>*]:before:absolute [&>*]:before:left-1.5 [&>*]:before:content-['·']">{infos}</div>
      </div>
    </div>
  </div>;
}
