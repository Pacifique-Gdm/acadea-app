import { useState, type ReactNode } from "react";
import { daysBetween } from "../../../api/_lib/leaveRules.js";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { useDrawerLevel } from "../../components/ui/drawerLevel";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { FrenchDateField } from "../../components/ui/FrenchDateField";
import { Notice } from "../../components/ui/Notice";
import type { PauseRange, SchoolLeaveView, SchoolPauseCard, StaffLeaveCard } from "../../services/provisioning";
import { datesProblem, dayCount, LEAVE_TYPE_OPTIONS, sameDates } from "./leaveView";

type Dates = { from: string; to: string };
type FormProps = { busy: boolean; error: unknown; onCancel: () => void };
export type PauseInput = { name: string; ranges: PauseRange[] };
export type LeaveInput = { personId: string; type: string; reason: string; from: string; to: string | null };

const EMPTY: Dates = { from: "", to: "" };
function CheckLine({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-ink">
    <input type="checkbox" className="h-5 w-5 shrink-0 accent-mint" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span className="min-w-0 break-words">{children}</span>
  </label>;
}
function DatesFields({ value, onChange, oneDay, openEnd = false }: { value: Dates; onChange: (value: Dates) => void; oneDay: boolean; openEnd?: boolean }) {
  return <div className={`grid min-w-0 gap-2 ${oneDay || openEnd ? "" : "grid-cols-2"}`}>
    <FrenchDateField label={oneDay ? "Le" : "Du"} value={value.from} onChange={(from) => onChange({ ...value, from })} />
    {!oneDay && !openEnd && <FrenchDateField label="Au" value={value.to} onChange={(to) => onChange({ ...value, to })} />}
  </div>;
}
function Footer({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
  return <ButtonBar className="grid grid-cols-2 gap-2">
    <button type="button" className="secondary-button justify-center" disabled={busy} onClick={onCancel}>Annuler</button>
    <button type="submit" className="primary-button justify-center" disabled={busy}><ButtonLoading busy={busy} label="Enregistrement…" shortLabel="Enregistrement…">Enregistrer</ButtonLoading></button>
  </ButtonBar>;
}

/** Ajouter ou corriger une pause : une ou plusieurs sections, les mêmes dates ou des dates différentes. */
export function PauseForm({ pause, sections, busy, error, onCancel, onSave }: FormProps & { pause?: SchoolPauseCard; sections: string[]; onSave: (value: PauseInput) => void }) {
  const [name, setName] = useState(pause?.name ?? "");
  const whole = Boolean(pause?.ranges.some((range) => range.section === null));
  const [chosen, setChosen] = useState<string[]>(whole ? sections : pause?.ranges.flatMap((range) => range.section ?? []) ?? []);
  const [all, setAll] = useState(whole || (!pause && sections.length < 2));
  const [oneDay, setOneDay] = useState(Boolean(pause?.ranges.every((range) => range.from === range.to)));
  const [different, setDifferent] = useState(Boolean(pause && !sameDates(pause.ranges)));
  const [common, setCommon] = useState<Dates>(pause ? { from: pause.ranges[0].from, to: pause.ranges[0].to } : EMPTY);
  const [bySection, setBySection] = useState<Record<string, Dates>>(Object.fromEntries(pause?.ranges.flatMap((range) => (range.section ? [[range.section, { from: range.from, to: range.to }]] : [])) ?? []));
  const [problem, setProblem] = useState("");
  const [touched, setTouched] = useState(false);
  useDrawerLevel({ back: onCancel, dirty: touched, locked: busy });
  const selected = all ? sections : sections.filter((section) => chosen.includes(section));
  const split = different && selected.length > 1;
  const datesOf = (section: string) => bySection[section] ?? common;

  function submit() {
    const range = (section: string | null, dates: Dates): PauseRange => ({ section, from: dates.from, to: oneDay ? dates.from : dates.to });
    const missing = !name.trim() ? "Donnez un nom à la pause." : !all && !selected.length ? "Choisissez au moins une section."
      : split ? selected.map((section) => { const text = datesProblem(datesOf(section), { oneDay }); return text && `${section} : ${text}`; }).find(Boolean) ?? "" : datesProblem(common, { oneDay });
    setProblem(missing);
    if (!missing) onSave({ name: name.trim(), ranges: split ? selected.map((section) => range(section, datesOf(section))) : all ? [range(null, common)] : selected.map((section) => range(section, common)) });
  }
  const countOf = (dates: Dates) => (dates.from && !datesProblem(dates, { oneDay }) ? dayCount(oneDay ? 1 : daysBetween(dates.from, dates.to)) : "");

  return <form className="grid min-w-0 gap-3" data-pause-form noValidate onChange={() => setTouched(true)} onSubmit={(event) => { event.preventDefault(); submit(); }}>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Nom<input className="input" maxLength={80} value={name} placeholder="Ex. : Vacances de Noël" onChange={(event) => setName(event.target.value)} /></label>
    <fieldset className="grid min-w-0 gap-2"><legend className="mb-1 text-sm font-semibold">Sections concernées</legend>
      <CheckLine checked={all} onChange={(checked) => { setAll(checked); setChosen(checked ? sections : []); }}>Toutes les sections</CheckLine>
      {sections.length > 1 && <div className="grid min-w-0 gap-2 min-[360px]:grid-cols-2">{sections.map((section) => <CheckLine key={section} checked={all || chosen.includes(section)}
        onChange={(checked) => { const next = checked ? [...selected, section] : selected.filter((item) => item !== section); setChosen(next); setAll(next.length === sections.length); }}>{section}</CheckLine>)}</div>}
    </fieldset>
    <CheckLine checked={oneDay} onChange={setOneDay}>Un seul jour</CheckLine>
    {selected.length > 1 && <CheckLine checked={different} onChange={setDifferent}>Dates différentes selon la section</CheckLine>}
    {split ? selected.map((section) => <div key={section} className="grid min-w-0 gap-2" data-pause-section={section}>
      <p className="text-sm font-bold text-ink">{section}{countOf(datesOf(section)) && <span className="font-semibold text-slate-600"> · {countOf(datesOf(section))}</span>}</p>
      <DatesFields value={datesOf(section)} oneDay={oneDay} onChange={(dates) => setBySection((current) => ({ ...current, [section]: dates }))} />
    </div>) : <div className="grid min-w-0 gap-2"><DatesFields value={common} oneDay={oneDay} onChange={setCommon} />{!oneDay && countOf(common) && <p data-texte-non className="text-sm font-semibold text-slate-600">{countOf(common)}</p>}</div>}
    {problem ? <Notice tone="error" role="alert">{problem}</Notice> : <ErrorNotice error={error} />}
    <Footer busy={busy} onCancel={onCancel} />
  </form>;
}

/** Ajouter, corriger ou terminer un congé. `fixEnd` : ouvert par « Fixer la fin ». */
export function LeaveForm({ leave, fixEnd = false, view, busy, error, onCancel, onSave }: FormProps & { leave?: StaffLeaveCard; fixEnd?: boolean; view: SchoolLeaveView; onSave: (value: LeaveInput) => void }) {
  const [personId, setPersonId] = useState(leave?.personId ?? "");
  const [type, setType] = useState(leave?.type ?? "");
  const [reason, setReason] = useState(leave?.reason ?? "");
  const [dates, setDates] = useState<Dates>({ from: leave?.from ?? "", to: leave?.to ?? "" });
  const [oneDay, setOneDay] = useState(Boolean(leave?.to && leave.from === leave.to));
  const [openEnd, setOpenEnd] = useState(Boolean(leave && !leave.to && !fixEnd));
  const [problem, setProblem] = useState("");
  const [touched, setTouched] = useState(false);
  useDrawerLevel({ back: onCancel, dirty: touched, locked: busy });
  const people = [...(view.people ?? [])].sort((left, right) => left.name.localeCompare(right.name, "fr"));

  function submit() {
    const missing = !personId ? "Choisissez une personne." : !type ? "Choisissez le type de congé." : type === "other" && !reason.trim() ? "Pour « Autre », écrivez le motif." : datesProblem(dates, { oneDay, openEnd });
    setProblem(missing);
    if (!missing) onSave({ personId, type, reason: reason.trim(), from: dates.from, to: openEnd ? null : oneDay ? dates.from : dates.to });
  }

  return <form className="grid min-w-0 gap-3" data-leave-form noValidate onChange={() => setTouched(true)} onSubmit={(event) => { event.preventDefault(); submit(); }}>
    {leave ? <p className="min-w-0 break-words text-base font-bold text-ink">{leave.personName}<span className="block text-sm font-normal text-slate-600">{leave.personFunction}</span></p>
      : <label className="grid min-w-0 gap-1 text-sm font-semibold">Personne<select className="input" value={personId} onChange={(event) => setPersonId(event.target.value)}>
        <option value="">Choisir une personne</option>{people.map((person) => <option key={person.personId} value={person.personId}>{person.name} · {person.function}</option>)}
      </select></label>}
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Type<select className="input" value={type} onChange={(event) => setType(event.target.value)}>
      <option value="">Choisir le type</option>{LEAVE_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select></label>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">{type === "other" ? "Motif (obligatoire)" : "Motif (facultatif)"}<input className="input" maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} />
      <span className="text-xs font-normal text-slate-600">Le type et le motif sont vus seulement par l'Administrateur, le Secrétaire et, pour un enseignant, par lui-même.</span></label>
    <CheckLine checked={oneDay} onChange={(checked) => { setOneDay(checked); if (checked) setOpenEnd(false); }}>Un seul jour</CheckLine>
    <DatesFields value={dates} oneDay={oneDay} openEnd={openEnd} onChange={setDates} />
    <CheckLine checked={openEnd} onChange={(checked) => { setOpenEnd(checked); if (checked) setOneDay(false); }}>Fin pas encore connue</CheckLine>
    {dates.from && dates.from < view.today && <Notice tone="info">Date passée : les absences déjà comptées ces jours-là deviendront « En congé ».</Notice>}
    {problem ? <Notice tone="error" role="alert">{problem}</Notice> : <ErrorNotice error={error} />}
    <Footer busy={busy} onCancel={onCancel} />
  </form>;
}
