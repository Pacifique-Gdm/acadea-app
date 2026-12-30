import { useFreshDrawer } from "./loadFailures";
import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { chooseDrawerClose, DrawerLevelContext, type DrawerLevel, type DrawerLevelRegistry } from "./drawerLevel";
import { registerOpenDrawer } from "./drawerNavigation";
import { usePhoneBack } from "./phoneBack";
import { hasTypedText } from "./typedFields";
import { useLoneFormFields } from "./formGridLoneFields";
import { ButtonBar } from "./ButtonBar";
import { FicheTete } from "./FicheTete";
import { espacesInsecables } from "../../utils/espacesInsecables";

// Nested drawers must not dispatch Escape/Tab to the consultation underneath.
const drawerStack: symbol[] = [];
let initialOverflow: { body: string; html: string } | undefined;

export function AdminDrawer({
  title: titreRecu,
  shortTitle,
  fiche,
  children,
  toolbar,
  footer,
  onClose: leave,
  closeLabel,
  width = "default",
  coverNavigation = false,
  adaptiveTheme = false,
  dirty = false,
  locked = false,
  asksBeforeClose = false,
  onDiscard,
  phoneEdge = false,
}: {
  title: string;
  /** Titre court sous 640 px, pour que le titre tienne sur une ligne (« Empreintes et Cartes », 23/12/2026). */
  shortTitle?: string;
  /** Fiche d'une personne (30/12/2026) : photo, nom, informations et statut. Au téléphone, dans l'en-tête ; sur ordinateur, la barre du
   * titre garde sa hauteur commune (barreDuHaut.css) avec « titre », et la carte est juste en dessous. « title » reste le nom lu. */
  fiche?: { titre: string; photo: ReactNode; nom: string; infos: ReactNode; statut: string; archive: boolean };
  children: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  closeLabel: string;
  /** « full » : toute la largeur de l'interface, sur ordinateur aussi (demande de Pacifique du 19/12/2026). */
  width?: "default" | "wide" | "full";
  /** Plein écran sur ordinateur : la fenêtre couvre aussi la colonne de gauche (« Créer une école », 19/12/2026). */
  coverNavigation?: boolean;
  adaptiveTheme?: boolean;
  /** Saisie en cours : la croix demande avant de l'abandonner. */
  dirty?: boolean;
  /** Enregistrement ou suppression en cours : la croix est bloquée. */
  locked?: boolean;
  /** Vrai quand `onClose` va poser sa propre question : pas de deuxième question ici. */
  asksBeforeClose?: boolean;
  /**
   * Fermeture sans la question de `onClose`, après « Abandonner » (9/12/2026). Clic sur un onglet pendant une saisie
   * signalée par `asksBeforeClose` (cotes, décision sociale) : « Abandonner la saisie ? » ici, puis `onDiscard`.
   */
  onDiscard?: () => void;
  /** Téléphone : toute la largeur de l'écran, sans marge autour (« Absence justifiée », 29/12/2026). */
  phoneEdge?: boolean;
}) {
  const drawerRef = useRef<HTMLDivElement>(null);
  useLoneFormFields(drawerRef);
  useFreshDrawer(drawerRef);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // « ? » ou « » » ne finit jamais un titre seul sur sa ligne.
  const title = espacesInsecables(titreRecu);
  const titleId = useId();
  // La croix, Échap et le clic à côté passent tous par ici : retour d'un niveau, sinon fermeture.
  const [levels] = useState(() => new Set<{ current: DrawerLevel }>());
  const [locks, setLocks] = useState(0);
  const [registry] = useState<DrawerLevelRegistry>(() => ({
    add: (level) => { levels.add(level); return () => { levels.delete(level); }; },
    lock: () => { setLocks((count) => count + 1); return () => setLocks((count) => count - 1); },
  }));
  const [pendingClose, setPendingClose] = useState<(() => void) | null>(null);
  const blocked = locked || locks > 0;

  function onClose() {
    if (pendingClose) { setPendingClose(null); return; }
    if (blocked) return;
    const current = Array.from(levels, (level) => level.current);
    const choice = chooseDrawerClose(current);
    // Petite fenêtre ou confirmation par-dessus le contenu : elle seule se ferme, la saisie dessous reste.
    if (choice.kind === "above") { choice.run(); return; }
    const action = choice.kind === "back" ? choice.run : leave;
    if (dirty || current.some((level) => level.dirty) || typed()) setPendingClose(() => action);
    else action();
  }
  /** Texte tapé et pas enregistré, même si le contenu du tiroir ne le signale pas lui-même. */
  function typed() { return !asksBeforeClose && hasTypedText(drawerRef.current); }
  // Retour du téléphone : la même fonction que la croix, question comprise.
  usePhoneBack(true, onClose);
  const requestCloseRef = useRef(onClose);
  // Clic sur un onglet de la colonne de gauche (ordinateur) : ferme ce drawer, après « Abandonner la saisie ? » si besoin.
  const discards = asksBeforeClose && onDiscard !== undefined;
  const navigationRef = useRef({ dirty: false, blocked: false, leave, typed });
  useLayoutEffect(() => {
    requestCloseRef.current = onClose;
    navigationRef.current = { dirty: dirty || discards, blocked, leave: discards ? onDiscard : leave, typed };
  });
  useEffect(() => registerOpenDrawer({
    isDirty: () => navigationRef.current.dirty || Array.from(levels).some((level) => level.current.dirty) || navigationRef.current.typed(),
    isBlocked: () => navigationRef.current.blocked,
    leave: () => navigationRef.current.leave(),
    confirm: (proceed) => setPendingClose(() => proceed),
  }), [levels]);

  useEffect(() => {
    const token = Symbol("drawer");
    if (!drawerStack.length) initialOverflow = { body: document.body.style.overflow, html: document.documentElement.style.overflow };
    drawerStack.push(token);
    const previousActiveElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (drawerStack.at(-1) !== token) return;
      if (event.key === "Escape") {
        event.preventDefault();
        requestCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusableElements = drawerRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusableElements || focusableElements.length === 0) return;
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      const index = drawerStack.indexOf(token);
      if (index >= 0) drawerStack.splice(index, 1);
      document.removeEventListener("keydown", handleKeyDown);
      if (!drawerStack.length && initialOverflow) {
        document.body.style.overflow = initialOverflow.body;
        document.documentElement.style.overflow = initialOverflow.html;
        initialOverflow = undefined;
      }
      if (previousActiveElement?.isConnected) previousActiveElement.focus();
    };
  }, []);

  const carte = fiche && <div className="rounded border border-slate-200 bg-white p-3" data-fiche-carte><FicheTete {...fiche} balise="h3" /></div>;
  return (
    <div data-drawer-plein-ecran={coverNavigation ? "" : undefined} className="fixed inset-0 z-50 bg-ink/30 p-3 backdrop-blur-sm max-sm:data-[bord-a-bord]:p-0" data-bord-a-bord={phoneEdge ? "" : undefined} onMouseDown={onClose} role="presentation" data-drawer-overlay>
      <div
        ref={drawerRef}
        className={`box-border ml-auto flex h-full min-h-0 w-full min-w-0 max-w-[calc(100vw-1.5rem)] flex-col rounded border border-slate-200 bg-white p-4 shadow-2xl relative ${width === "full" ? "" : width === "wide" ? "sm:max-w-3xl xl:max-w-4xl" : "sm:max-w-xl"}${adaptiveTheme ? " dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" : ""}${phoneEdge ? " max-sm:max-w-none max-sm:rounded-none max-sm:border-0" : ""}`}
        onMouseDown={(event) => event.stopPropagation()}
        data-drawer-panel
        data-drawer-fresh
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {/* 1.75.0 : titre sur fond plein avec une limite nette ; le contenu défile jusqu'à cette limite (plus de bande à moitié coupée qui flotte sous le titre). */}
        <div data-drawer-head className={`flex min-w-0 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white pb-3${fiche ? " relative lg:static" : ""}${adaptiveTheme ? " dark:border-slate-700 dark:bg-slate-950" : ""}`}>
          {fiche && <div className="flex min-w-0 flex-1 lg:hidden"><FicheTete {...fiche} balise="h2" /></div>}
          {fiche ? <h2 id={titleId} aria-label={title} className="hidden min-w-0 lg:block">{fiche.titre}</h2> : <h2 id={titleId} className="min-w-0">{shortTitle ? <><span className="sm:hidden">{shortTitle}</span><span className="hidden sm:inline">{title}</span></> : title}</h2>}
          <button ref={closeButtonRef} onClick={onClose} disabled={blocked} className={`rounded bg-slate-100 p-2 text-slate-700 disabled:opacity-50${adaptiveTheme ? " dark:bg-slate-800 dark:text-slate-100" : ""}${fiche ? " absolute right-0 top-0 lg:static" : ""}`} aria-label={closeLabel} type="button">
            <X className="h-4 w-4" />
          </button>
        </div>
        {/* Barre de boutons fixe (Coordination) : la carte reste juste sous la barre du titre, avant les boutons. */}
        {carte && toolbar && <div className="hidden shrink-0 pt-3 lg:block">{carte}</div>}
        {toolbar && <div data-drawer-toolbar className="min-w-0 shrink-0 border-b border-slate-100 py-3">{toolbar}</div>}
        <div data-drawer-body className={`min-h-0 min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto pr-1 scrollbar-thin ${toolbar ? "pt-3" : "pt-4"}`}><DrawerLevelContext.Provider value={registry}>{carte && !toolbar ? <div><div className="mb-3 hidden lg:block">{carte}</div><div className="space-y-3">{children}</div></div> : children}</DrawerLevelContext.Provider></div>
        {footer && <div data-drawer-foot className="mt-3 min-w-0 shrink-0 border-t border-slate-100 pt-3">{footer}</div>}
        {pendingClose && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded bg-ink/40 p-4">
            <div role="alertdialog" aria-label="Abandonner la saisie ?" className={`grid w-full max-w-sm gap-3 rounded bg-white p-4 shadow-2xl${adaptiveTheme ? " dark:bg-slate-900" : ""}`}>
              <p className="text-center font-bold">Abandonner la saisie ?</p>
              <ButtonBar className="grid min-w-0 gap-2" style={{ gridTemplateColumns: "repeat(2, minmax(max-content, 1fr))" }}>
                <button type="button" autoFocus className="secondary-button w-full justify-center px-2" onClick={() => setPendingClose(null)}>Continuer la saisie</button>
                <button type="button" className="primary-button w-full justify-center px-2" onClick={() => { setPendingClose(null); pendingClose(); }}>Abandonner</button>
              </ButtonBar>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
