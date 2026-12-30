import { useRef, useState, type ReactNode } from "react";
import { daysBetween } from "../../../api/_lib/leaveRules.js";
import { ABSENCE_REASONS, absenceDatesProblem, absenceReasonProblem, DETAIL_MAX } from "../../../api/_lib/studentAbsenceRules.js";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { FrenchDateField } from "../../components/ui/FrenchDateField";
import { Notice } from "../../components/ui/Notice";
import { randomId } from "../../utils/randomId";
import { dayCount } from "./absenceView";

export type AbsenceInput = { from: string; to: string; reason: string; detail: string };
const EMPTY: AbsenceInput = { from: "", to: "", reason: "", detail: "" };

/** Dates, motif et boutons, communs à la demande du parent et à l'absence enregistrée en personne. */
export function AbsenceFields({ today, reasonNote, submitLabel, busyLabel, busy, error, chosen, missing, children, onCancel, onSubmit }: {
  today: string; reasonNote: string; submitLabel: string; busyLabel: string; busy: boolean; error: unknown;
  /** Élèves choisis (pour reconnaître un même envoi répété) et ce qui manque dans ce choix. */
  chosen: string; missing: string;
  children: ReactNode; onCancel: () => void; onSubmit: (value: AbsenceInput, requestId: string) => void;
}) {
  const [value, setValue] = useState(EMPTY), [problem, setProblem] = useState("");
  // Même contenu envoyé deux fois (connexion coupée) = même numéro : le serveur ne crée rien de plus.
  const sent = useRef({ content: "", id: "" });
  const set = (part: Partial<AbsenceInput>) => { setValue((current) => ({ ...current, ...part })); setProblem(""); };
  const whole = Boolean(value.from && value.to && value.to >= value.from);
  function submit() {
    const found = missing || absenceDatesProblem(value, today) || absenceReasonProblem(value);
    setProblem(found);
    if (found) return;
    const content = JSON.stringify([chosen, value]);
    if (sent.current.content !== content) sent.current = { content, id: randomId("absence") };
    onSubmit({ ...value, detail: value.reason === "other" ? value.detail.trim() : "" }, sent.current.id);
  }
  return <form className="grid min-w-0 gap-3" data-absence-form noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
    {children}
    <div className="grid min-w-0 gap-1">
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <FrenchDateField label="Du" value={value.from} onChange={(from) => set({ from, ...(value.to ? {} : { to: from }) })} />
        <FrenchDateField label="Au" value={value.to} onChange={(to) => set({ to })} />
      </div>
      {whole && <p data-texte-non className="text-sm font-semibold text-slate-600">{dayCount(daysBetween(value.from, value.to))}</p>}
      <p className="text-xs text-slate-600">Une absence peut commencer 7 jours avant aujourd'hui, et durer 14 jours au plus, week-end compris.</p>
    </div>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Motif (obligatoire)<select className="input" value={value.reason} onChange={(event) => set({ reason: event.target.value })}>
      <option value="">Choisir le motif</option>{Object.entries(ABSENCE_REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    {value.reason === "other" && <label className="grid min-w-0 gap-1 text-sm font-semibold">Préciser le motif<input className="input" maxLength={DETAIL_MAX} value={value.detail} onChange={(event) => set({ detail: event.target.value })} /></label>}
    <p className="text-xs text-slate-600">{reasonNote}</p>
    {problem ? <Notice tone="error" role="alert">{problem}</Notice> : <ErrorNotice error={error} />}
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={onCancel}>Annuler</button>
      <button type="submit" className="primary-button justify-center" disabled={busy}><ButtonLoading busy={busy} label={busyLabel} shortLabel={busyLabel}>{submitLabel}</ButtonLoading></button>
    </ButtonBar>
  </form>;
}
