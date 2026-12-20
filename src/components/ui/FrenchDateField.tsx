import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { deleteStudentBirthDateInput, formatStudentBirthDateInput, guideStudentBirthDateInput, parseStudentBirthDateInput } from "../../utils/studentBirthDate";

// 19/12/2026 (lot « Petits défauts », demande de Pacifique) : une date se tape « jj/mm/aaaa », comme la date de
// naissance de la fiche élève, jamais « dd/mm/yyyy » (texte anglais du calendrier du navigateur).
// La valeur reçue et rendue reste « aaaa-mm-jj » (format enregistré) ; "" quand la case est vide.
export const FRENCH_DATE_ERROR = "Saisissez une date valide au format jj/mm/aaaa.";

export function FrenchDateField({ label, value, onChange, onValidityChange, autoComplete, className = "" }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** false tant que la case contient une date incomplète ou impossible. */
  onValidityChange?: (valid: boolean) => void;
  autoComplete?: string;
  className?: string;
}) {
  const errorId = useId();
  const [text, setText] = useState(() => formatStudentBirthDateInput(value));
  const [error, setError] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);

  // Valeur changée de l'extérieur (autre fiche ouverte) : la case suit.
  useEffect(() => {
    if (parseStudentBirthDateInput(text) !== value) setText(formatStudentBirthDateInput(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useLayoutEffect(() => {
    if (caretRef.current === null) return;
    ref.current?.setSelectionRange(caretRef.current, caretRef.current);
    caretRef.current = null;
  }, [text]);

  function change(next: string, caret: number) {
    const parsed = parseStudentBirthDateInput(next);
    caretRef.current = caret;
    setText(next);
    setError(parsed === null && next.length === 10 ? FRENCH_DATE_ERROR : "");
    onValidityChange?.(parsed !== null);
    if (parsed !== null) onChange(parsed);
  }

  return (
    <label className={`grid min-w-0 gap-1 text-sm font-semibold ${className}`}>
      {label}
      <input
        ref={ref}
        value={text}
        onChange={(event) => {
          const raw = event.target.value;
          change(guideStudentBirthDateInput(raw), guideStudentBirthDateInput(raw.slice(0, event.target.selectionStart ?? raw.length)).length);
        }}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === "Backspace" || event.key === "Delete") {
            event.preventDefault();
            const edit = deleteStudentBirthDateInput(text, event.currentTarget.selectionStart ?? 0, event.currentTarget.selectionEnd ?? 0, event.key === "Backspace");
            change(edit.value, edit.caret);
          } else if (event.key.length === 1 && !/^[0-9]$/.test(event.key)) event.preventDefault();
        }}
        onBeforeInput={(event) => {
          const input = event.nativeEvent as InputEvent;
          if (input.inputType === "deleteContentBackward" || input.inputType === "deleteContentForward") {
            event.preventDefault();
            const edit = deleteStudentBirthDateInput(text, event.currentTarget.selectionStart ?? 0, event.currentTarget.selectionEnd ?? 0, input.inputType === "deleteContentBackward");
            change(edit.value, edit.caret);
          } else if (input.data && /[^0-9]/.test(input.data)) event.preventDefault();
        }}
        onPaste={(event) => {
          event.preventDefault();
          const input = event.currentTarget;
          const start = input.selectionStart ?? 0;
          const end = input.selectionEnd ?? start;
          const inserted = event.clipboardData.getData("text").replace(/[^0-9]/g, "");
          const prefix = text.slice(0, start);
          change(guideStudentBirthDateInput(prefix + inserted + text.slice(end)), guideStudentBirthDateInput(prefix + inserted).length);
        }}
        type="text"
        inputMode="numeric"
        autoComplete={autoComplete}
        placeholder="jj/mm/aaaa"
        maxLength={10}
        pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}"
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        className="input min-w-0 font-normal"
      />
      {error && <span id={errorId} role="alert" className="text-sm font-medium text-red-700">{error}</span>}
    </label>
  );
}
