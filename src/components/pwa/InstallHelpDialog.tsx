import { useEffect, useRef } from "react";
import type { InstallInstructions } from "../../pwaInstall";
import { usePhoneBack } from "../ui/phoneBack";

export function InstallHelpDialog({ instructions, onClose }: { instructions: InstallInstructions; onClose: () => void }) {
  usePhoneBack(true, onClose);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    buttonRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      // Un seul bouton : le clavier reste dans la fenêtre.
      if (event.key === "Tab") event.preventDefault();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previous?.isConnected) previous.focus();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-900/45 p-4" onMouseDown={onClose} role="presentation">
      <div
        className="w-full max-w-sm rounded-xl bg-white p-5 text-ink shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-help-title"
      >
        <h2 id="install-help-title" className="text-base font-bold">Installer Acadéa</h2>
        <p className="text-xs text-slate-500">{instructions.browserName}</p>
        <ol className="my-4 grid gap-2">
          {instructions.steps.map((step, index) => (
            <li key={step} className="flex gap-2.5 text-sm">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-mint/10 text-xs font-bold text-mint" aria-hidden="true">{index + 1}</span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>
        <button ref={buttonRef} type="button" className="primary-button w-full" onClick={onClose}>Compris</button>
      </div>
    </div>
  );
}
