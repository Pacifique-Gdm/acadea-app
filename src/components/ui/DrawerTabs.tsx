import type { CSSProperties } from "react";
import { ButtonBar } from "./ButtonBar";
import { Reserved } from "./Reserved";

/** Au téléphone, les onglets se partagent la largeur dès 320 px, sans marge autour du texte ; sur une police trop large, la barre défile. */
const TAB_ROOM = { "--bar-room": "-0.5rem" } as CSSProperties;
const COLUMNS: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-3" };

/** Petits onglets compacts sous le titre d'un tiroir (à donner à `toolbar`) : même dessin que « Vacances et congés ».
 * `longest` : place gardée pour un onglet dont le nombre arrive après coup, rien ne bouge à l'arrivée. */
export function DrawerTabs<T extends string>({ label, tabs, value, onChange, page }: { label: string; /** Onglets d'un écran : pas de marge de tiroir, une ligne dessous, toute la largeur en parts égales (31/12/2026). */ page?: boolean; tabs: { key: T; label: string; longest?: string }[]; value: T; onChange: (key: T) => void }) {
  return <div className={page ? "min-w-0 border-b border-slate-200" : "-mx-4 -my-3 min-[360px]:ml-0 min-[360px]:mr-1"}>
    <ButtonBar role="tablist" aria-label={label} className={`grid ${COLUMNS[tabs.length] ?? ""} !gap-0`} data-drawer-tabs>
      {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={value === tab.key} style={TAB_ROOM} onClick={() => onChange(tab.key)}
        className={`-mb-px min-h-11 min-w-0 whitespace-nowrap border-b-[3px] px-1 py-2 text-center text-sm ${value === tab.key ? "border-ink font-bold text-ink" : "border-transparent text-slate-600"}`}>{tab.longest ? <Reserved longest={tab.longest}>{tab.label}</Reserved> : tab.label}</button>)}
    </ButtonBar>
  </div>;
}
