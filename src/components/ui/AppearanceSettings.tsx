// Esthétique point 5 (5/12/2026) : carte « Apparence » du Menu, pour tous les rôles.
// Clair / Sombre / Automatique (par défaut, suit l'appareil) ; le choix est gardé sur cet appareil.
import { Monitor, Moon, Sun } from "lucide-react";
import { appearanceChoices, setAppearance, useAppearance, type Appearance } from "../../utils/appearance";

const icons: Record<Appearance, typeof Sun> = { light: Sun, dark: Moon, auto: Monitor };

export function AppearanceSettings() {
  const appearance = useAppearance();
  return <section aria-label="Apparence" data-appearance-settings className="grid gap-2 rounded border border-slate-200 bg-white p-4 text-sm shadow-sm">
    <h3 className="font-bold text-ink">Apparence</h3>
    <p className="text-slate-600">« Automatique » suit le réglage de l'appareil. Le choix est gardé sur cet appareil ; les PDF restent toujours clairs.</p>
    <div role="radiogroup" aria-label="Apparence d'Acadéa" className="grid grid-cols-3 gap-2">
      {appearanceChoices.map(({ value, label }) => {
        const Icon = icons[value];
        const selected = appearance === value;
        return <button key={value} type="button" role="radio" aria-checked={selected} data-appearance={value} onClick={() => setAppearance(value)}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded border px-2 py-3 text-xs font-semibold transition sm:flex-row sm:text-sm ${selected ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300"}`}>
          <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{label}</span>
        </button>;
      })}
    </div>
  </section>;
}
