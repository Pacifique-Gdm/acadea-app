import { useId, type InputHTMLAttributes } from "react";

// 19/12/2026 (lot « Petits défauts », demande de Pacifique) : plus jamais « Choose File / No file chosen » en anglais.
// Le vrai champ fichier reste dans la page (caché à l'œil, pas aux lecteurs d'écran ni aux tests) ; on voit un
// bouton en français, comme « Choisir une image » de la fiche élève, et le nom du fichier choisi dessous.
type NativeFileProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "id" | "children">;

export function FileChooserButton({ buttonLabel, chosenLabel, emptyLabel = "Aucun fichier choisi", showChosen = true, ...input }: NativeFileProps & {
  /** Texte du bouton : « Choisir une photo », « Choisir un fichier »… */
  buttonLabel: string;
  /** Nom du fichier choisi (affiché sous le bouton). */
  chosenLabel?: string | null;
  emptyLabel?: string;
  /** false quand la liste des fichiers est montrée ailleurs (pièces jointes multiples). */
  showChosen?: boolean;
}) {
  const id = useId();
  const disabled = Boolean(input.disabled);
  return (
    <span className="grid min-w-0 gap-1" data-choix-fichier>
      <input {...input} id={id} type="file" className="sr-only" />
      <label htmlFor={id} className={`secondary-button w-full cursor-pointer justify-center ${disabled ? "pointer-events-none opacity-60" : ""}`}>{buttonLabel}</label>
      {showChosen && <span className="min-w-0 break-words text-xs font-medium text-slate-500">{chosenLabel || emptyLabel}</span>}
    </span>
  );
}
