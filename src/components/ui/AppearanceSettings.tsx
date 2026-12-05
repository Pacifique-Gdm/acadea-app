// Esthétique point 5 (5/12/2026) : ligne « Apparence » du Menu, pour tous les rôles. Elle ouvre un drawer avec
// Clair / Sombre / Automatique (par défaut, suit l'appareil). Le choix s'applique tout de suite et reste gardé
// sur cet appareil. Drawer : pleine largeur de l'interface, croix = retour au Menu, rien à charger (affiché tout de suite).
import { useState } from "react";
import { Monitor, Moon, SunMoon, Sun } from "lucide-react";
import { AdminDrawer } from "./AdminDrawer";
import { appearanceChoices, setAppearance, useAppearance, type Appearance } from "../../utils/appearance";

const icons: Record<Appearance, typeof Sun> = { light: Sun, dark: Moon, auto: Monitor };
const hints: Record<Appearance, string> = {
  light: "Fond clair, toujours.",
  dark: "Fond sombre, toujours.",
  auto: "Suit le réglage clair ou sombre de l'appareil.",
};

export function AppearanceSettings() {
  const appearance = useAppearance();
  const [open, setOpen] = useState(false);
  const current = appearanceChoices.find((choice) => choice.value === appearance)?.label ?? "Automatique";
  return <>
    <button type="button" data-appearance-entry onClick={() => setOpen(true)}
      className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint">
      <span className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><SunMoon className="h-5 w-5" /></span>
        <span className="min-w-0">
          <span className="block break-words font-bold text-ink">Apparence</span>
          <span className="mt-1 block break-words text-sm text-slate-500">Clair, sombre ou automatique. Actuellement : {current}.</span>
        </span>
      </span>
    </button>
    {open && <AdminDrawer title="Apparence" closeLabel="Fermer l'apparence" onClose={() => setOpen(false)}>
      <div className="grid min-w-0 gap-3" data-appearance-settings>
        <p className="text-sm text-slate-600">Le choix s'applique tout de suite et reste gardé sur cet appareil. Les PDF restent toujours clairs.</p>
        <div role="radiogroup" aria-label="Apparence d'Acadéa" className="grid min-w-0 gap-2">
          {appearanceChoices.map(({ value, label }) => {
            const Icon = icons[value];
            const selected = appearance === value;
            // Lot Accueil (5/12/2026) : ligne neutre, icône à gauche, petite phrase dessous, interrupteur tout à droite
            // (bleu allumé, gris éteint). Toute la ligne se touche ; toucher le mode déjà allumé ne change rien.
            return <button key={value} type="button" role="radio" aria-checked={selected} data-appearance={value}
              onClick={() => { if (!selected) setAppearance(value); }}
              className="flex min-w-0 items-center gap-3 rounded border border-slate-200 bg-white p-4 text-left text-ink transition hover:border-blue-300">
              <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-bold">{label}</span>
                <span className="block break-words text-sm text-slate-500">{hints[value]}</span>
              </span>
              <span className="appearance-switch" data-appearance-switch={selected ? "on" : "off"} aria-hidden="true"><span /></span>
            </button>;
          })}
        </div>
      </div>
    </AdminDrawer>}
  </>;
}
