// Textes justifiés (règle permanente de Pacifique, 25/12/2026) : contrôle posé dans la page, sur l'écran affiché.
export type DefautTexte = { sorte: "pas justifié" | "justifié à tort" | "nom coupé" | "centre perdu" | "dépasse" | "ponctuation seule"; texte: string; balise: string; fichier: string };

export function outilTextes() {
  const INTERDIT = "table, button, a, summary, label, select, input, textarea, [role=button], [role=tab], [role=option], h1, h2, h3, h4, h5, h6, .sphere-block, .relief-case, .font-bold, .font-extrabold, .font-black, .uppercase, .text-right, .break-all, [data-etiquette], [data-ligne-info], .input, [data-texte-non], .acadea-splash, nav, svg";
  const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  (window as unknown as Record<string, unknown>).__textes = () => {
    const defauts: DefautTexte[] = [], vides: { texte: string; largeur: number }[] = [], horsCadre: string[] = []; let textes = 0, justifies = 0, coupes = 0;
    const couches = [...document.querySelectorAll("[data-drawer-panel], [role=dialog]")].filter((el) => el.getClientRects().length);
    const racine = couches.length ? couches[couches.length - 1] : document.body;
    const blocs = new Map<Element, Text[]>();
    const walker = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!clean(node.data) || !node.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      let bloc = node.parentElement;
      while (bloc.parentElement && /^inline$|^contents$/.test(getComputedStyle(bloc).display)) bloc = bloc.parentElement;
      blocs.set(bloc, [...(blocs.get(bloc) ?? []), node]);
    }
    for (const [bloc, nodes] of blocs) {
      const cadre = bloc.getBoundingClientRect(); if (cadre.width < 2 || cadre.height < 2) continue;
      const style = getComputedStyle(bloc), hauts: number[] = [], range = document.createRange();
      const texte = clean((bloc as HTMLElement).innerText);
      const noter = (sorte: DefautTexte["sorte"], detail = texte) => defauts.push({ sorte, texte: detail.slice(0, 110), balise: `${bloc.tagName.toLowerCase()} .${bloc.className} < ${bloc.parentElement?.tagName.toLowerCase()} .${bloc.parentElement?.className}`.slice(0, 260), fichier: (window as unknown as { __espace?: { origin(el: Element): string } }).__espace?.origin(bloc) ?? "" });
      for (const node of nodes) { range.selectNodeContents(node); for (const r of range.getClientRects()) if (r.width > 1 && !hauts.some((haut) => Math.abs(haut - r.bottom) < 6)) hauts.push(r.bottom); }
      // Guillemet ou deux-points qui pourrait rester seul en début ou en fin de ligne.
      if (!bloc.closest("svg, select, option, input, textarea, .acadea-pdf, .acadea-pdf-viewer") && nodes.some((node) => / (?:[;!?»]|:(?!\s?\d|\s$))|« /.test(node.data))) noter("ponctuation seule");
      // Texte coupé au bord droit de l'écran, sans rangée qui défile ni « … » : relevé.
      if (nodes.some((node) => { range.selectNodeContents(node); return range.getBoundingClientRect().right > innerWidth + 1 || (couches.length > 0 && range.getBoundingClientRect().right > racine.getBoundingClientRect().right + 1); })) {
        let parent: Element | null = bloc, libre = false;
        while (parent && parent !== racine && !libre) { const s = getComputedStyle(parent); libre = /auto|scroll/.test(s.overflowX) || s.textOverflow === "ellipsis"; parent = parent.parentElement; }
        if (!libre) horsCadre.push(texte.slice(0, 110));
      }
      const flex = /flex|grid/.test(style.display), lignes = flex && nodes.length > 1 ? 1 : hauts.length, justifie = style.textAlign === "justify", interdit = Boolean(bloc.closest(INTERDIT)) || (Number(style.fontWeight) >= 600 && !justifie && !bloc.closest(".acadea-notice"));
      if (!justifie && !interdit && lignes >= 2 && /\p{L}/u.test(texte) && texte.split(" ").length > 3) noter("pas justifié");
      if (justifie && lignes === 1 && style.textAlignLast === "auto" && bloc.parentElement && /center|right|end/.test(getComputedStyle(bloc.parentElement).textAlign)) noter("centre perdu");
      if (!justifie || lignes < 2) continue;
      textes++; justifies++;
      // Grands vides : espace entre deux mots plus large que 1,2 fois la taille des lettres (normal : 0,3). Relevé, pas un défaut.
      let vide = 0;
      for (const node of nodes) for (const espace of node.data.matchAll(/ /g)) { range.setStart(node, espace.index); range.setEnd(node, espace.index + 1); vide = Math.max(vide, range.getBoundingClientRect().width / parseFloat(style.fontSize)); }
      if (vide > 1.2) vides.push({ texte: texte.slice(0, 110), largeur: Math.round(vide * 10) / 10 });
      if (interdit) noter("justifié à tort");
      for (const node of nodes) for (const mot of node.data.matchAll(/[\p{L}\p{N}][\p{L}\p{N}_]*/gu)) {
        range.setStart(node, mot.index); range.setEnd(node, mot.index + mot[0].length);
        const bas = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.bottom);
        if (bas.length < 2 || Math.max(...bas) - Math.min(...bas) < 6) continue;
        coupes++; if (/\p{N}|fictif|eleve|compte/iu.test(mot[0]) || (/^\p{Lu}/u.test(mot[0]) && !bloc.closest("[data-sans-nom]") && !/(^|[.!?…])\s*$/.test(node.data.slice(0, mot.index)) && !/^(Charger|Utilisez|Directeur|Directrice|Coordinateur|Direction|Maternelle|Enseignant|Administrateur|Coordination|Acadéa|Secrétaire|Secondaire|Primaire|Vendredi|Samedi|Mercredi|Dimanche|Statistiques|Messagerie|Configuration|Discipline|Contrôle)s?$/.test(mot[0])) || node.parentElement?.closest(".sans-coupure, [data-matricule]")) noter("nom coupé", `${mot[0]} — ${texte}`);
      }
      if (bloc.scrollWidth > bloc.clientWidth + 1 && style.overflowX === "visible") noter("dépasse");
    }
    return { textes, justifies, coupes, defauts, vides, horsCadre };
  };
}
