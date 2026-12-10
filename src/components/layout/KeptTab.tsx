import { useLayoutEffect, type ReactNode } from "react";
import { PhoneBackVisibleContext } from "../ui/phoneBack";
import { showKeptTab } from "../ui/typedFields";

/** Lot 19 : onglets gardés pendant toute la session. Un onglet n'est construit qu'à sa
 * première ouverture ; ensuite il reste en place, simplement masqué, avec ses données
 * et ses écoutes : y revenir n'entraîne aucun nouveau chargement. */
export function KeptTab({ id, active, visited, children }: { id: string; active: string; visited: readonly string[]; children: ReactNode }) {
  const shown = id === active && visited.includes(id);
  // Onglet gardé affiché : le quitter ne perd aucun texte tapé, donc pas de « Abandonner la saisie ? » (9/12/2026).
  useLayoutEffect(() => (shown ? showKeptTab() : undefined), [shown]);
  if (!visited.includes(id)) return null;
  // Onglet visible : « contents » pour ne rien changer à la mise en page (les enfants restent
  // des éléments de la grille parente). Onglet masqué : attribut hidden seul (display: none).
  // Caché, il ne capte jamais le retour du téléphone.
  const content = <PhoneBackVisibleContext.Provider value={id === active}>{children}</PhoneBackVisibleContext.Provider>;
  return id === active ? <div className="contents">{content}</div> : <div hidden>{content}</div>;
}
