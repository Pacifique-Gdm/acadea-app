// Esthétique point 5 (5/12/2026) : ligne « Apparence » du Menu, pour tous les rôles. Elle ouvre un drawer avec
// Clair / Sombre / Automatique (par défaut, suit l'appareil). Le choix reste gardé sur cet appareil.
// Drawer : pleine largeur de l'interface, croix = retour au Menu, rien à charger (affiché tout de suite).
// Lot Accueil (5/12/2026, décision de Pacifique) : chaque mode a un interrupteur à droite ; toucher un mode éteint
// pose la question « Passer en mode … ? » (Annuler / Confirmer, 50/50). Confirmer : changement immédiat et gardé.
// Annuler ou ✕ : rien ne change. Toucher le mode déjà allumé : rien, pas de question.
import { useEffect, useRef, useState } from "react";
import type { MenuToolTrigger } from "./MenuFamilies";
import { createPortal } from "react-dom";
import { Monitor, Moon, SunMoon, Sun, X } from "lucide-react";
import { AdminDrawer } from "./AdminDrawer";
import { espacesInsecables } from "../../utils/espacesInsecables";
import { appearanceChoices, setAppearance, useAppearance, type Appearance } from "../../utils/appearance";
import { usePhoneBack } from "./phoneBack";
import { ButtonBar } from "./ButtonBar";

const icons: Record<Appearance, typeof Sun> = { light: Sun, dark: Moon, auto: Monitor };
const hints: Record<Appearance, string> = {
  light: "Fond clair, toujours.",
  dark: "Fond sombre, toujours.",
  auto: "Suit le réglage clair ou sombre de l'appareil.",
};

export function appearanceQuestion(value: Appearance) {
  const label = appearanceChoices.find((choice) => choice.value === value)?.label ?? "Automatique";
  return `Passer en mode ${label} ?`;
}

function AppearanceConfirm({ value, onCancel, onConfirm }: { value: Appearance; onCancel: () => void; onConfirm: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  usePhoneBack(true, onCancel);
  useEffect(() => {
    cancelRef.current?.focus();
    // Capturé avant le drawer : Échap ferme la question seulement, et Tab reste dans la question.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
      if (event.key !== "Tab") return;
      event.stopPropagation();
      const buttons = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onCancel]);
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4" data-appearance-confirm-overlay>
      <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="appearance-confirm-title" data-appearance-confirm={value}
        className="w-full max-w-sm min-w-0 rounded-lg border border-slate-200 bg-white p-5 text-ink shadow-xl">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <h2 id="appearance-confirm-title" className="titre-fenetre min-w-0">{espacesInsecables(appearanceQuestion(value))}</h2>
          <button type="button" onClick={onCancel} aria-label="Fermer la question" className="-m-1 shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <ButtonBar className="mt-5 grid grid-cols-2 gap-3">
          <button ref={cancelRef} type="button" onClick={onCancel} data-appearance-cancel
            className="min-w-0 rounded border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold text-ink hover:bg-slate-50">Annuler</button>
          <button type="button" onClick={onConfirm} data-appearance-confirm-button
            className="min-w-0 rounded border border-blue-700 bg-blue-700 px-3 py-2.5 text-sm font-bold text-white hover:bg-blue-800">Confirmer</button>
        </ButtonBar>
      </div>
    </div>,
    document.body,
  );
}

export function AppearanceSettings({ trigger }: { trigger?: MenuToolTrigger } = {}) {
  const appearance = useAppearance();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<Appearance | null>(null);
  const current = appearanceChoices.find((choice) => choice.value === appearance)?.label ?? "Automatique";
  return <>
    {trigger ? trigger(() => { setAsked(null); setOpen(true); }, { description: espacesInsecables(`Clair, sombre ou automatique. Actuellement : ${current}.`) }) : <button type="button" data-appearance-entry onClick={() => { setAsked(null); setOpen(true); }}
      className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint">
      <span className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><SunMoon className="h-5 w-5" /></span>
        <span className="min-w-0">
          <span className="block break-words font-bold text-ink">Apparence</span>
          <span className="mt-1 block break-words text-sm text-slate-500">Clair, sombre ou automatique. Actuellement : {current}.</span>
        </span>
      </span>
    </button>}
    {open && <AdminDrawer title="Apparence" closeLabel="Fermer l'apparence" onClose={() => setOpen(false)}>
      <div className="grid min-w-0 gap-3" data-appearance-settings>
        <p className="note-titre">Le choix reste gardé sur cet appareil. Les PDF restent toujours clairs.</p>
        <div role="radiogroup" aria-label="Apparence d'Acadéa" className="grid min-w-0 gap-2">
          {appearanceChoices.map(({ value, label }) => {
            const Icon = icons[value];
            const selected = appearance === value;
            // Ligne neutre, icône à gauche, petite phrase dessous, interrupteur tout à droite (bleu allumé, gris éteint).
            // Toute la ligne se touche ; le mode déjà allumé ne pose aucune question.
            return <button key={value} type="button" role="radio" aria-checked={selected} data-appearance={value}
              onClick={() => { if (!selected) setAsked(value); }}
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
      {asked && <AppearanceConfirm value={asked} onCancel={() => setAsked(null)} onConfirm={() => { setAppearance(asked); setAsked(null); }} />}
    </AdminDrawer>}
  </>;
}
