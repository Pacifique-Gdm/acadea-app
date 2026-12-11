// Menu rangé par familles (maquette verticale validée par Pacifique le 9/12/2026).
// Les familles sont l'une sous l'autre, sur téléphone comme sur ordinateur ; on les ouvre et on les ferme.
// Dans une famille ouverte, les outils sont l'un sous l'autre, sur toute la largeur.
// La recherche « Rechercher un outil… » cherche dans le nom et la description, sans tenir compte des accents,
// et ouvre d'elle-même les familles qui ont un résultat.
// Les outils restent TOUJOURS montés (seule leur carte est cachée) : un tiroir ouvert ne se ferme pas,
// et les préparations faites à l'affichage du Menu (Salaire/Prime) continuent.
// Ouvrir une famille (ou toucher son titre pendant une recherche) fait défiler l'écran jusqu'à elle,
// vers le haut ou vers le bas : son titre arrive juste sous l'en-tête. La fermer ne fait pas bouger l'écran.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Search, X, type LucideIcon } from "lucide-react";

export type MenuToolTrigger = (open: () => void, extra?: { description?: string }) => ReactNode;

// Pour un outil rendu par un autre écran (ex. « Enfants », fourni par App) : la carte passe par ce contexte.
const MenuToolTriggerContext = createContext<MenuToolTrigger | undefined>(undefined);
export function useMenuToolTrigger(trigger?: MenuToolTrigger) {
  const fromMenu = useContext(MenuToolTriggerContext);
  return trigger ?? fromMenu;
}

export type MenuTool = {
  key: string;
  title: string;
  description: string;
  icon: LucideIcon;
  /** Mots en plus pour la recherche (non affichés). */
  keywords?: string;
  /** Outil simple : ce qui se passe au clic sur la carte. */
  onOpen?: () => void;
  /** Outil qui garde son propre tiroir : il reçoit la carte à afficher. */
  render?: (trigger: MenuToolTrigger) => ReactNode;
  /** Attributs gardés sur la carte (repères des tests et des essais). */
  cardProps?: Record<string, string>;
};

export type MenuFamily = {
  id: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  /** Classe du carré de couleur de la famille. */
  colorClass: string;
  tools: MenuTool[];
};

function stripAccents(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function normalizeMenuSearch(value: string) {
  return stripAccents(value).replace(/\s+/g, " ").trim();
}

export function menuToolMatches(tool: Pick<MenuTool, "title" | "description" | "keywords">, query: string) {
  const q = normalizeMenuSearch(query);
  if (!q) return true;
  return normalizeMenuSearch(`${tool.title} ${tool.description} ${tool.keywords ?? ""}`).includes(q);
}

export function menuToolCountLabel(count: number) {
  return `${count} outil${count > 1 ? "s" : ""}`;
}

export function menuSummaryLabel(families: MenuFamily[], query: string) {
  const q = query.trim();
  const total = families.reduce((sum, family) => sum + family.tools.length, 0);
  if (!q) return `${total} outil${total > 1 ? "s" : ""} dans ${families.length} famille${families.length > 1 ? "s" : ""}`;
  const found = families.reduce((sum, family) => sum + family.tools.filter((tool) => menuToolMatches(tool, q)).length, 0);
  return found ? `${found} outil${found > 1 ? "s" : ""} trouvé${found > 1 ? "s" : ""} pour « ${q} »` : "";
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = normalizeMenuSearch(query);
  if (!q) return <>{text}</>;
  // La comparaison se fait sans accents ; les accents enlevés ne changent pas la longueur du texte en NFC.
  const plain = stripAccents(text);
  const index = plain.length === text.length ? plain.indexOf(q) : -1;
  if (index < 0) return <>{text}</>;
  return <>{text.slice(0, index)}<mark className="rounded-sm bg-amber-200 px-px text-inherit">{text.slice(index, index + q.length)}</mark>{text.slice(index + q.length)}</>;
}

function ToolCard({ tool, query, hidden, onClick, description }: { tool: MenuTool; query: string; hidden: boolean; onClick?: () => void; description?: string }) {
  const Icon = tool.icon;
  return <button type="button" hidden={hidden} onClick={onClick} data-menu-tool={tool.key} {...tool.cardProps}
    className={`${hidden ? "hidden" : "flex"} w-full min-w-0 items-start gap-3 rounded border border-slate-200 bg-white p-3 text-left transition hover:border-mint lg:items-center lg:px-4 lg:py-3.5`}>
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-slate-100 text-ink lg:h-10 lg:w-10"><Icon className="h-5 w-5" /></span>
    <span className="min-w-0">
      <span className="block break-words font-bold text-ink"><Highlight text={tool.title} query={query} /></span>
      <span className="mt-0.5 block break-words text-sm text-slate-500"><Highlight text={description ?? tool.description} query={query} /></span>
    </span>
  </button>;
}

/** Défilement doux, ou immédiat si le système demande de réduire les animations. */
export function menuScrollBehavior(): ScrollBehavior {
  const reduce = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return reduce ? "auto" : "smooth";
}

/** Écart entre le bas de l'en-tête et le titre de la famille montrée. */
export const MENU_FAMILY_TOP_GAP = 12;

/**
 * Espace vide à garder en bas du Menu pour pouvoir défiler jusqu'à `wantedTop`
 * (sinon, une famille du bas ne peut pas monter jusque sous l'en-tête, et fermer une famille ferait remonter l'écran).
 * `contentHeight` est la hauteur sans cet espace.
 */
export function menuSpacerNeeded(wantedTop: number, contentHeight: number, viewHeight: number) {
  return Math.max(0, Math.ceil(wantedTop - (contentHeight - viewHeight)));
}

/** Zone qui défile autour du Menu (le `main` de l'application), sinon la page. */
function scrollerOf(element: HTMLElement): HTMLElement {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** Hauteur réelle du contenu, même quand il tient dans l'écran (scrollHeight vaut alors la hauteur de la vue). */
function contentHeightOf(scroller: HTMLElement) {
  const last = scroller.lastElementChild;
  if (scroller.scrollHeight > scroller.clientHeight || !last || scroller === document.documentElement || scroller === document.scrollingElement) return scroller.scrollHeight;
  const padding = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
  return last.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop + padding;
}

function scrollerTop(scroller: HTMLElement) {
  // Pour la page entière, l'en-tête collé en haut couvre le début : on le compte.
  if (scroller === document.scrollingElement || scroller === document.documentElement) return document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
  return scroller.getBoundingClientRect().top;
}

/**
 * `footer` (bouton Déconnexion et version) vient juste après la dernière famille (11/12/2026, Pacifique : aucun vide entre
 * les deux) ; l'espace du bas qui sert au défilement est placé APRÈS lui, tout en bas de la page.
 */
export function MenuFamilies({ families, initialOpen = [], footer }: { families: MenuFamily[]; initialOpen?: string[]; footer?: ReactNode }) {
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<string[]>(initialOpen);
  const searching = normalizeMenuSearch(query) !== "";
  const summary = menuSummaryLabel(families, query);
  const anyMatch = families.some((family) => family.tools.some((tool) => menuToolMatches(tool, query)));
  // Famille à montrer après son ouverture (les outils doivent d'abord être affichés).
  const [scrollTarget, setScrollTarget] = useState<{ id: string } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  // L'espace du bas est un bloc vide tout en bas, sous le bouton Déconnexion (calcul exact, sans écart de grille).
  const spacerHeight = () => (spacerRef.current ? parseFloat(spacerRef.current.style.paddingBottom || "0") || 0 : 0);
  const setSpacer = (height: number) => { if (spacerRef.current) spacerRef.current.style.paddingBottom = `${height}px`; };
  useEffect(() => {
    const root = rootRef.current;
    if (!scrollTarget || !root) return;
    const frame = requestAnimationFrame(() => {
      const section = root.querySelector<HTMLElement>(`[data-menu-family="${scrollTarget.id}"]`);
      if (!section) return;
      const scroller = scrollerOf(root);
      const wantedTop = Math.max(0, scroller.scrollTop + section.getBoundingClientRect().top - scrollerTop(scroller) - MENU_FAMILY_TOP_GAP);
      setSpacer(menuSpacerNeeded(wantedTop, contentHeightOf(scroller) - spacerHeight(), scroller.clientHeight));
      // Seconde vérification après mise en page : on ajoute ce qui manque encore.
      const missing = wantedTop - (scroller.scrollHeight - scroller.clientHeight);
      if (missing > 0) setSpacer(spacerHeight() + Math.ceil(missing));
      scroller.scrollTo({ top: wantedTop, behavior: menuScrollBehavior() });
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollTarget]);
  // Fermer une famille : l'espace du bas remplace juste ce qu'il faut de ses outils, l'écran ne bouge pas.
  const keepPlaceOnClose = (familyId: string) => {
    const root = rootRef.current;
    const tools = root?.querySelector<HTMLElement>(`#menu-famille-outils-${familyId}`);
    const head = root?.querySelector<HTMLElement>(`[aria-controls="menu-famille-outils-${familyId}"]`);
    if (!root || !tools) return;
    const scroller = scrollerOf(root);
    // Ce qui disparaît : les outils, et le trait sous le titre de la famille ouverte.
    const border = head ? parseFloat(getComputedStyle(head).borderBottomWidth) || 0 : 0;
    const contentAfter = scroller.scrollHeight - spacerHeight() - tools.offsetHeight - border;
    setSpacer(menuSpacerNeeded(scroller.scrollTop, contentAfter, scroller.clientHeight));
  };
  // Nouvelle recherche : plus besoin de l'espace du bas.
  useEffect(() => setSpacer(0), [query]);

  return <div ref={rootRef} className="grid min-w-0 gap-3" data-menu-families>
    <div className="min-w-0">
      <div role="search" className="relative min-w-0">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un outil…" aria-label="Rechercher un outil" autoComplete="off"
          className="w-full min-w-0 rounded-md border border-slate-300 bg-white py-3 pl-11 pr-11 text-[15px] text-ink shadow-sm outline-none transition placeholder:text-slate-400 focus:border-mint focus:ring-2 focus:ring-mint/20 [&::-webkit-search-cancel-button]:hidden" />
        {query && <button type="button" onClick={() => setQuery("")} aria-label="Effacer la recherche"
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>}
      </div>
      <p className="mx-0.5 mt-1.5 min-h-[18px] text-[12.5px] text-slate-500" aria-live="polite" data-menu-summary>{summary}</p>
    </div>
    {!anyMatch && <div className="rounded-md border border-dashed border-slate-300 bg-white p-5 text-center text-sm text-slate-600" role="status">
      <p className="font-bold text-ink">Aucun outil ne correspond à « {query.trim()} ».</p>
      <p>Vérifiez l'orthographe ou essayez un autre mot.</p>
      <button type="button" className="secondary-button mx-auto mt-3" onClick={() => setQuery("")}>Effacer la recherche</button>
    </div>}
    <div className="grid min-w-0 gap-2.5" data-menu-family-list>
      {families.map((family) => {
        const matches = family.tools.filter((tool) => menuToolMatches(tool, query));
        const familyHidden = searching && matches.length === 0;
        const open = searching ? matches.length > 0 : openIds.includes(family.id);
        const FamilyIcon = family.icon;
        const toggle = () => {
          // Pendant une recherche, la famille est déjà ouverte : on la montre.
          if (searching) { setScrollTarget({ id: family.id }); return; }
          const opening = !openIds.includes(family.id);
          if (!opening) keepPlaceOnClose(family.id);
          setOpenIds((ids) => ids.includes(family.id) ? ids.filter((id) => id !== family.id) : [...ids, family.id]);
          if (opening) setScrollTarget({ id: family.id });
        };
        return <section key={family.id} hidden={familyHidden} aria-labelledby={`menu-famille-${family.id}`} data-menu-family={family.id}
          className={`${familyHidden ? "hidden" : "block"} min-w-0 rounded-md border border-slate-200 bg-white shadow-sm`}>
          <button type="button" onClick={toggle} aria-expanded={open} aria-controls={`menu-famille-outils-${family.id}`}
            className={`flex min-h-14 w-full min-w-0 items-center gap-3 rounded-md p-3 text-left transition hover:bg-slate-50 lg:min-h-16 lg:gap-3.5 lg:px-[18px] lg:py-3.5 ${open ? "rounded-b-none border-b border-slate-100" : ""}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white lg:h-9 lg:w-9 ${family.colorClass}`}><FamilyIcon className="h-[17px] w-[17px] lg:h-[19px] lg:w-[19px]" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span id={`menu-famille-${family.id}`} className="block break-words text-[15px] font-bold text-ink lg:text-base">{family.title}</span>
              <span className="hidden break-words text-[12.5px] text-slate-500 lg:block">{family.subtitle}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600" data-menu-family-count>
              {searching ? `${matches.length} sur ${family.tools.length}` : menuToolCountLabel(family.tools.length)}
            </span>
            <ChevronDown className={`h-5 w-5 shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
          <div id={`menu-famille-outils-${family.id}`} className={open ? "grid min-w-0 gap-2 p-2.5 lg:px-[18px] lg:pb-4 lg:pt-3" : "contents"}>
            {family.tools.map((tool) => {
              const hidden = !open || !menuToolMatches(tool, query);
              if (tool.render) {
                const trigger: MenuToolTrigger = (openTool, extra) => <ToolCard tool={tool} query={query} hidden={hidden} onClick={openTool} description={extra?.description} />;
                return <MenuToolTriggerContext.Provider key={tool.key} value={trigger}>{tool.render(trigger)}</MenuToolTriggerContext.Provider>;
              }
              return <ToolCard key={tool.key} tool={tool} query={query} hidden={hidden} onClick={tool.onOpen} />;
            })}
          </div>
        </section>;
      })}
    </div>
    <div className="min-w-0" data-menu-footer>
      {footer}
      <div ref={spacerRef} aria-hidden="true" data-menu-bottom-space />
    </div>
  </div>;
}
