// Défilement de la barre de boutons (voir ButtonBar.tsx). Séparé de React : l'Aperçu PDF (utils/pdf.ts) s'en sert aussi.
export type BarEdges = { left: number; right: number };

/** Boutons d'une barre ; un groupe (BarGroup) s'efface, ses boutons comptent comme ceux de la barre. */
export function barItems(bar: Element): Element[] {
  return [...bar.children].flatMap((child) => child.hasAttribute("data-bar-group") ? barItems(child) : [child]);
}

/** Déplacement à faire pour voir un bouton en entier, avec une marge où se devine le voisin ; 0 s'il est déjà visible. */
export function scrollToShow(bar: BarEdges, item: BarEdges, margin: number) {
  if (item.left - margin < bar.left) return item.left - margin - bar.left;
  if (item.right + margin > bar.right) return Math.min(item.right + margin - bar.right, item.left - margin - bar.left);
  return 0;
}

/** Marge à ajouter de chaque côté du texte des boutons quand la barre défile sans que cela se voie (le dernier bouton visible
 * finit juste au bord, ou presque, le suivant est caché) : le bord coupe alors ce bouton. C'est le seul signe qu'il y a une suite,
 * plus aucun fondu (Pacifique, 30/12/2026). 0 si un bouton est déjà coupé. Un bouton seul à l'écran n'est jamais élargi, il ne se
 * verrait plus en entier : il se serre un peu (marge négative) pour laisser voir le début du suivant. */
export function hintRoom(visibleWidth: number, items: BarEdges[], rem: number) {
  const whole = items.filter((item) => item.right <= visibleWidth + 0.75 * rem);
  const next = items[whole.length];
  if (!next || whole.length === 0 || visibleWidth - next.left >= 1.5 * rem) return 0;
  if (whole.length === 1) return Math.min(0, Math.max(-0.25 * rem, (visibleWidth - rem - next.left) / 2)) || 0;
  return (visibleWidth + rem - whole[whole.length - 1].right) / (2 * whole.length);
}

/** Place réservée d'une liste (« data-reserve » : son plus long texte attendu, par exemple « Tous (0000) »). La liste a tout de
 * suite cette largeur : le nombre ou l'année qui arrive plus tard ne pousse rien. Le texte est mesuré par la liste
 * elle-même, le temps d'une mesure (attribut « label » du choix affiché, que React n'utilise pas), sans rien montrer. */
function reserveSelect(select: HTMLSelectElement) {
  const text = select.dataset.reserve ?? "", shown = select.options[select.selectedIndex], size = parseFloat(getComputedStyle(select).fontSize);
  if (!text || !shown || !(size > 0) || select.dataset.reserved === text) return;
  const label = shown.getAttribute("label");
  shown.setAttribute("label", text);
  select.style.setProperty("min-width", "0", "important");
  select.style.setProperty("width", "max-content", "important");
  select.style.setProperty("flex", "none", "important"); // la place libre de la rangée ne compte pas
  const width = select.getBoundingClientRect().width;
  if (label === null) shown.removeAttribute("label"); else shown.setAttribute("label", label);
  select.style.removeProperty("flex");
  select.style.removeProperty("width");
  select.style.removeProperty("min-width");
  if (width <= 1) return; // liste pas encore affichée : on mesurera quand elle aura une largeur
  select.dataset.reserved = text;
  select.style.setProperty("--field-min", `${Math.ceil(width / size * 100) / 100}em`); // en « em » : suit le texte agrandi
}

/** Au téléphone, la barre mesure ses listes elle-même, sans sa marge « --bar-room ». */
function reservePlace(bar: HTMLElement) {
  const room = bar.style.getPropertyValue("--bar-room"), left = bar.scrollLeft;
  bar.style.setProperty("--bar-room", "0px");
  bar.querySelectorAll<HTMLSelectElement>("select[data-reserve]").forEach(reserveSelect);
  bar.style.setProperty("--bar-room", room || "0px");
  if (bar.scrollLeft !== left) bar.scrollLeft = left;
}

/** Tablette et ordinateur (31/12/2026) : la rangée n'a pas de barre qui mesure ; chaque liste « data-reserve » porte
 * « ref={reserveRef} » et garde sa place dès le premier affichage (rangeesUneLigne.css). */
export function reserveRef(select: HTMLSelectElement | null) {
  if (!select) return;
  const measure = () => { if (!matchMedia("(max-width: 639.98px)").matches) reserveSelect(select); };
  measure();
  if (typeof MutationObserver !== "undefined") new MutationObserver(measure).observe(select, { attributes: true, attributeFilter: ["data-reserve"] });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(measure).observe(select);
}

/** Suit une barre : place réservée, et bouton coupé au bord quand d'autres suivent. Rend la fonction qui arrête.
 * Pacifique, 25/12/2026 : la barre reste au début tant qu'on ne la fait pas défiler, et la largeur des boutons est fixée dès
 * le premier affichage. Seul le clavier (touche Tab) la déplace, pour montrer le bouton atteint ; plus jamais le bouton choisi. */
export function followBar(bar: HTMLElement): () => void {
  const root = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
  const hint = () => {
    const left = bar.scrollLeft;
    reservePlace(bar);
    bar.style.setProperty("--bar-room", "0px");
    if (bar.scrollWidth <= bar.clientWidth + 1) return;
    const start = bar.getBoundingClientRect().left - bar.scrollLeft;
    const items = barItems(bar).map((child) => child.getBoundingClientRect()).filter((rect) => rect.width > 1).map((rect) => ({ left: rect.left - start, right: rect.right - start }));
    bar.style.setProperty("--bar-room", `${hintRoom(bar.clientWidth, items, root())}px`);
    if (bar.scrollLeft !== left) bar.scrollLeft = left;
  };
  // La marge « on devine que la barre défile » est calculée à l'ouverture, puis seulement si le téléphone tourne, si le texte
  // est agrandi ou si un bouton s'ajoute : jamais parce qu'un texte ou un nombre vient d'arriver.
  let width = -1, rem = 0;
  const place = (again = false) => {
    if (again || Math.abs(bar.clientWidth - width) > 1 || root() !== rem) { width = bar.clientWidth; rem = root(); hint(); }
  };
  place();
  // Une seule fois, juste avant le premier affichage : les textes courts du téléphone (« Options » au lieu de « Toutes les options »)
  // n'étaient pas encore écrits au premier calcul ; la marge restait fausse et rien ne montrait que la barre défile.
  const opening = requestAnimationFrame(() => place(true));
  let frame = 0;
  const resized = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => place()); };
  const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(resized);
  const watchSizes = () => { sizes?.disconnect(); sizes?.observe(bar); for (const child of barItems(bar)) sizes?.observe(child); };
  watchSizes();
  const changes = typeof MutationObserver === "undefined" ? undefined : new MutationObserver((records) => {
    if (records.some(({ type, target }) => type === "childList" && (target === bar || (target as Element).hasAttribute("data-bar-group")))) { watchSizes(); place(true); } else reservePlace(bar);
  });
  changes?.observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-reserve"] });
  let keyboard = false;
  const key = () => { keyboard = true; }, touch = () => { keyboard = false; };
  const focused = (event: FocusEvent) => {
    if (keyboard && bar.scrollWidth > bar.clientWidth + 1) bar.scrollLeft += scrollToShow(bar.getBoundingClientRect(), (event.target as Element).getBoundingClientRect(), 2 * root());
  };
  addEventListener("keydown", key, true);
  addEventListener("pointerdown", touch, true);
  bar.addEventListener("focusin", focused);
  return () => {
    cancelAnimationFrame(opening); cancelAnimationFrame(frame); sizes?.disconnect(); changes?.disconnect();
    removeEventListener("keydown", key, true); removeEventListener("pointerdown", touch, true);
    bar.removeEventListener("focusin", focused);
    bar.style.removeProperty("--bar-room");
  };
}
