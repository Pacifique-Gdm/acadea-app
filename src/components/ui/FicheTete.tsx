import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Nom de la fiche, jamais coupé. S'il prend plus de deux lignes, il passe à 15 px (Pacifique, 30/12/2026) : taille dans titres.css.
 * S'il tient sur une ligne (« data-nom-court » sur le haut de fiche), chaque information prend sa propre ligne : pas de grand vide à droite. */
function NomFiche({ nom, balise: Balise }: { nom: string; balise: "h1" | "h2" | "h3" }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const titre = ref.current;
    if (!titre) return;
    const mesurer = () => {
      titre.removeAttribute("data-nom-long");
      const ligne = parseFloat(getComputedStyle(titre).lineHeight);
      titre.closest("[data-fiche-tete]")?.toggleAttribute("data-nom-court", titre.offsetHeight < 1.5 * ligne);
      if (titre.offsetHeight > 2.5 * parseFloat(getComputedStyle(titre).lineHeight)) titre.setAttribute("data-nom-long", "");
    };
    mesurer();
    if (typeof ResizeObserver === "undefined") return;
    let largeur = titre.offsetWidth, image = 0;
    const observer = new ResizeObserver(() => {
      if (titre.offsetWidth === largeur) return;
      largeur = titre.offsetWidth;
      cancelAnimationFrame(image);
      image = requestAnimationFrame(mesurer);
    });
    observer.observe(titre);
    return () => { cancelAnimationFrame(image); observer.disconnect(); };
  }, [nom]);
  return <Balise ref={ref} className="titre-fenetre">{nom}</Balise>;
}

/** Haut d'une fiche (élève, membre du personnel ; Pacifique, 30/12/2026). À gauche : photo ou initiale, puis le statut juste dessous,
 * exactement de la même largeur ; rien d'autre sous la photo. À droite : nom et informations ; la croix reste seule en haut à droite.
 * Le bloc de gauche va jusqu'au bas de la carte : la photo grandit avec le texte, sans être déformée.
 * La croix est posée par l'écran ; sa place, plus 8 px, est réservée dans le texte : le nom ne passe jamais dessous et ne la touche pas.
 * Le bloc de droite a exactement la hauteur de la photo et du statut réunis : le nom commence en haut de la photo, la dernière ligne
 * finit au bas du statut (les petites marges négatives retirent l'interligne au-dessus du nom et sous la dernière ligne).
 * Informations : le point est devant chacune et disparaît quand elle commence une ligne. */
export function FicheTete({ photo, nom, balise, infos, statut, archive }: { photo: ReactNode; nom: string; balise: "h1" | "h2" | "h3"; infos: ReactNode; statut: string; archive: boolean }) {
  return <div className="group/fiche relative flex min-w-0 flex-1 items-stretch gap-2 min-[360px]:gap-3" data-fiche-tete>
    <div className="flex w-[3.25rem] shrink-0 flex-col gap-0.5 min-[360px]:w-16">
      <div className="relative flex min-h-14 flex-1 items-center justify-center overflow-hidden rounded bg-slate-100 text-xl font-bold text-ink" data-fiche-photo>{photo}</div>
      <span className={`block h-5 shrink-0 whitespace-nowrap rounded text-center text-xs font-semibold leading-5 ${archive ? "bg-slate-200 text-slate-700" : "bg-mint/10 text-mint"}`} data-fiche-statut>{statut}</span>
    </div>
    <div className="-mb-0.5 -mt-1 flex min-w-0 flex-1 flex-col has-[[data-nom-long]]:-mt-0.5" data-fiche-infos>
      <div className="flow-root min-w-0">
        <span className="float-right h-9 w-10" aria-hidden="true" />
        <NomFiche nom={nom} balise={balise} />
      </div>
      <div className="mt-auto flex min-w-0 flex-col overflow-hidden pt-1 group-data-[nom-court]/fiche:flex-1 group-data-[nom-court]/fiche:pt-0">
        <div className="-ml-4 flex min-w-0 flex-wrap items-center gap-y-1 group-data-[nom-court]/fiche:flex-1 group-data-[nom-court]/fiche:flex-col group-data-[nom-court]/fiche:flex-nowrap group-data-[nom-court]/fiche:items-start group-data-[nom-court]/fiche:justify-between [&>*:only-child]:mt-auto text-sm text-slate-600 [&>*]:relative [&>*]:min-w-0 [&>*]:break-words [&>*]:pl-4 [&>*]:before:absolute [&>*]:before:left-1.5 [&>*]:before:content-['·']">{infos}</div>
      </div>
    </div>
  </div>;
}
