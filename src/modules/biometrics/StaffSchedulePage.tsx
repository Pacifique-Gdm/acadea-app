// « Horaires du personnel » (maquette acceptée par Pacifique, 25/12/2026) : l'Administrateur règle, pour chaque fonction, les JOURS et
// les heures, avec des exceptions par personne. Rien de réglé : les jours et la journée de l'école. Le dimanche est toujours fermé.
import { useCallback, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { BackLevel } from "../../components/ui/drawerLevel";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { requestStaffSchedule, saveStaffScheduleRequest, type StaffScheduleFunction, type StaffScheduleRule, type StaffScheduleView } from "../../services/provisioning";
import { countLabel } from "../../utils/plural";
import { hourText } from "../../utils/schoolTime.js";
import { Pill } from "./PresenceDeskPage";
import { daysText, WEEK_DAYS, weekdayDayText, type Tone } from "./presenceDesk";

const MODES: Record<StaffScheduleRule["mode"], { label: string; tone: Tone }> = { full_day: { label: "Journée complète", tone: "ok" }, own_hours: { label: "Heures propres", tone: "wait" }, manual_only: { label: "Présence manuelle seulement", tone: "grey" } };
const hoursText = (hours?: { start: string; end: string } | null) => (hours ? `${hourText(hours.start)} – ${hourText(hours.end)}` : "—");

const ruleHours = (rule: StaffScheduleRule, view: StaffScheduleView) => (rule.mode === "manual_only" ? "—" : hoursText(rule.mode === "own_hours" ? { start: rule.start!, end: rule.end! } : view.fullDay?.hours));

type Target = { kind: "function"; item: StaffScheduleFunction } | { kind: "person"; personId: string };

export function StaffSchedulePage({ schoolId }: { schoolId: string }) {
  const [view, setView] = useState<StaffScheduleView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const load = useCallback(async () => {
    setLoadError(null);
    try { setView(await requestStaffSchedule(schoolId)); } catch (error) { setLoadError(error); }
  }, [schoolId]);
  useEffect(() => { void load(); }, [load]);

  if (view && target) return <ScheduleEditor schoolId={schoolId} view={view} target={target} onClose={() => setTarget(null)} onSaved={async () => { await load(); setTarget(null); }} />;
  if (!view) return <div className="grid min-w-0 gap-4">{!loadError && <LoadingSkeleton label="Chargement des horaires du personnel…" shape="rows" />}<ErrorNotice error={loadError} load="Les horaires du personnel n'ont pas pu être chargés" onRetry={load} /></div>;

  const exceptions = view.functions.flatMap((item) => item.people.filter((person) => person.exception).map((person) => ({ ...person, functionName: item.name, rule: person.exception! })));
  const day = view.fullDay;
  const row = (key: string, name: string, detail: string, rule: StaffScheduleRule, open: () => void) => <button key={key} type="button" onClick={open} data-schedule-row
    className="grid min-w-0 grid-cols-1 items-center gap-x-3 gap-y-1 rounded border border-slate-200 bg-white p-3 text-left md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto]">
    <span className="min-w-0"><b className="block break-words text-sm text-ink">{name}</b><small className="block break-words text-xs text-slate-600">{detail}</small></span>
    <span className="min-w-0"><Pill tone={MODES[rule.mode].tone}>{MODES[rule.mode].label}</Pill>
      {rule.mode !== "manual_only" && <small className="mt-1 block break-words text-xs text-slate-600">{daysText(rule.days ?? view.schoolDays)}</small>}</span>
    <span className="flex items-center justify-between gap-1 whitespace-nowrap text-sm font-bold text-ink md:justify-start">{ruleHours(rule, view)}<ChevronRight className="h-4 w-4 text-slate-400" aria-hidden /></span>
  </button>;

  return <div className="grid min-w-0 gap-4" data-staff-schedule>
    <div className="rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
      <b className="block">Journée complète : {day?.hours ? hoursText(day.hours) : "pas encore réglée"}</b>
      <span>{!day ? "Aucun jour de cours dans les deux semaines qui viennent." : !day.hours ? "Le Directeur des études n'a pas encore réglé les périodes de cours : ni retard ni absence ne sont comptés pour le personnel en journée complète."
        : `De la première à la dernière heure de cours de l'école. ${day.date === view.today ? "Aujourd'hui" : "Prochain jour de cours"}, ${weekdayDayText(day.date)}.`}</span>
    </div>
    <section className="grid min-w-0 gap-2"><h2 className="text-base font-bold text-ink">Par fonction</h2>
      {view.functions.map((item) => { const count = item.people.filter((person) => person.exception).length;
        return row(item.key, item.name, [countLabel(item.people.length, "personne", "personnes"), count ? countLabel(count, "exception", "exceptions") : ""].filter(Boolean).join(" · "), item.rule, () => setTarget({ kind: "function", item })); })}
      {!view.functions.length && <p className="text-sm text-slate-500">Aucun membre du personnel administratif dans l'école.</p>}
    </section>
    <section className="grid min-w-0 gap-2"><h2 className="text-base font-bold text-ink">Exceptions par personne</h2>
      {exceptions.map((person) => row(person.personId, person.name, person.functionName, person.rule, () => setTarget({ kind: "person", personId: person.personId })))}
      {!exceptions.length && <p className="text-sm text-slate-500">Aucune exception : chacun suit l'horaire de sa fonction.</p>}
      <button type="button" className="primary-button w-full justify-center" disabled={!view.functions.length} onClick={() => setTarget({ kind: "person", personId: "" })}>Ajouter une exception</button>
    </section>
    <p className="text-sm text-slate-600">Les enseignants suivent leur horaire de cours : ils ne sont pas dans cette liste.</p>
    <ErrorNotice error={loadError} onRetry={load} />
  </div>;
}

function ScheduleEditor({ schoolId, view, target, onClose, onSaved }: { schoolId: string; view: StaffScheduleView; target: Target; onClose: () => void; onSaved: () => Promise<void> }) {
  const people = view.functions.flatMap((item) => item.people.map((person) => ({ ...person, functionName: item.name, functionRule: item.rule })));
  const [personId, setPersonId] = useState(target.kind === "person" ? target.personId : "");
  const person = people.find((item) => item.personId === personId);
  const start = target.kind === "function" ? target.item.rule : person?.exception ?? null;
  const [mode, setMode] = useState<StaffScheduleRule["mode"] | "">(start?.mode ?? "");
  const [from, setFrom] = useState(start?.start ?? "");
  const [to, setTo] = useState(start?.end ?? "");
  const [ownDays, setOwnDays] = useState(Boolean(start?.days));
  const [days, setDays] = useState<string[]>(start?.days ?? view.schoolDays);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const editing = target.kind === "person" && Boolean(target.personId);
  const ready = Boolean(mode) && (target.kind === "function" || Boolean(person)) && (mode !== "own_hours" || (from && to)) && (mode === "manual_only" || !ownDays || days.length > 0);

  async function save(rule: StaffScheduleRule | null) {
    setBusy(true); setError(null);
    try {
      await saveStaffScheduleRequest({ schoolId, ...(target.kind === "function" ? { functionName: target.item.name } : { personId }), rule });
      await onSaved();
    } catch (reason) { setError(reason); setBusy(false); }
  }
  const submit = () => mode && void save({ mode, ...(mode === "own_hours" ? { start: from, end: to } : {}), ...(mode !== "manual_only" && ownDays ? { days } : {}) });

  const workDays = <div className="mt-3 grid min-w-0 gap-2" data-schedule-days>
    <span className="text-sm font-semibold">Jours de travail</span>
    <label className="flex min-w-0 items-center gap-2 text-sm"><input type="radio" className="h-4 w-4 shrink-0" name="schedule-days" checked={!ownDays} onChange={() => setOwnDays(false)} />Jours de l'école ({daysText(view.schoolDays).toLowerCase()})</label>
    <label className="flex min-w-0 items-center gap-2 text-sm"><input type="radio" className="h-4 w-4 shrink-0" name="schedule-days" checked={ownDays} onChange={() => setOwnDays(true)} />Jours choisis</label>
    {ownDays && <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">{WEEK_DAYS.map(([key, label]) => <label key={key} className="flex min-w-0 items-center gap-2 rounded border border-slate-200 p-2 text-sm">
      <input type="checkbox" className="h-4 w-4 shrink-0" checked={days.includes(key)} onChange={() => setDays(days.includes(key) ? days.filter((item) => item !== key) : [...days, key])} />{label}</label>)}</div>}
    <small className="text-xs text-slate-600">Le dimanche est toujours fermé.</small>
  </div>;
  const choice = (value: StaffScheduleRule["mode"], detail: string, more?: React.ReactNode) => <div className={`min-w-0 rounded border p-3 ${mode === value ? "border-2 border-ink bg-slate-50" : "border-slate-200"}`}>
    <label className="flex min-w-0 cursor-pointer items-start gap-3"><input type="radio" className="mt-0.5 h-5 w-5 shrink-0" name="schedule-mode" checked={mode === value} onChange={() => setMode(value)} />
      <span className="min-w-0"><b className="block text-sm text-ink">{MODES[value].label}</b><small className="block break-words text-xs text-slate-600">{detail}</small></span></label>
    {mode === value && more}
  </div>;

  return <div className="grid min-w-0 gap-4" data-staff-schedule-editor><BackLevel close={onClose} />
    <h2 className="break-words text-lg font-bold text-ink">{target.kind === "function" ? `Horaire : ${target.item.name}` : "Exception pour une personne"}</h2>
    {target.kind === "person" && <label className="grid min-w-0 gap-1 text-sm font-semibold">Personne<select className="input min-w-0" value={personId} disabled={editing} onChange={(event) => setPersonId(event.target.value)}>
      <option value="">Choisir</option>{people.filter((item) => editing || !item.exception).map((item) => <option key={item.personId} value={item.personId}>{item.name} · {item.functionName}</option>)}</select></label>}
    <div className="grid min-w-0 gap-2">
      {choice("full_day", view.fullDay?.hours ? `${hoursText(view.fullDay.hours)}, selon les heures de cours de l'école.` : "De la première à la dernière heure de cours de l'école.", workDays)}
      {choice("own_hours", "Une heure d'arrivée et une heure de fin.", <>
        <div className="mt-3 grid min-w-0 grid-cols-2 gap-2">
          <label className="grid min-w-0 gap-1 text-sm font-semibold">Arrivée<input className="input min-w-0" type="time" value={from} onChange={(event) => { setFrom(event.target.value); setError(null); }} /></label>
          <label className="grid min-w-0 gap-1 text-sm font-semibold">Fin<input className="input min-w-0" type="time" value={to} onChange={(event) => { setTo(event.target.value); setError(null); }} /></label>
        </div>{workDays}</>)}
      {choice("manual_only", "Ni retard ni absence calculés : sentinelle, vigile, gardien, agent de sécurité.")}
    </div>
    {mode === "manual_only" && <p className="text-sm text-slate-600">L'Administrateur ou le Secrétaire note la présence dans la Fiche de présence.</p>}
    <p className="text-sm text-slate-600">Un changement compte à partir d'aujourd'hui. Le tout premier réglage vaut aussi pour les jours déjà passés.</p>
    {editing && <button type="button" className="secondary-button w-full justify-center text-coral" disabled={busy} onClick={() => void save(null)}>Retirer l'exception</button>}
    <ErrorNotice error={error} />
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={onClose}>Annuler</button>
      <button type="button" className="primary-button justify-center" disabled={busy || !ready} onClick={submit}><ButtonLoading busy={busy} label="Enregistrement…" shortLabel="Enregistrement…">Enregistrer</ButtonLoading></button>
    </ButtonBar>
  </div>;
}
