import { useLayoutEffect, useRef, type ReactNode } from "react";
import { resetTabScroll } from "./tabScrollReset";
import { InstallPwaNavButton } from "./InstallPwaNavButton";
import { NavItemLabel } from "./NavItemLabel";
import { shortNavLabel } from "./navShortLabels";
import { useInstallPwa } from "../../pwaInstallContext";
import { leaveDrawersThen } from "../ui/drawerNavigation";
import type { LucideIcon } from "lucide-react";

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
}: {
  ariaLabel: string;
  items: readonly MobileBottomNavigationItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  maxWidthClass?: string;
  trailingItem?: ReactNode;
}) {
  // Le bouton « Installer Acadéa » est ajouté ici à tous les rôles qui n'en fournissent pas déjà un.
  const { showInstallButton, installPwa } = useInstallPwa();
  const lastItem = trailingItem ?? (showInstallButton ? <InstallPwaNavButton onInstall={installPwa} /> : undefined);
  const columnCount = items.length + (lastItem ? 1 : 0);
  // Changement d'onglet (par la barre ou par un lien d'une notification) : retour tout en haut.
  // useLayoutEffect passe avant l'affichage et avant les effets de l'onglet ouvert, qui peuvent
  // ensuite faire défiler vers un élément précis.
  const previousActiveId = useRef(activeId);
  useLayoutEffect(() => {
    if (previousActiveId.current === activeId) return;
    previousActiveId.current = activeId;
    resetTabScroll();
  }, [activeId]);

  return (
    <nav aria-label={ariaLabel} className="mobile-bottom-navigation">
      {/* Sur ordinateur (1024 px et plus), la barre devient une colonne à gauche, avec « Acadéa » en haut (styles.css). */}
      <p className="mobile-bottom-navigation__brand" data-nav-brand>Acadéa</p>
      <div
        className={`mobile-bottom-navigation__grid ${maxWidthClass}`}
        style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}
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
