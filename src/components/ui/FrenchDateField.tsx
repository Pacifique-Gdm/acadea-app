import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { createPortal, flushSync } from "react-dom";
import "../../styles/champDate.css";
import { deleteStudentBirthDateInput, formatStudentBirthDateInput, guideStudentBirthDateInput, parseStudentBirthDateInput } from "../../utils/studentBirthDate";

// 19/12/2026 (lot « Petits défauts », demande de Pacifique) : une date se tape « jj/mm/aaaa », comme la date de
// naissance de la fiche élève, jamais « dd/mm/yyyy » (texte anglais du calendrier du navigateur).
// La valeur reçue et rendue reste « aaaa-mm-jj » (format enregistré) ; "" quand la case est vide.
// 01/01/2027 : le champ de date de TOUTE l'application. Le petit calendrier (ou Alt + flèche du bas) ouvre celui de l'appareil.
export const FRENCH_DATE_ERROR = "Saisissez une date valide au format jj/mm/aaaa.";
export const INCOMPLETE_DATE_ERROR = "Date incomplète : elle n'est pas prise en compte. Écrivez jj/mm/aaaa.";

/** Ce qui est écrit dans la case → la valeur enregistrée « aaaa-mm-jj », ou la raison du refus. */
export function readFrenchDate(text: string, min?: string, max?: string): { value: string; problem: string } {
  const value = parseStudentBirthDateInput(text);
  if (value === null) return { value: "", problem: text.length === 10 ? FRENCH_DATE_ERROR : INCOMPLETE_DATE_ERROR };
  if (value && min && value < min) return { value: "", problem: `Choisissez une date à partir du ${formatStudentBirthDateInput(min)}.` };
  if (value && max && value > max) return { value: "", problem: `Choisissez une date jusqu'au ${formatStudentBirthDateInput(max)}.` };
  return { value, problem: "" };
}

const ISO = /^\s*\d{4}-\d{2}-\d{2}\s*$/;
/** Date collée ou remplie en « aaaa-mm-jj » : écrite en français ; sinon, les chiffres se rangent en « jj/mm/aaaa ». */
const written = (raw: string) => ISO.test(raw) ? formatStudentBirthDateInput(raw.trim()) : guideStudentBirthDateInput(raw);

/** Une rangée qui défile coupe ce qui dépasse d'elle : le message y est dessiné par-dessus la page. */
const ROW = "[data-button-bar], [data-page-line], [data-barre-haut], [data-accueil-filtres], [data-une-ligne], [data-drawer-line]";

/**
 * Avec `label`, le nom est écrit au-dessus et `className` est celle du cadre. Sans `label`, le champ remplace un simple <input> :
 * `className` est celle de la case, `boxClassName` celle de sa place dans la rangée.
 * `filter` : la date choisit ce qui est montré. Tant qu'elle est incomplète, l'ancienne reste ; en quittant la case, l'ancienne est réécrite.
 */
export function FrenchDateField({ label, "aria-label": spoken, value, onChange, onValidityChange, autoComplete, className, boxClassName = "", min, max, disabled = false, required = false, filter = false, "data-line": line }: {
  label?: string;
  "aria-label"?: string;
  value: string;
  onChange: (value: string) => void;
  /** false tant que la case contient une date incomplète ou impossible. */
  onValidityChange?: (valid: boolean) => void;
  autoComplete?: string;
  className?: string;
  boxClassName?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  filter?: boolean;
  "data-line"?: string;
}) {
  const errorId = useId();
  const [text, setText] = useState(() => formatStudentBirthDateInput(value));
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);
  const emptied = useRef(false);

  // Valeur changée de l'extérieur (autre fiche ouverte) : la case suit. Une saisie en cours, déjà annoncée vide, reste écrite.
  useEffect(() => {
    if (value === "" && emptied.current) return;
    emptied.current = false;
    if (parseStudentBirthDateInput(text) !== value) { setText(formatStudentBirthDateInput(value)); setError(""); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useLayoutEffect(() => {
    // Un formulaire ne part jamais avec une date incomplète ; le navigateur montre cette phrase.
    ref.current?.setCustomValidity(readFrenchDate(text, min, max).problem);
    if (caretRef.current === null) return;
    ref.current?.setSelectionRange(caretRef.current, caretRef.current);
    caretRef.current = null;
  }, [text, min, max]);

  useLayoutEffect(() => {
    const input = error ? ref.current : null;
    if (!input?.closest(ROW)) { setPlace(null); return undefined; }
    // Le message suit la case quand l'écran ou la rangée défile, et s'efface seul.
    const follow = () => { const box = input.getBoundingClientRect(); setPlace({ top: box.bottom + 4, left: Math.max(8, Math.min(box.left, innerWidth - 264)) }); };
    follow();
    const timer = setTimeout(() => setError(""), 8000);
    addEventListener("scroll", follow, true);
    return () => { clearTimeout(timer); removeEventListener("scroll", follow, true); };
  }, [error]);

  function change(next: string, caret: number | null) {
    const read = readFrenchDate(next, min, max);
    caretRef.current = caret;
    setText(next);
    setError(next.length === 10 ? read.problem : "");
    onValidityChange?.(!read.problem);
    if (!read.problem) { emptied.current = false; onChange(read.value); }
    // Dans un formulaire, l'ancienne date ne reste pas cachée derrière une saisie incomplète.
    else if (!filter && value) { emptied.current = true; onChange(""); }
  }

  /** En quittant la case, ou avec Entrée : une date incomplète le dit. */
  function check() {
    const { problem } = readFrenchDate(text, min, max);
    if (!problem) return;
    setError(problem);
    if (filter) { setText(formatStudentBirthDateInput(value)); onValidityChange?.(true); }
  }

  function openCalendar() {
    flushSync(() => setPicking(true));
    try { picker.current?.showPicker(); } catch { picker.current?.focus(); picker.current?.click(); }
  }

  const name = spoken ?? label;
  const field = <>
    <span className={`relative block min-w-0 ${label ? "" : boxClassName}`} data-date-fr data-line={line}>
      <input
        ref={ref}
        value={text}
        aria-label={name}
        onChange={(event) => {
          const raw = event.target.value, next = written(raw);
          change(next, next === guideStudentBirthDateInput(raw) ? guideStudentBirthDateInput(raw.slice(0, event.target.selectionStart ?? raw.length)).length : next.length);
        }}
        onBlur={check}
        onKeyDown={(event) => {
          if (event.altKey && event.key === "ArrowDown") { event.preventDefault(); openCalendar(); return; }
          if (event.key === "Enter") check();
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
          } else if (input.data && /[^0-9]/.test(input.data) && !ISO.test(input.data)) event.preventDefault();
        }}
        onPaste={(event) => {
          event.preventDefault();
          const input = event.currentTarget;
          const start = input.selectionStart ?? 0;
          const end = input.selectionEnd ?? start;
          const pasted = event.clipboardData.getData("text"), whole = written(pasted);
          if (whole !== guideStudentBirthDateInput(pasted)) { change(whole, whole.length); return; }
          const inserted = pasted.replace(/[^0-9]/g, "");
          const prefix = text.slice(0, start);
          change(guideStudentBirthDateInput(prefix + inserted + text.slice(end)), guideStudentBirthDateInput(prefix + inserted).length);
        }}
        type="text"
        inputMode="numeric"
        autoComplete={autoComplete ?? "off"}
        placeholder="jj/mm/aaaa"
        maxLength={10}
        pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}"
        disabled={disabled}
        required={required}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        className={label ? "input min-w-0 font-normal" : className ?? "input min-w-0"}
      />
      {/* Au clavier et à la voix, la date se tape ; le calendrier s'ouvre avec Alt + flèche du bas. */}
      <button type="button" tabIndex={-1} aria-hidden="true" title="Ouvrir le calendrier" disabled={disabled} onClick={openCalendar}><CalendarDays className="h-4 w-4" /></button>
      {picking && <input ref={picker} type="date" tabIndex={-1} aria-hidden="true" value={parseStudentBirthDateInput(text) || ""} min={min} max={max} onBlur={() => setPicking(false)} onChange={(event) => change(formatStudentBirthDateInput(event.target.value), null)} />}
    </span>
    {error && (place
      ? createPortal(<span id={errorId} role="alert" data-date-message style={place}>{error}</span>, document.body)
      : <span id={errorId} role="alert" className="text-sm font-medium text-red-700">{error}</span>)}
  </>;
  return label ? <label className={`grid min-w-0 content-start gap-1 text-sm font-semibold ${className ?? ""}`}>{label}{field}</label> : field;
}
