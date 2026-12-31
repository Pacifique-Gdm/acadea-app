// Rangées de boutons et de filtres (règle permanente de Pacifique, 30/12/2026) : UNE SEULE ligne à toutes les largeurs ; si la place
// manque, la rangée défile, jamais la page. Fonction posée dans la page : elle lit chaque rangée visible et sa forme réelle.
export type Rangee = { classes: string; reperes: string; barre: boolean; formulaire: boolean; lignes: number; hauteurs: number[]; coupes: string[]; page: number; textes: string[]; cache: boolean };

export function lireRangees(): Rangee[] {
  const CHAMP = 'button, a[href], select, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]), [role="button"], [role="tab"]';
  const REPERES = ["data-button-bar", "data-page-line", "data-barre-haut", "data-accueil-filtres", "data-drawer-line", "data-drawer-line-group", "data-social-filters", "data-une-ligne"];
  const propre = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const vu = (el: Element) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && !el.closest(".sr-only"); };
  const nom = (el: Element) => propre(el.getAttribute("aria-label") || (el instanceof HTMLSelectElement ? el.selectedOptions[0]?.textContent : el instanceof HTMLInputElement ? el.placeholder || el.type : el.textContent)).slice(0, 40);
  /** Le contrôle d'un enfant : lui-même, ou le seul contrôle visible de son cadre (étiquette, recherche avec sa loupe). */
  const controle = (el: Element): Element | null => { if (el.matches(CHAMP)) return el; const dedans = [...el.querySelectorAll(CHAMP)].filter(vu); return dedans.length === 1 && el.getBoundingClientRect().height < 80 ? dedans[0] : null; };
  /** Une recherche avec sa loupe : le champ n'a pas de bord, c'est son cadre que l'on voit. */
  const boite = (cadre: Element, dans: Element) => (dans instanceof HTMLInputElement && parseFloat(getComputedStyle(dans).borderTopWidth) === 0 ? cadre : dans).getBoundingClientRect();
  const enfants = (el: Element): Element[] => [...el.children].flatMap((child) => getComputedStyle(child).display === "contents" ? enfants(child) : vu(child) ? [child] : []);
  const page = document.documentElement.scrollWidth - innerWidth;
  // Seule la couche du dessus compte : un écran caché derrière un tiroir n'est pas ce que l'on voit.
  const couches = [...document.querySelectorAll("[data-drawer-panel], [role=dialog], [role=alertdialog]")].filter(vu), racine = couches.at(-1) ?? document.querySelector("main") ?? document.body;
  return [racine, ...racine.querySelectorAll("*")].flatMap((el) => {
    if (el.closest("table, svg, nav.mobile-bottom-navigation, .acadea-pdf, .acadea-pdf-viewer, [data-drawer-head], select") || el.matches(CHAMP) || !el.children.length || !vu(el)) return [];
    const reperes = REPERES.filter((name) => el.hasAttribute(name));
    const cadres = enfants(el).map((cadre) => ({ cadre, dans: controle(cadre) })).filter((item): item is { cadre: Element; dans: Element } => Boolean(item.dans));
    if (cadres.length < 2) return [];
    const boites = cadres.map(({ cadre, dans }) => boite(cadre, dans)).sort((a, b) => a.top - b.top);
    let lignes = 0, bas = -Infinity;
    for (const { top, bottom } of boites) { if (top >= bas - 2) { lignes += 1; bas = bottom; } else bas = Math.max(bas, bottom); }
    const coupes = cadres.flatMap(({ dans }) => {
      const textes = [dans, ...dans.querySelectorAll("*")].filter((node) => !node.closest("svg, .sr-only") && !(node instanceof HTMLOptionElement));
      if (dans instanceof HTMLSelectElement || dans instanceof HTMLInputElement) {
        // Texte montré par la case (choix affiché, ou texte d'aide) comparé à la place entre ses marges ; 14 px pour la flèche d'une liste.
        const texte = dans instanceof HTMLSelectElement ? dans.selectedOptions[0]?.textContent ?? "" : dans.type === "date" ? "" : dans.value || dans.placeholder, s = getComputedStyle(dans);
        const crayon = document.createElement("canvas").getContext("2d")!; const police = dans instanceof HTMLInputElement && !dans.value ? getComputedStyle(dans, "::placeholder") : s; crayon.font = `${police.fontWeight} ${police.fontSize} ${police.fontFamily}`;
        const place = dans.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - (dans instanceof HTMLSelectElement && s.appearance !== "none" ? 14 : 0);
        return texte && crayon.measureText(propre(texte)).width > place + 3 ? [`${nom(dans)} (texte)`] : [];
      }
      return textes.some((node) => { const s = getComputedStyle(node); return s.display !== "inline" && node.scrollWidth > node.clientWidth + 1 && s.overflowX !== "visible"; }) ? [nom(dans)] : [];
    });
    return [{ classes: propre(el.getAttribute("class")).slice(0, 220), reperes: reperes.join(" "), barre: el.hasAttribute("data-button-bar"), formulaire: Boolean(el.closest("form")), lignes,
      hauteurs: [...new Set(boites.map(({ height }) => Math.round(height)))], coupes, page, textes: cadres.map(({ dans }) => nom(dans)).slice(0, 12), cache: el.scrollWidth > el.clientWidth + 1 }];
  });
}
