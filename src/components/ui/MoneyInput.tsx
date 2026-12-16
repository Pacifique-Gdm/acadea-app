import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { formatMoneyInput, parseMoneyEdit } from "../../utils/currency";
import { moneyInputCaret } from "../../utils/moneyInputCaret";

export function MoneyInput({ value, onChange, className = "input", placeholder = "Montant", disabled, max, ariaLabel, style }: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  max?: number;
  ariaLabel?: string;
  /** Placement dans une grille (par exemple 3 par rangée au téléphone). */
  style?: CSSProperties;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<{ raw: string; position: number } | null>(null);
  const [revision, setRevision] = useState(0);
  useLayoutEffect(() => {
    const pending = pendingCaret.current;
    const input = inputRef.current;
    if (!pending || !input || document.activeElement !== input) return;
    const position = moneyInputCaret(pending.raw, pending.position, input.value);
    input.setSelectionRange(position, position);
    pendingCaret.current = null;
  }, [value, revision]);
  return <input
    ref={inputRef}
    value={formatMoneyInput(value)}
    onChange={(event) => {
      pendingCaret.current = { raw: event.target.value, position: event.target.selectionStart ?? event.target.value.length };
      onChange(parseMoneyEdit(event.target.value, (event.nativeEvent as InputEvent).inputType ?? ""));
      // Repositionne aussi le curseur quand seule une espace de regroupement
      // change : la valeur numérique normalisée peut alors rester identique.
      setRevision((current) => current + 1);
    }}
    type="text"
    inputMode="decimal"
    autoComplete="off"
    disabled={disabled}
    data-max={max}
    className={className}
    style={style}
    placeholder={placeholder}
    aria-label={ariaLabel}
  />;
}
