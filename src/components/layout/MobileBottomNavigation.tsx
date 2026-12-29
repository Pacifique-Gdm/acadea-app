import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { resetTabScroll } from "./tabScrollReset";
import { InstallPwaNavButton } from "./InstallPwaNavButton";
import { NavItemLabel } from "./NavItemLabel";
import { shortNavLabel } from "./navShortLabels";
import { useInstallPwa } from "../../pwaInstallContext";
import { AcadeaLogo } from "../ui/AcadeaLogo";
import { DEFAULT_OFFICIAL_LOGO, useOfficialLogoUrl } from "./officialLogo";
import { leaveDrawersThen, registerPageInput, type PageInput } from "../ui/drawerNavigation";
import { phoneBack, usePhoneBack } from "../ui/phoneBack";
import { hasTypedText, pageHasTypedText } from "../ui/typedFields";
import type { LucideIcon } from "lucide-react";

/** Texte tapé sur la page visible (hors drawers et onglets gardés en mémoire) : même question avant de changer d'onglet. */
const pageInput: PageInput = {
  isDirty: pageHasTypedText,
  confirm: (proceed) => phoneBack.requestClose({ close: proceed, losesInput: () => true }),
};

export type MobileBottomNavigationItem<T extends string> = {
  id: T;
  label: string;
  icon: LucideIcon;
};

export function MobileBottomNavigation<T extends string>({
  ariaLabel,
  items,
  activeId,
  onSelect,
  maxWidthClass = "max-w-4xl",
  trailingItem,
  fitLabels = false,
}: {
  ariaLabel: string;
  items: readonly MobileBottomNavigationItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  maxWidthClass?: string;
  trailingItem?: ReactNode;
  /** Chaque case au moins aussi large que son nom (Super admin, 10/12/2026) : « Coordinations » écrit en entier à 320 et 360. */
  fitLabels?: boolean;
}) {
  // Le bouton « Installer Acadéa » est ajouté ici à tous les rôles qui n'en fournissent pas déjà un.
  const { showInstallButton, installPwa } = useInstallPwa();
  const lastItem = trailingItem ?? (showInstallButton ? <InstallPwaNavButton onInstall={installPwa} /> : undefined);
  const columnCount = items.length + (lastItem ? 1 : 0);
  // Changement d'onglet (par la barre ou par un lien d'une notification) : retour tout en haut.
  // useLayoutEffect passe avant l'affichage et avant les effets de l'onglet ouvert, qui peuvent
  // ensuite faire défiler vers un élément précis.
  const previousActiveId = useRef(activeId);
  const officialLogoUrl = useOfficialLogoUrl();
  // Ordinateur : le bloc du logo, au-dessus de la colonne, a la hauteur de l'en-tête : une seule barre en haut.
  const navRef = useRef<HTMLElement>(null);
  // Hauteur commune dans styles/barreDuHaut.css ; la mesure sert à l'en-tête plus haut (publicité) et au téléphone couché.
  // L'en-tête peut arriver après la colonne, ou être remplacé : il est alors mesuré à son arrivée.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    let header: HTMLElement | null = null;
    const apply = () => {
      // Hauteur exacte : une publicité peut donner 208,75 px, et l'arrondi décalait les deux lignes d'un quart de pixel.
      const height = header?.getBoundingClientRect().height;
      if (height) nav.style.setProperty("--acadea-top-bar-height", `${height}px`);
      else nav.style.removeProperty("--acadea-top-bar-height");
    };
    const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(apply);
    const follow = () => {
      if (header?.isConnected) return;
      const next = document.querySelector<HTMLElement>("header.sticky, header.fixed");
      if (next === header) return;
      sizes?.disconnect();
      header = next;
      if (header) sizes?.observe(header);
      apply();
    };
    follow();
    const arrivals = typeof MutationObserver === "undefined" ? undefined : new MutationObserver(follow);
    arrivals?.observe(document.body, { childList: true, subtree: true });
    return () => { sizes?.disconnect(); arrivals?.disconnect(); };
  }, []);
  useLayoutEffect(() => {
    if (previousActiveId.current === activeId) return;
    previousActiveId.current = activeId;
    resetTabScroll();
  }, [activeId]);

  useEffect(() => registerPageInput(pageInput), []);

  // Retour du téléphone : comme toucher le premier onglet, l'Accueil du rôle.
  const homeId = items[0]?.id;
  usePhoneBack(homeId !== undefined && activeId !== homeId, () => leaveDrawersThen(() => onSelect(homeId)), "onglet", () => hasTypedText());

  return (
    <nav ref={navRef} aria-label={ariaLabel} className="mobile-bottom-navigation">
      {/* Sur ordinateur (1024 px et plus), la barre devient une colonne à gauche ; en haut, dans la barre du haut,
          le logo officiel (le même que la page de connexion) (styles.css). */}
      <div className="mobile-bottom-navigation__brand" data-nav-brand>
        <AcadeaLogo logoUrl={officialLogoUrl} label="Acadéa" className="mobile-bottom-navigation__drawing">
        <img
          src={officialLogoUrl || DEFAULT_OFFICIAL_LOGO}
          alt="Acadéa"
          className="mobile-bottom-navigation__logo"
          decoding="async"
          onError={(event) => {
            if (!event.currentTarget.src.endsWith(DEFAULT_OFFICIAL_LOGO)) event.currentTarget.src = DEFAULT_OFFICIAL_LOGO;
          }}
        />
        </AcadeaLogo>
      </div>
      <div
        className={`mobile-bottom-navigation__grid ${maxWidthClass}`}
        data-nav-even={fitLabels ? undefined : ""}
        style={{ ["--nav-columns" as string]: columnCount, gridTemplateColumns: fitLabels ? `repeat(${columnCount}, minmax(max-content, 1fr))` : `repeat(${columnCount}, minmax(0, 1fr))` }}
      >
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => leaveDrawersThen(() => onSelect(item.id))}
              aria-label={shortNavLabel(item.label) ? item.label : undefined}
              aria-current={active ? "page" : undefined}
              className={`mobile-bottom-navigation__item ${active ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"}`}
            >
              <Icon className={`h-5 w-5 shrink-0 ${active ? "text-blue-700" : "text-slate-400"}`} />
              <NavItemLabel className="mobile-bottom-navigation__label" label={item.label} />
            </button>
          );
        })}
        {lastItem}
      </div>
    </nav>
  );
}
