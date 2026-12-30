import type { Locator } from "@playwright/test";

/** Fait défiler une rangée de boutons comme avec le doigt, du début à la fin (30/12/2026, Pacifique : « PDF » n'est plus figé).
 * À chaque arrêt : aucun bouton n'en recouvre un autre, aucun fondu, et tous avancent ensemble. À la fin, chaque bouton
 * doit avoir été vu en entier au moins une fois, sans rien par-dessus. « signe » : au départ, un élément est coupé par le bord (le cadre d'une date compte, pas seulement son champ). */
export function parcourirRangee(bar: Locator) {
  return bar.evaluate((node) => {
    const boutons = [...node.querySelectorAll<HTMLElement>("button, select, input, a")].filter((item) => item.getBoundingClientRect().width > 1);
    const nom = (item: HTMLElement) => (item.getAttribute("aria-label") ?? item.textContent ?? "").replace(/\s+/g, " ").trim();
    // Sur ordinateur, une rangée peut s’effacer (« display: contents ») : le cadre est alors la page.
    const cadreDe = () => getComputedStyle(node).display === "contents" ? { left: 0, right: innerWidth } : node.getBoundingClientRect();
    const fin = Math.max(0, node.scrollWidth - node.clientWidth), depart = node.scrollLeft, defauts = new Set<string>(), vus = new Set<HTMLElement>();
    node.scrollLeft = 0;
    const places = boutons.map((item) => item.getBoundingClientRect().left), bord = Math.min(innerWidth, cadreDe().right);
    const element = (item: HTMLElement) => { let cadre = item; while (cadre.parentElement && cadre.parentElement !== node && !cadre.parentElement.hasAttribute("data-bar-group")) cadre = cadre.parentElement; return cadre; };
    const signe = fin <= 12 || boutons.some((item) => { const box = element(item).getBoundingClientRect(); return box.left < bord - 12 && box.right > bord + 12; });
    for (let pas = 0; ; pas += 8) {
      node.scrollLeft = Math.min(pas, fin);
      const cadre = cadreDe(), boites = boutons.map((item) => item.getBoundingClientRect());
      for (let parent: Element | null = node; parent; parent = parent.parentElement) if (getComputedStyle(parent).maskImage !== "none") defauts.add("fondu sur la rangée");
      boites.forEach((box, i) => {
        if (Math.abs(box.left - (places[i]! - node.scrollLeft)) > 1) defauts.add(`${nom(boutons[i]!)} ne défile pas avec les autres`);
        boites.slice(i + 1).forEach((autre, j) => { if (Math.min(box.right, autre.right) - Math.max(box.left, autre.left) > 1 && Math.min(box.bottom, autre.bottom) - Math.max(box.top, autre.top) > 1) defauts.add(`${nom(boutons[i]!)} et ${nom(boutons[i + j + 1]!)} se recouvrent`); });
        const milieu = (box.top + box.bottom) / 2;
        if (box.left >= Math.max(0, cadre.left) - 1 && box.right <= Math.min(innerWidth, cadre.right) + 1
          && [box.left + 4, (box.left + box.right) / 2, box.right - 4].every((x) => { const dessus = document.elementFromPoint(x, milieu); return Boolean(dessus && boutons[i]!.contains(dessus)); })) vus.add(boutons[i]!);
      });
      if (pas >= fin) break;
    }
    node.scrollLeft = depart;
    return { boutons: boutons.map(nom), jamaisEntiers: boutons.filter((item) => !vus.has(item)).map(nom), defauts: [...defauts], signe, defile: fin > 1, fin };
  });
}
