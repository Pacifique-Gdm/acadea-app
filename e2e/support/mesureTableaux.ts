// Tableaux qui défilent de côté (demande de Pacifique, 25/12/2026). Fonctions posées dans la page, mesure seulement.

/**
 * Comme sur iPhone : le navigateur annonce une image plus tard le défilement des boîtes que l'application a elle-même
 * déplacées. Les ordinateurs l'annoncent tout de suite, ce qui cachait le défaut « le tableau revient en arrière ».
 */
export function reponseEnRetard() {
  const retards = new WeakSet<Event>();
  addEventListener("scroll", (event) => {
    const cible = event.target;
    if (!(cible instanceof HTMLElement) || retards.has(event) || cible === (window as unknown as { __mene?: Element }).__mene) return;
    event.stopImmediatePropagation();
    requestAnimationFrame(() => { const tard = new Event("scroll"); retards.add(tard); cible.dispatchEvent(tard); });
  }, true);
}

export type MesureTableau = { nom: string; max: number; reculs: number[]; largeurs: number; ecartNaturel: number; barre: string; bout: number };
/** Fait avancer chaque tableau visible par petits pas, comme un doigt régulier, et note tout ce qui ne suit pas. */
export async function mesurerTableaux(): Promise<MesureTableau[]> {
  const image = () => new Promise<void>((suite) => requestAnimationFrame(() => suite()));
  const visible = (el: Element) => el.getClientRects().length > 0;
  const dessus = [...document.querySelectorAll("[data-drawer-panel],[role=dialog]")].filter(visible).at(-1) ?? document;
  const out: MesureTableau[] = [];
  for (const table of dessus.querySelectorAll("table")) {
    const boite = table.parentElement!;
    if (!visible(table) || table.closest(".acadea-pdf") || !/(auto|scroll)/.test(getComputedStyle(boite).overflowX) || boite.scrollWidth <= boite.clientWidth + 4) continue;
    const nom = table.getAttribute("aria-label") || [...table.querySelectorAll("th")].slice(0, 6).map((cell) => cell.textContent?.trim()).join(" | ").slice(0, 120);
    const max = boite.scrollWidth - boite.clientWidth, lignes = [...table.rows].slice(0, 12);
    const largeurs = () => lignes.map((row) => [...row.cells].map((cell) => cell.getBoundingClientRect().width.toFixed(1)).join("/")).join(";");
    // Tableau et place de sa barre : la barre d'un tableau court est rangée juste dessous.
    (boite.closest(".barre-tableau, .relief-tableau") ?? boite).scrollIntoView({ block: "center" }); (window as unknown as { __mene?: Element }).__mene = boite;
    boite.scrollLeft = 0; await image(); await image(); await image();
    const vues = new Set([largeurs()]), reculs: number[] = []; let doigt = 0;
    const pas = Math.max(10, Math.ceil(max / 14));
    while (doigt < max) {
      const avance = Math.min(pas, max - doigt); doigt += avance; boite.scrollLeft += avance;
      await image(); vues.add(largeurs());
      if (Math.abs(boite.scrollLeft - doigt) > 1.5) reculs.push(Math.round(boite.scrollLeft - doigt));
    }
    await image(); await image(); await image();
    const bout = Math.round(max - boite.scrollLeft);
    // La barre dessinée du tableau, celle du groupe ou celle du pied : visible, et au bout elle aussi.
    const rail = [...(boite.closest(".barre-tableau, .relief-tableau")?.querySelectorAll<HTMLElement>(".relief-barre") ?? []), ...dessus.querySelectorAll<HTMLElement>("[data-sticky-scrollbar] [role=scrollbar]")].find(visible);
    const pied = dessus.querySelector<HTMLElement>('[aria-label="Faire défiler le tableau horizontalement"]');
    let barre = "absente";
    if (rail) { const r = rail.getBoundingClientRect(), p = rail.firstElementChild!.getBoundingClientRect(); barre = r.top < -1 || r.bottom > innerHeight + 1 ? "hors de l'écran" : rail.closest("[data-group-scrollbar]") || Math.abs(p.right - r.right) < 2 ? "suit" : `en retard de ${Math.round(r.right - p.right)}`; }
    else if (pied) {
      const trait = pied.querySelector<HTMLElement>(".relief-barre"), r = trait?.getBoundingClientRect(), p = trait?.firstElementChild?.getBoundingClientRect();
      if (r && p && r.height > 0) barre = r.top < -1 || r.bottom > innerHeight + 1 ? "hors de l'écran" : pied.scrollWidth - pied.clientWidth - pied.scrollLeft < 2 && Math.abs(p.right - r.right) < 2 ? "suit" : "en retard";
    }
    // Largeurs figées = largeurs naturelles : rien ne change à l'œil. Comparaison dans la même image, puis remise en place.
    const cols = table.querySelector("colgroup[data-largeurs-fixes]"), style = table.style, avant = { l: style.tableLayout, w: style.width }; let ecartNaturel = 0;
    if (cols) {
      const cellules = lignes.flatMap((row) => [...row.cells]), figees = cellules.map((cell) => cell.getBoundingClientRect().width), hauteur = table.offsetHeight;
      cols.remove(); style.tableLayout = ""; style.width = "";
      ecartNaturel = Math.max(Math.abs(table.offsetHeight - hauteur), ...cellules.map((cell, index) => Math.abs(cell.getBoundingClientRect().width - figees[index])));
      table.prepend(cols); style.tableLayout = avant.l; style.width = avant.w;
    } else if (getComputedStyle(table).tableLayout !== "fixed") ecartNaturel = -1; // pas figé
    boite.scrollLeft = 0; await image();
    out.push({ nom, max, reculs, largeurs: vues.size, ecartNaturel: Math.round(ecartNaturel * 100) / 100, barre, bout });
  }
  return out;
}
