// Défilement et fondu de la barre de boutons (voir ButtonBar.tsx). Séparé de React : l'Aperçu PDF (utils/pdf.ts) s'en sert aussi.
export type BarEdges = { left: number; right: number };

/** Boutons d'une barre ; un groupe (BarGroup) s'efface, ses boutons comptent comme ceux de la barre. */
export function barItems(bar: Element): Element[] {
  return [...bar.children].flatMap((child) => child.hasAttribute("data-bar-group") ? barItems(child) : [child]);
}

const PDF_BOX = ["--pdf-place", "--pdf-largeur", "--pdf-hauteur", "--pdf-haut"];
/** Bouton « PDF » d'une barre, s'il la termine : il reste à droite pendant que les filtres défilent (Pacifique, 29/12/2026). */
export function pdfAtEnd(items: Element[]) {
  const last = items.at(-1);
  return last?.hasAttribute("data-pdf-a-droite") ? last : undefined;
}

/** Côtés où il reste des boutons à voir (« left », « right », « left right » ou rien). */
export function hiddenSides(scrollLeft: number, visibleWidth: number, fullWidth: number) {
  const sides: string[] = [];
  if (scrollLeft > 1) sides.push("left");
  if (scrollLeft + visibleWidth < fullWidth - 1) sides.push("right");
  return sides.join(" ");
}

/** Déplacement à faire pour voir un bouton en entier, hors du fondu ; 0 s'il est déjà visible. */
export function scrollToShow(bar: BarEdges, item: BarEdges, fade: number) {
  if (item.left - fade < bar.left) return item.left - fade - bar.left;
  if (item.right + fade > bar.right) return Math.min(item.right + fade - bar.right, item.left - fade - bar.left);
  return 0;
}

/** Largeur du fondu d'un côté : il pâlit seulement le bouton coupé par le bord. Un bouton entier garde son texte net,
 * le fondu ne touche alors que sa marge (un demi « rem », comme la marge des boutons de la barre). */
export function fadeWidth(bar: BarEdges, items: BarEdges[], side: "left" | "right", rem: number) {
  const edge = bar[side];
  const cut = items.find((item) => item.left < edge - 1 && item.right > edge + 1);
  const near = cut ?? items.filter((item) => side === "right" ? item.right <= edge + 1 : item.left >= edge - 1).at(side === "right" ? -1 : 0);
  const seen = !near ? 0 : cut ? (side === "right" ? edge - cut.left : cut.right - edge) : (side === "right" ? edge - near.right : near.left - edge) + rem / 2;
  return Math.min(2 * rem, Math.max(rem / 2, seen));
}

/** Marge à ajouter de chaque côté du texte des boutons quand la barre défile sans que cela se voie (le dernier bouton visible
 * finit juste au bord, ou presque, le suivant est caché) : le bord coupe alors ce bouton. 0 si un bouton est déjà coupé ou s'il est seul,
 * sauf à côté de « PDF » fixé à droite (« minimum » 1 : « Date fin » du Rapport financier était cachée sans aucun signe). */
export function hintRoom(visibleWidth: number, items: BarEdges[], rem: number, minimum = 2) {
  const whole = items.filter((item) => item.right <= visibleWidth + 0.75 * rem);
  const next = items[whole.length];
  if (!next || whole.length < minimum || visibleWidth - next.left >= 1.5 * rem) return 0;
  return Math.min(rem, (visibleWidth + rem - whole[whole.length - 1].right) / (2 * whole.length));
}

/** Place réservée d'une liste (« data-reserve » : son plus long texte attendu, par exemple « Tous (0000) »). La barre donne
 * tout de suite cette largeur : le nombre ou l'année qui arrive plus tard ne pousse rien. Le texte est mesuré par la liste
 * elle-même, le temps d'une mesure (attribut « label » du choix affiché, que React n'utilise pas), sans rien montrer. */
function reservePlace(bar: HTMLElement) {
  const room = bar.style.getPropertyValue("--bar-room"), left = bar.scrollLeft;
  bar.style.setProperty("--bar-room", "0px");
  for (const select of bar.querySelectorAll<HTMLSelectElement>("select[data-reserve]")) {
    const text = select.dataset.reserve ?? "", shown = select.options[select.selectedIndex], size = parseFloat(getComputedStyle(select).fontSize);
    if (!shown || !(size > 0) || select.dataset.reserved === text) continue;
    const label = shown.getAttribute("label");
    shown.setAttribute("label", text);
    select.style.setProperty("min-width", "0", "important");
    select.style.setProperty("width", "max-content", "important");
    const width = select.getBoundingClientRect().width;
    if (label === null) shown.removeAttribute("label"); else shown.setAttribute("label", label);
    select.style.removeProperty("width");
    select.style.removeProperty("min-width");
    if (width <= 1) continue; // barre pas encore affichée : on mesurera quand elle aura une largeur
    select.dataset.reserved = text;
    select.style.setProperty("--field-min", `${Math.ceil(width / size * 100) / 100}em`); // en « em » : suit le texte agrandi
  }
  bar.style.setProperty("--bar-room", room || "0px");
  if (bar.scrollLeft !== left) bar.scrollLeft = left;
}

/** Suit une barre : place réservée, fondu au bord où il reste des boutons. Rend la fonction qui arrête.
 * Pacifique, 25/12/2026 : la barre reste au début tant qu'on ne la fait pas défiler, et la largeur des boutons est fixée dès
 * le premier affichage. Seul le clavier (touche Tab) la déplace, pour montrer le bouton atteint ; plus jamais le bouton choisi. */
export function followBar(bar: HTMLElement): () => void {
  const root = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
  // Place prise à droite par « PDF » quand la barre défile, avec l'espace qui le sépare des filtres ; 0 sinon.
  let pinned: Element | undefined, room = 0;
  const pin = () => {
    pinned = bar.scrollWidth > bar.clientWidth + 1 ? pdfAtEnd(barItems(bar).filter((child) => child.getBoundingClientRect().width > 1)) : undefined;
    room = pinned ? pinned.getBoundingClientRect().width + root() / 2 : 0;
    bar.toggleAttribute("data-pdf-fixe", Boolean(pinned));
    if (!pinned) { for (const name of PDF_BOX) bar.style.removeProperty(name); return; }
    // La zone du bouton, exactement : un libellé plus haut (« Date fin ») ne se voit pas au-dessus de lui.
    const box = pinned.getBoundingClientRect();
    [room, box.width, box.height, box.top - bar.getBoundingClientRect().top].forEach((size, index) => bar.style.setProperty(PDF_BOX[index], `${size}px`));
  };
  const filters = () => barItems(bar).filter((child) => child !== pinned);
  const edgesOf = () => { const { left, right } = bar.getBoundingClientRect(); return { left, right: right - room }; };
  const mark = () => {
    pin();
    const sides = hiddenSides(bar.scrollLeft, bar.clientWidth, bar.scrollWidth);
    if (bar.getAttribute("data-more") !== sides) bar.setAttribute("data-more", sides);
    if (!sides) return;
    const rem = root();
    const edges = edgesOf(), items = filters().map((child) => child.getBoundingClientRect());
    for (const side of ["left", "right"] as const) bar.style.setProperty(`--fade-${side}`, `${fadeWidth(edges, items, side, rem)}px`);
  };
  const hint = () => {
    const left = bar.scrollLeft;
    reservePlace(bar);
    bar.style.setProperty("--bar-room", "0px");
    if (bar.scrollWidth <= bar.clientWidth + 1) return;
    const start = bar.getBoundingClientRect().left - bar.scrollLeft;
    pin();
    const items = filters().map((child) => child.getBoundingClientRect()).filter((rect) => rect.width > 1).map((rect) => ({ left: rect.left - start, right: rect.right - start }));
    bar.style.setProperty("--bar-room", `${hintRoom(bar.clientWidth - room, items, root(), pinned ? 1 : 2)}px`);
    if (bar.scrollLeft !== left) bar.scrollLeft = left;
  };
  // La marge « on devine que la barre défile » est calculée à l'ouverture, puis seulement si le téléphone tourne, si le texte
  // est agrandi ou si un bouton s'ajoute : jamais parce qu'un texte ou un nombre vient d'arriver.
  let width = -1, rem = 0;
  const place = (again = false) => {
    if (again || Math.abs(bar.clientWidth - width) > 1 || root() !== rem) { width = bar.clientWidth; rem = root(); hint(); }
    mark();
  };
  place();
  // Une seule fois, juste avant le premier affichage : les textes courts du téléphone (« Options » au lieu de « Toutes les options »)
  // n'étaient pas encore écrits au premier calcul ; la marge restait fausse et rien ne montrait que la barre défile.
  const opening = requestAnimationFrame(() => place(true));
  let frame = 0;
  const resized = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => place()); };
  bar.addEventListener("scroll", mark, { passive: true });
  const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(resized);
  const watchSizes = () => { sizes?.disconnect(); sizes?.observe(bar); for (const child of barItems(bar)) sizes?.observe(child); };
  watchSizes();
  const changes = typeof MutationObserver === "undefined" ? undefined : new MutationObserver((records) => {
    if (records.some(({ type, target }) => type === "childList" && (target === bar || (target as Element).hasAttribute("data-bar-group")))) { watchSizes(); place(true); } else { reservePlace(bar); mark(); }
  });
  changes?.observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-reserve"] });
  let keyboard = false;
  const key = () => { keyboard = true; }, touch = () => { keyboard = false; };
  const focused = (event: FocusEvent) => {
    if (keyboard && bar.scrollWidth > bar.clientWidth + 1 && !pinned?.contains(event.target as Element)) bar.scrollLeft += scrollToShow(edgesOf(), (event.target as Element).getBoundingClientRect(), 2 * root());
    mark();
  };
  addEventListener("keydown", key, true);
  addEventListener("pointerdown", touch, true);
  bar.addEventListener("focusin", focused);
  return () => {
    cancelAnimationFrame(opening); cancelAnimationFrame(frame); sizes?.disconnect(); changes?.disconnect();
    removeEventListener("keydown", key, true); removeEventListener("pointerdown", touch, true);
    bar.removeEventListener("scroll", mark); bar.removeEventListener("focusin", focused);
    bar.style.removeProperty("--bar-room"); for (const name of PDF_BOX) bar.style.removeProperty(name); bar.removeAttribute("data-more"); bar.removeAttribute("data-pdf-fixe");
  };
}
