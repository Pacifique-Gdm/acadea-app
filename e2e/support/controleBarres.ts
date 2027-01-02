// Contrôle des barres de boutons, écran par écran et tiroir par tiroir (demande de Pacifique, 25/12/2026).
// Fonction posée dans la page : elle ne touche à rien, elle mesure ce qui se voit dans l'écran ou le tiroir du dessus.
export type DefautBarre = { sorte: "lignes" | "empilées" | "coupé" | "police" | "icône" | "abrégé" | "largeur"; texte: string; detail: string; fichier: string };

export function outilBarres() {
  const w = window as unknown as { __barres: () => { barres: number; defauts: DefautBarre[] }; __espace: { origin: (el: Element) => string } };
  const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const shown = (el: Element) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && !el.closest(".sr-only"); };
  const words = (el: Element) => { const copy = el.cloneNode(true) as Element; copy.querySelectorAll(".sr-only, option, svg").forEach((n) => n.remove()); return clean(copy.textContent).slice(0, 60); };
  const written = (el: Element) => {
    const list: DOMRect[] = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!clean(node.textContent) || !shown(node.parentElement!) || node.parentElement!.closest("option, select, textarea")) continue;
      const range = document.createRange(); range.selectNodeContents(node); list.push(...[...range.getClientRects()].filter((r) => r.width > 1));
    }
    return list;
  };
  // Une ligne = des éléments qui se chevauchent en hauteur sur au moins la moitié du plus petit.
  const lines = (list: Element[]) => { const out: number[][] = []; for (const el of list) { const r = el.getBoundingClientRect(); const line = out.find(([top, bottom]) => Math.min(bottom, r.bottom) - Math.max(top, r.top) > Math.min(bottom - top, r.height) / 2); if (!line) out.push([r.top, r.bottom]); } return out.length; };
  const units = (bar: Element): Element[] => [...bar.children].flatMap((el) => getComputedStyle(el).display === "contents" ? units(el) : shown(el) ? [el] : []);

  w.__barres = () => {
    const phone = innerWidth < 640, defauts: DefautBarre[] = [];
    const top = [...document.querySelectorAll("[data-drawer-panel], [role=dialog], [role=alertdialog]")].filter(shown).at(-1) ?? document.querySelector("[data-testid=coordination-content]") ?? document.querySelector("main") ?? document.body;
    const add = (sorte: DefautBarre["sorte"], el: Element, texte: string, detail: string) => defauts.push({ sorte, texte, detail, fichier: w.__espace.origin(el) });
    const bars = [...top.querySelectorAll("[data-button-bar]")].filter((bar) => shown(bar) && units(bar).length > 0);
    for (const bar of bars) {
      const list = units(bar), nom = list.map(words).join(" | "), box = bar.getBoundingClientRect(), style = getComputedStyle(bar);
      const rows = lines(list), groupes = list.some((el) => el.hasAttribute("data-bar-group")); // ordinateur : un groupe (onglets, filtres) garde sa ligne
      if (rows > 1 && !groupes) add("lignes", bar, nom, `${rows} lignes`);
      if (phone) {
        const size = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.875;
        const fonts = new Set([...bar.querySelectorAll("button, a, select, input:not([type=checkbox]):not([type=radio])")].filter(shown).map((el) => parseFloat(getComputedStyle(el).fontSize)));
        if ([...fonts].some((n) => Math.abs(n - size) > 0.2)) add("police", bar, nom, [...fonts].join(", "));
      }
      // Tout tient : les boutons vont d'un bord à l'autre de la barre.
      const only = list.every((el) => el.matches("button, a, label, [role=button]"));
      if (rows === 1 && only && !bar.closest("td") && list.length > 1 && bar.scrollWidth <= bar.clientWidth + 1) {
        const left = Math.min(...list.map((el) => el.getBoundingClientRect().left)) - box.left - parseFloat(style.paddingLeft), right = box.right - parseFloat(style.paddingRight) - Math.max(...list.map((el) => el.getBoundingClientRect().right));
        if (left + right > 12) add("largeur", bar, nom, `${Math.round(left + right)} px vides sur ${Math.round(box.width)}`);
      }
    }
    // Deux barres l'une sous l'autre, sans texte ni champ entre elles ni autour : une seule barre suffit.
    const card = (el: Element) => { for (let up = el.parentElement; up && up !== top; up = up.parentElement) { const s = getComputedStyle(up); if (parseFloat(s.borderTopWidth) && parseFloat(s.borderLeftWidth)) return up; } return top; };
    const alone = [...top.querySelectorAll("button, a.primary-button, a.secondary-button")].filter((el) => shown(el) && !el.closest("[data-button-bar], table, [data-drawer-head], header, nav, [role=listbox], [role=tablist], [data-menu-families], li") && el.getBoundingClientRect().height <= 56 && el.getBoundingClientRect().width > 40);
    const rangees = [...bars.filter((bar) => !bar.closest("table")), ...alone].map((el) => ({ el, r: el.getBoundingClientRect(), barre: el.hasAttribute("data-button-bar") })).sort((a, b) => a.r.top - b.r.top);
    for (const a of rangees) for (const b of rangees) {
      const gap = b.r.top - a.r.bottom;
      if (a === b || !(a.barre || b.barre) || gap < -2 || gap > 20 || Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) < 40 || card(a.el) !== card(b.el)) continue;
      add("empilées", b.el, `${a.barre ? units(a.el).map(words).join(" | ") : words(a.el)} // ${b.barre ? units(b.el).map(words).join(" | ") : words(b.el)}`, `${Math.round(gap)} px entre les deux`);
    }
    for (const el of top.querySelectorAll("button, a.primary-button, a.secondary-button, [role=button]")) {
      if (!shown(el) || el.closest("table, [data-drawer-head]")) continue;
      const nom = words(el), r = el.getBoundingClientRect(), s = getComputedStyle(el), rects = written(el);
      // « Supp. », « Modif. » : un mot coupé par un point. Les phrases (cartes, lignes de liste) finissent par un point, pas un bouton.
      if (nom.length <= 28 && !/^(lun|mar|mer|jeu|ven|sam|dim)\. \d/i.test(nom) && r.height <= 60 && /(^|\s)[A-Za-zÀ-ÿ]{2,}\.(\s|$)/.test(nom)) add("abrégé", el, nom, "");
      if (!rects.length) continue;
      // Seule exception (Pacifique, 02/01/2027) : [data-deux-lignes], bouton seul dans sa barre, peut s'écrire sur deux lignes au téléphone.
      // Son texte doit alors être entier dans le bouton, en hauteur aussi, et sa barre ne défile pas.
      const barre = el.closest("[data-button-bar]"), deux = phone && barre && el.matches("[data-deux-lignes]");
      const debordeDeux = deux && (rects.some((x) => x.top < r.top - 1 || x.bottom > r.bottom + 1) || barre.scrollWidth > barre.clientWidth + 1 || barre.scrollHeight > barre.clientHeight + 1);
      if (barre && (rects.some((x) => x.left < r.left - 1 || x.right > r.right + 1) || debordeDeux || (phone && !deux && Math.max(...rects.map((x) => x.top)) - Math.min(...rects.map((x) => x.top)) > 10))) add("coupé", el, nom, "");
      const icon = [...el.querySelectorAll("svg")].find(shown);
      if (!icon || r.height > 60 || el.hasAttribute("aria-haspopup") || el.hasAttribute("aria-expanded") || s.textAlign === "left" || s.justifyContent === "space-between") continue;
      const i = icon.getBoundingClientRect(), left = Math.min(...rects.map((x) => x.left)), right = Math.max(...rects.map((x) => x.right));
      const gap = i.left < left ? left - i.right : i.left - right, off = Math.abs((Math.min(i.left, left) - r.left) - (r.right - Math.max(i.right, right)));
      if (gap > 14) add("icône", el, nom, `${Math.round(gap)} px entre l'icône et le texte`); else if (gap >= 0 && off > 14) add("icône", el, nom, `pas au centre (${Math.round(off)} px)`);
    }
    return { barres: bars.length, defauts };
  };
}
