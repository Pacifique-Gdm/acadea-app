import { useState } from "react";
import { AdminDrawer } from "../../components/ui";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import type { SchoolSection } from "../../types";
import { countLabel, plural } from "../../utils/plural";
import type { SectionAuthority } from "../../utils/sectionAuthority";
import { userFacingError } from "../../utils/userFacingError";
import { listHourBlocks, removeHourBlock, saveHourBlock, type ManagedBlockedHours } from "./hourBlocksClient";
import { STUDY_DAYS, studyDayLabel } from "./studySchedule";
import { studyClassSection, studyVacationLabels } from "./studyScope";
import type { SchedulePeriod, StudyClass, StudyDay, StudyVacation } from "./studyTypes";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

const RECESS = "Récréation";
type Range = { startTime: string; endTime: string };
const rangeKey = (range: Range) => `${range.startTime}|${range.endTime}`;
const hour = (value: string) => value.replace(":", "\u00a0h\u00a0");
const rangeLabel = (range: Range) => `${hour(range.startTime)} – ${hour(range.endTime)}`;
const choice = (selected: boolean) => `secondary-button min-w-0 justify-center px-1 ${selected ? "horaire-choisi" : ""}`;

/** « Lundi à vendredi », « Mercredi », « Lundi, jeudi ». */
export function daysLabel(days: readonly StudyDay[]) {
  const ordered = STUDY_DAYS.filter((day) => days.includes(day));
  const first = STUDY_DAYS.indexOf(ordered[0]);
  const following = ordered.length > 2 && ordered.every((day, index) => STUDY_DAYS[first + index] === day);
  const names = ordered.map((day, index) => index ? studyDayLabel(day).toLocaleLowerCase("fr") : studyDayLabel(day));
  return following ? `${names[0]} à ${names.at(-1)}` : names.join(", ");
}

/** Heures qui se suivent écrites d'un trait : 10 h 20 – 12 h 00. */
export function rangesLabel(ranges: readonly Range[]) {
  const merged: Range[] = [];
  for (const range of [...ranges].sort((left, right) => left.startTime.localeCompare(right.startTime))) {
    const last = merged.at(-1);
    if (last && last.endTime === range.startTime) last.endTime = range.endTime; else merged.push({ ...range });
  }
  return merged.map(rangeLabel).join(", ");
}

/** Heures proposées : celles des périodes actives des classes concernées, plus celles déjà choisies. */
export function selectableRanges(input: { periods: readonly SchedulePeriod[]; classes: readonly StudyClass[]; section?: SchoolSection; vacation?: StudyVacation; kept: readonly Range[] }) {
  const sectionOfClass = new Map(input.classes.map((item) => [item.id, studyClassSection(item)]));
  const usable = input.periods.filter((period) => period.active && period.startTime && period.endTime
    && (!input.vacation || (period.vacation ?? "morning") === input.vacation)
    && (!input.section || !period.targetPairs?.length || period.targetPairs.some((pair) => sectionOfClass.get(pair.split("|")[0]) === input.section)));
  return [...new Map([...input.kept, ...usable].map((item) => [rangeKey(item), { startTime: item.startTime, endTime: item.endTime, rest: usable.some((period) => rangeKey(period) === rangeKey(item) && period.type !== "course") }])).values()]
    .sort((left, right) => left.startTime.localeCompare(right.startTime) || left.endTime.localeCompare(right.endTime));
}

interface Draft { id?: string; updatedAt?: string; label: string; section?: SchoolSection; vacation?: StudyVacation; days: StudyDay[]; ranges: Range[] }

export function BlockedHoursDrawer({ schoolId, schoolYearId, blocks, onBlocks, authority, periods, classes, days, onClose }: {
  schoolId: string; schoolYearId: string; blocks: ManagedBlockedHours[]; onBlocks: (blocks: ManagedBlockedHours[]) => void; authority: SectionAuthority;
  periods: SchedulePeriod[]; classes: StudyClass[]; days: readonly StudyDay[]; onClose: () => void;
}) {
  const scope = { schoolId, schoolYearId };
  const canChooseSchool = authority.wholeSchool;
  const [sectionView, setSectionView] = useState<SchoolSection>();
  const [draft, setDraft] = useState<Draft>();
  const [removing, setRemoving] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const shown = blocks.filter((item) => !sectionView || item.section === sectionView);
  const ranges = draft ? selectableRanges({ periods, classes, section: draft.section, vacation: draft.vacation, kept: draft.ranges }) : [];
  const canAdd = canChooseSchool || authority.sections.length > 0;

  function open(item?: ManagedBlockedHours) {
    setDraft(item ? { id: item.id, updatedAt: item.updatedAt, label: item.label, section: item.section, vacation: item.vacation, days: item.days, ranges: item.ranges }
      : { label: RECESS, section: sectionView ?? (canChooseSchool ? undefined : authority.sections[0]), days: [], ranges: [] });
    setRemoving(undefined); setError(""); setSuccess("");
  }
  async function run(action: () => Promise<ManagedBlockedHours[]>, done: string) {
    if (busy) return;
    setBusy(true); setError(""); setSuccess("");
    try { onBlocks(await action()); setDraft(undefined); setRemoving(undefined); setSuccess(done); }
    catch (cause) {
      setError(userFacingError(cause, "Enregistrement impossible."));
      // La liste a peut-être changé ailleurs : on remontre la vraie.
      void listHourBlocks(scope).then(onBlocks).catch(() => undefined);
    } finally { setBusy(false); }
  }
  function save() {
    if (!draft) return;
    if (!draft.label.trim()) return setError("Donnez un nom à cette heure réservée.");
    if (!draft.days.length) return setError("Choisissez au moins un jour.");
    if (!draft.ranges.length) return setError("Choisissez au moins une heure.");
    const { updatedAt, ...block } = draft;
    void run(() => saveHourBlock(scope, block, updatedAt), "Heure réservée enregistrée. Elle sera respectée à la prochaine génération de l’horaire.");
  }
  const toggleDay = (day: StudyDay) => setDraft((current) => current && { ...current, days: current.days.includes(day) ? current.days.filter((item) => item !== day) : [...current.days, day] });
  const toggleRange = (range: Range) => setDraft((current) => current && { ...current, ranges: current.ranges.some((item) => rangeKey(item) === rangeKey(range)) ? current.ranges.filter((item) => rangeKey(item) !== rangeKey(range)) : [...current.ranges, { startTime: range.startTime, endTime: range.endTime }] });

  return <AdminDrawer title={draft ? draft.id ? "Modifier l’heure réservée" : "Réserver une heure" : "Heures réservées"} closeLabel="Fermer" locked={busy} dirty={Boolean(draft)} onClose={() => draft ? setDraft(undefined) : onClose()}>
    {draft ? <div className="grid min-w-0 gap-4 text-left">
      <div className="grid gap-3 rounded border border-slate-200 bg-white p-3"><h3 className="font-bold">Quoi ?</h3>
        <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={draft.label === RECESS} className={choice(draft.label === RECESS)} onClick={() => setDraft({ ...draft, label: RECESS })}>{RECESS}</button><button type="button" aria-pressed={draft.label !== RECESS} className={choice(draft.label !== RECESS)} onClick={() => setDraft({ ...draft, label: draft.label === RECESS ? "" : draft.label })}>Autre heure fixe</button></ButtonBar>
        <label className="grid gap-1 text-sm font-semibold">Nom affiché sur l’horaire<input className="input font-normal" maxLength={60} autoComplete="off" value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} /></label>
      </div>
      <div className="grid gap-3 rounded border border-slate-200 bg-white p-3"><h3 className="font-bold">Pour qui ?</h3>
        {canChooseSchool && <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={!draft.section} className={choice(!draft.section)} onClick={() => setDraft({ ...draft, section: undefined })}>Toute l’école</button><button type="button" aria-pressed={Boolean(draft.section)} disabled={!authority.sections.length} className={choice(Boolean(draft.section))} onClick={() => setDraft({ ...draft, section: draft.section ?? authority.sections[0] })}>Une section</button></ButtonBar>}
        {draft.section && (authority.sections.length > 1 ? <label className="grid gap-1 text-sm font-semibold">Section<select className="input font-normal" value={draft.section} onChange={(event) => setDraft({ ...draft, section: event.target.value as SchoolSection })}>{authority.sections.map((item) => <option key={item} value={item}>{item}</option>)}</select></label> : <p className="text-sm">Section {draft.section}</p>)}
        <label className="grid gap-1 text-sm font-semibold">Vacation<select className="input font-normal" value={draft.vacation ?? ""} onChange={(event) => setDraft({ ...draft, vacation: (event.target.value || undefined) as StudyVacation | undefined, ranges: [] })}><option value="">Avant-midi et après-midi</option><option value="morning">{studyVacationLabels.morning}</option><option value="afternoon">{studyVacationLabels.afternoon}</option></select></label>
      </div>
      <div className="grid gap-3 rounded border border-slate-200 bg-white p-3"><h3 className="font-bold">Quels jours ?</h3><ButtonBar className="grid grid-cols-3 gap-2 sm:grid-cols-6">{STUDY_DAYS.filter((day) => days.includes(day) || draft.days.includes(day)).map((day) => <button key={day} type="button" aria-pressed={draft.days.includes(day)} className={choice(draft.days.includes(day))} onClick={() => toggleDay(day)}>{studyDayLabel(day)}</button>)}</ButtonBar>{draft.days.length > 0 && <p className="text-sm sm:hidden" role="status" data-chosen-days>Choisi : <strong>{daysLabel(draft.days)}</strong></p>}</div>
      <div className="grid gap-3 rounded border border-slate-200 bg-white p-3"><h3 className="font-bold">Quelles heures ?</h3>{ranges.length ? <div className="grid gap-2 sm:grid-cols-2">{ranges.map((range) => { const selected = draft.ranges.some((item) => rangeKey(item) === rangeKey(range)); return <button key={rangeKey(range)} type="button" aria-pressed={selected} className={choice(selected)} onClick={() => toggleRange(range)}><span>{selected ? "✓ " : ""}{rangeLabel(range)}{range.rest ? " (pause)" : ""}</span></button>; })}</div> : <p className="text-sm text-slate-600">Aucune période n’existe encore ici. Créez d’abord les périodes, dans « Périodes & tranches horaires ».</p>}</div>
      <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><p className="font-bold">L’horaire publié ne change pas.</p><p>L’heure réservée s’appliquera au prochain horaire que vous générerez.</p></div>
      <ErrorNotice error={error} />
      <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => { setDraft(undefined); setError(""); }}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={save}><ButtonLoading busy={busy} label="Enregistrement des heures bloquées…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading></button></ButtonBar>
    </div> : <div className="grid min-w-0 gap-3 text-left">
      <p className="text-sm text-slate-600">Heures fixes de chaque semaine : aucun cours n’y est placé.</p>
      {success && <p role="status" className="rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800">{success}</p>}
      {blocks.length > 0 && !success && <div className="rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900"><p className="font-bold">{countLabel(blocks.length, "heure réservée", "heures réservées")}</p><p>{plural(blocks.length, "Elle sera respectée", "Elles seront respectées")} à la prochaine génération de l’horaire.</p></div>}
      {canChooseSchool && authority.schoolSections.length > 1 && <><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={!sectionView} className={choice(!sectionView)} onClick={() => setSectionView(undefined)}>Toute l’école</button><button type="button" aria-pressed={Boolean(sectionView)} className={choice(Boolean(sectionView))} onClick={() => setSectionView(sectionView ?? authority.schoolSections[0])}>Une section</button></ButtonBar>
        {sectionView && <label className="grid gap-1 text-sm font-semibold">Section<select className="input font-normal" value={sectionView} onChange={(event) => setSectionView(event.target.value as SchoolSection)}>{authority.schoolSections.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>}</>}
      <ErrorNotice error={error} />
      {shown.map((item) => <article key={item.id} className="grid min-w-0 gap-2 rounded border border-slate-200 bg-white p-3 shadow-sm">
        <h3 className="break-words font-bold text-ink">{item.label}</h3>
        <p className="text-sm">{daysLabel(item.days)} · {rangesLabel(item.ranges)}</p>
        <p className="text-sm text-slate-600">{item.section ? `Section ${item.section}` : "Toute l’école"}{item.vacation ? ` · ${studyVacationLabels[item.vacation]}` : ""}</p>
        {!item.canManage ? <p className="text-sm text-slate-600">{item.section ? "Réglée par le responsable de la section." : "Réglée pour toute l’école : vous ne pouvez pas la changer."}</p>
          : removing === item.id ? <div className="grid gap-2 rounded border border-red-200 bg-red-50 p-3"><p className="text-sm font-semibold">Retirer « {item.label} » ? L’horaire publié ne change pas.</p><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setRemoving(undefined)}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void run(() => removeHourBlock(scope, item), "Heure réservée retirée.")}><ButtonLoading busy={busy} label="Retrait de l'heure bloquée…" shortLabel="Retrait…">{"Retirer"}</ButtonLoading></button></ButtonBar></div>
            : <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => open(item)}>Modifier</button><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => { setRemoving(item.id); setSuccess(""); setError(""); }}>Retirer</button></ButtonBar>}
      </article>)}
      {!shown.length && <p className="rounded border border-slate-200 bg-white p-4 text-sm text-slate-500">Aucune heure réservée{sectionView ? ` pour la section ${sectionView}` : ""}.</p>}
      {canAdd && <button type="button" className="primary-button w-full justify-center" disabled={busy} onClick={() => open()}>Réserver une heure</button>}
    </div>}
  </AdminDrawer>;
}
