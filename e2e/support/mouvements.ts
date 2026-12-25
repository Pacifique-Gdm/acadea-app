import type { BrowserContext, Page } from "@playwright/test";

// « Les boutons ne bougent plus à l'ouverture » (demande de Pacifique, 25/12/2026). Posé dans la page avant l'application :
// note la place et la largeur de chaque bouton, liste ou champ dès son premier affichage, puis tout changement arrivé SANS
// geste. Un geste (appui, saisie, choix) remet les repères à zéro : ce qui bouge parce qu'on a appuyé n'est pas un défaut.
export type Mouvement = { sorte: "largeur" | "place" | "hauteur" | "defilement" | "apparition"; avant: string; apres: string; de: number; a: number; barre: boolean; fichier: string; ms: number; depuis: number };

export function suivreBoutons() {
  type Repere = { left: number; width: number; top: number; text: string; el: Element; vu: number };
  const CONTROL = "button, a[href], [role=button], [role=tab], [role=combobox], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), label:has(input[type=file]), summary";
  const journal: Mouvement[] = [], vus = new WeakSet<Element>();
  let reperes = new Map<Element, Repere>(), noms = new Map<string, Repere>(), barres = new Map<Element, { gauche: number; textes: string[] }>(), geste = performance.now(), calme = 0, calmeHaut = 0;
  const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const shown = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && (el as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const texte = (el: Element) => el.tagName === "SELECT" ? clean((el as HTMLSelectElement).selectedOptions[0]?.textContent) : el.tagName === "INPUT" ? clean((el as HTMLInputElement).value || (el as HTMLInputElement).placeholder) : clean((el as HTMLElement).innerText || el.getAttribute("aria-label"));
  const nom = (el: Element) => `${el.tagName}|${el.closest("[data-drawer-panel], [role=dialog]") ? "fenetre" : "ecran"}|${clean(el.getAttribute("aria-label") || (el.tagName === "SELECT" ? (el as HTMLSelectElement).options[0]?.textContent : el.tagName === "INPUT" ? (el as HTMLInputElement).placeholder || (el as HTMLInputElement).type : el.textContent)).replace(/\([^)]*\)|\d+/g, "")}`;
  const fichier = (el: Element) => (window as unknown as { __espace?: { origin(el: Element): string } }).__espace?.origin(el) ?? "";
  const noter = (el: Element, sorte: Mouvement["sorte"], avant: string, apres: string, de: number, a: number, vu = geste) => {
    if (journal.length < 400) journal.push({ sorte, avant: avant.slice(0, 80), apres: apres.slice(0, 80), de: Math.round(de * 10) / 10, a: Math.round(a * 10) / 10, barre: Boolean(el.closest("[data-button-bar]")), fichier: fichier(el), ms: Math.round(performance.now() - geste), depuis: Math.round(performance.now() - vu) });
  };
  const action = () => { geste = performance.now(); calme = geste + 400; };
  for (const name of ["click", "input", "change", "keydown"]) addEventListener(name, action, true);
  addEventListener("resize", action);
  addEventListener("scroll", (event) => { if (!(event.target as Element).matches?.("[data-button-bar]")) calmeHaut = performance.now() + 400; }, true);
  const mesurer = () => {
    const now = performance.now(), neuf = now < calme, neufHaut = neuf || now < calmeHaut;
    const next = new Map<Element, Repere>(), nextNoms = new Map<string, Repere>(), doubles = new Set<string>();
    for (const el of document.querySelectorAll(CONTROL)) {
      if (!shown(el) || el.closest(".acadea-splash")) continue;
      const r = el.getBoundingClientRect(); let left = r.left, top = r.top;
      for (let up = el.parentElement; up; up = up.parentElement) { left += up.scrollLeft; top += up.scrollTop; }
      const repere = { left, width: r.width, top, text: texte(el), el, vu: now }, cle = nom(el);
      let old = reperes.get(el);
      if (!old) { const same = noms.get(cle); if (same && !(same.el.isConnected && shown(same.el))) old = same; }
      if (old && !neuf) {
        const sauts = journal.length;
        if (Math.abs(old.width - r.width) > 1) noter(el, "largeur", old.text, repere.text, old.width, r.width, old.vu);
        else if (Math.abs(old.left - left) > 1) noter(el, "place", old.text, repere.text, old.left, left, old.vu);
        else if (!neufHaut && Math.abs(old.top - top) > 1) noter(el, "hauteur", old.text, repere.text, old.top, top, old.vu);
        if (sauts === journal.length) repere.vu = old.vu;
      }
      next.set(el, repere);
      if (nextNoms.has(cle)) doubles.add(cle); nextNoms.set(cle, repere);
    }
    for (const cle of doubles) nextNoms.delete(cle);
    // Un bouton remplacé par un écran d'attente garde son repère : on le compare quand il revient.
    if (!neuf) for (const [cle, repere] of noms) if (!nextNoms.has(cle) && !doubles.has(cle)) nextNoms.set(cle, repere);
    reperes = next; noms = nextNoms;
    const rangs = new Map<Element, { gauche: number; textes: string[] }>();
    for (const barre of document.querySelectorAll("[data-button-bar]")) {
      if (!shown(barre)) continue;
      const etat = { gauche: barre.scrollLeft, textes: [...barre.children].filter(shown).map((child) => clean((child as HTMLElement).innerText).slice(0, 20) || child.tagName.toLowerCase()) }, old = barres.get(barre);
      if (!vus.has(barre)) { vus.add(barre); if (etat.gauche > 1) noter(barre, "defilement", "à l'ouverture", etat.textes.join(" | "), 0, etat.gauche); }
      else if (old && !neuf) {
        if (Math.abs(old.gauche - etat.gauche) > 1) noter(barre, "defilement", old.textes.join(" | "), etat.textes.join(" | "), old.gauche, etat.gauche);
        if (old.textes.length !== etat.textes.length) noter(barre, "apparition", old.textes.join(" | "), etat.textes.join(" | "), old.textes.length, etat.textes.length);
      }
      rangs.set(barre, etat);
    }
    barres = rangs;
  };
  const demarrer = () => {
    // Fenêtres et tiroirs posés tout de suite : une animation d'ouverture n'est pas un bouton qui saute.
    const style = document.createElement("style"); style.textContent = "*,*::before,*::after{transition-duration:1ms!important;transition-delay:0s!important;animation-duration:1ms!important;animation-delay:0s!important}"; document.head.append(style);
    let frame = 0; const plus = () => { frame ||= requestAnimationFrame(() => { frame = 0; mesurer(); }); };
    new MutationObserver(plus).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    setInterval(mesurer, 200);
  };
  if (document.head) demarrer(); else addEventListener("DOMContentLoaded", demarrer);
  (window as unknown as Record<string, unknown>).__mouvements = () => { mesurer(); return journal.splice(0); };
}

/** Données retardées : chaque question posée à la base ou au serveur attend. `calme` dit quand plus rien n'est en route. */
export async function retarderDonnees(context: BrowserContext, delai: number) {
  let enRoute = 0, dernier = 0, total = 0;
  const attendre = async () => { enRoute++; total++; await new Promise((resolve) => setTimeout(resolve, delai)); enRoute--; dernier = Date.now(); };
  await context.route(/^http:\/\/127\.0\.0\.1:(8080|9199)\//, async (route) => { if (route.request().method() === "POST" || !/channel/.test(route.request().url())) await attendre(); await route.fallback().catch(() => undefined); });
  await context.route(/\/api\//, async (route) => { if (route.request().resourceType() !== "script") await attendre(); await route.fallback().catch(() => undefined); });
  return {
    get total() { return total; },
    async calme(max = 15_000) { const fin = Date.now() + max; while (Date.now() < fin && (enRoute > 0 || Date.now() - dernier < 350)) await new Promise((resolve) => setTimeout(resolve, 60)); return enRoute === 0; },
  };
}

export const releverMouvements = (page: Page) => page.evaluate(() => (window as unknown as { __mouvements?: () => Mouvement[] }).__mouvements?.() ?? []);
