/**
 * Petit lot d'affichage 1.53.1 : dans un nom « Rubrique ↳ Ligne ↳↳ Sous-ligne », le caractère « ↳ » de la police
 * ressemble à « ↳, » en petit. Chaque flèche est dessinée nette en image de fond ; le texte « ↳ » reste dessous
 * (invisible) pour la lecture d'écran, la copie et les vérifications.
 */
const ARROW = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" fill="none" stroke="#64748b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 1.5v6h7M7 5l2.5 2.5L7 10"/></svg>')}")`;

export function TreeArrowName({ text }: { text: string }) {
  return <>{text.split(/(↳↳|↳)/).map((part, index) => part === "↳" || part === "↳↳"
    ? <span key={index} data-tree-arrow className="inline-block h-[1em] overflow-hidden whitespace-nowrap align-middle leading-none text-transparent"
      style={{ width: part === "↳" ? "0.9em" : "1.8em", backgroundImage: part === "↳" ? ARROW : `${ARROW}, ${ARROW}`, backgroundRepeat: "no-repeat",
        backgroundSize: "0.85em 0.85em", backgroundPosition: part === "↳" ? "center" : "left center, right center" }}>{part}</span>
    : part)}</>;
}
