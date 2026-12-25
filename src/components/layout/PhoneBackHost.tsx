import { useEffect, useSyncExternalStore } from "react";
import { phoneBack, usePhoneBack } from "../ui/phoneBack";
import { clickLosesTypedText, noteLeaving, noteTyping, rememberField } from "../ui/typedFields";
import { ButtonBar } from "../ui/ButtonBar";

/** Retour du téléphone : écoute le navigateur, affiche le message de sortie et la question « Abandonner la saisie ? ». */
export function PhoneBackHost() {
  const { quitting, question } = useSyncExternalStore(phoneBack.subscribe, phoneBack.getNotice);
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => phoneBack.onPopState(event.state);
    const onGesture = () => {
      // Seulement après un vrai geste reconnu par le navigateur (un simple défilement n'en est pas un).
      if (navigator.userActivation && !navigator.userActivation.isActive) return;
      phoneBack.gesture();
    };
    const onFocus = (event: FocusEvent) => rememberField(event.target);
    const onInput = (event: Event) => noteTyping(event.target);
    const onBlur = (event: FocusEvent) => noteLeaving(event.target);
    // Échap pendant la question = « Continuer la saisie », sans fermer le tiroir du dessous.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !phoneBack.getNotice().question) return;
      event.preventDefault();
      event.stopPropagation();
      phoneBack.answer(false);
    };
    // Bouton « Annuler » (ou marqué `data-perd-saisie`) avec du texte tapé : la question d'abord ; « Abandonner »
    // refait le même clic. Un bouton bloqué pendant un enregistrement ne reçoit aucun clic : rien ne change.
    let replaying: Element | null = null;
    const onCancelClick = (event: MouseEvent) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (!button || button.disabled || button === replaying || !clickLosesTypedText(button)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      phoneBack.requestClose({ losesInput: () => true, close: () => {
        if (!button.isConnected || button.disabled) return;
        replaying = button;
        try { button.click(); } finally { replaying = null; }
      } });
    };
    const gestures = ["pointerup", "click", "keydown"] as const;
    window.addEventListener("popstate", onPopState);
    gestures.forEach((name) => window.addEventListener(name, onGesture, true));
    document.addEventListener("focusin", onFocus);
    document.addEventListener("input", onInput);
    document.addEventListener("focusout", onBlur);
    window.addEventListener("keydown", onEscape, true);
    window.addEventListener("click", onCancelClick, true);
    return () => {
      window.removeEventListener("popstate", onPopState);
      gestures.forEach((name) => window.removeEventListener(name, onGesture, true));
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("input", onInput);
      document.removeEventListener("focusout", onBlur);
      window.removeEventListener("keydown", onEscape, true);
      window.removeEventListener("click", onCancelClick, true);
    };
  }, []);
  usePhoneBack(Boolean(question), () => phoneBack.answer(false));

  return <>
    {question && (
      <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-ink/40 p-4">
        <div role="alertdialog" aria-modal="true" aria-label="Abandonner la saisie ?" className="grid w-full max-w-sm gap-3 rounded bg-white p-4 shadow-2xl">
          <p className="text-center font-bold">Abandonner la saisie ?</p>
          <ButtonBar className="grid min-w-0 gap-2" style={{ gridTemplateColumns: "repeat(2, minmax(max-content, 1fr))" }}>
            <button type="button" autoFocus className="secondary-button w-full justify-center px-2" onClick={() => phoneBack.answer(false)}>Continuer la saisie</button>
            <button type="button" className="primary-button w-full justify-center px-2" onClick={() => phoneBack.answer(true)}>Abandonner</button>
          </ButtonBar>
        </div>
      </div>
    )}
    {quitting && <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[1000] flex justify-center px-4">
      <p className="rounded-full px-4 py-3 text-center text-sm font-semibold shadow-lg" style={{ backgroundColor: "#0f172a", color: "#ffffff", border: "1px solid #64748b" }}>Appuyez encore une fois pour quitter Acadéa</p>
    </div>}
  </>;
}
