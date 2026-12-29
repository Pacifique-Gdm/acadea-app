import { useEffect, useRef, useState } from "react";
import { hoursText } from "../../../api/_lib/meetingRules.js";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { useDrawerLevel } from "../../components/ui/drawerLevel";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { FrenchDateField } from "../../components/ui/FrenchDateField";
import { Notice } from "../../components/ui/Notice";
import type { DirectionMeeting, DirectionMeetings, MeetingAudience, MeetingCourses, MeetingInput } from "../../services/staffMeetings";
import { busyText, teacherCountText } from "./meetingView";

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Il informe et ne bloque rien (Pacifique, 29/12/2026) : « Enregistrer » enregistre dès le premier appui. */
export function MeetingWarning({ warning }: { warning: MeetingCourses }) {
  return <div className="grid min-w-0 gap-3" data-meeting-warning>
    <Notice tone="wait" role="status" className="sans-coupure">{busyText(warning.teachers)}</Notice>
    <section className="min-w-0 rounded border border-slate-300 p-3"><h3>Cours à la même heure</h3>
      <ul className="mt-2 grid min-w-0 gap-x-6 sm:grid-cols-2">{warning.courses.map((course) => <li key={course.id} className="min-w-0 break-words border-t border-slate-100 py-2 text-sm text-slate-600"><b className="block text-ink">{course.teacherName}</b>{[course.subject, course.className].filter(Boolean).join(", ")}<span className="block whitespace-nowrap" data-meeting-hour>{hoursText(course)}</span></li>)}</ul>
    </section>
  </div>;
}

/** Ajouter ou modifier une réunion (R2). `hidden` : l'autre onglet est ouvert, la saisie est gardée. */
export function MeetingForm({ meeting, view, busy, error, hidden = false, onCancel, onChange, onCourses, onSave }: { meeting?: DirectionMeeting; view: DirectionMeetings; busy: boolean; error: unknown; hidden?: boolean;
  onCancel: () => void; onChange: () => void; onCourses: (input: Omit<MeetingInput, "title" | "place">) => Promise<MeetingCourses>; onSave: (input: MeetingInput) => void }) {
  const [title, setTitle] = useState(meeting?.title ?? "");
  const [date, setDate] = useState(meeting?.date ?? "");
  const [startTime, setStart] = useState(meeting?.startTime ?? "");
  const [endTime, setEnd] = useState(meeting?.endTime ?? "");
  const [place, setPlace] = useState(meeting?.place ?? "");
  const [audience, setAudience] = useState<MeetingAudience>(meeting?.audience ?? "all");
  const [section, setSection] = useState(meeting?.audience === "section" ? meeting.sections[0] ?? "" : view.sections[0] ?? "");
  // Un enseignant parti depuis n'est plus dans la liste : il n'est pas renvoyé en cachette.
  const [chosen, setChosen] = useState<string[]>(meeting?.audience === "chosen" ? (meeting.teacherUserIds ?? []).filter((id) => view.people.some((person) => person.userId === id)) : []);
  const [search, setSearch] = useState("");
  const [problem, setProblem] = useState("");
  const [touched, setTouched] = useState(false);
  useDrawerLevel({ back: hidden ? undefined : onCancel, dirty: touched, locked: busy });

  // Cours à la même heure : relus pendant la saisie, jamais attendus pour enregistrer.
  const [warning, setWarning] = useState<MeetingCourses | null>(null);
  const [unchecked, setUnchecked] = useState(false);
  const ready = touched && Boolean(date && startTime && endTime) && endTime > startTime && (audience !== "chosen" || chosen.length > 0);
  const slot = { date, startTime, endTime, audience, ...(audience === "section" ? { section } : {}), ...(audience === "chosen" ? { teacherUserIds: chosen } : {}) }, slotKey = JSON.stringify(slot);
  const askCourses = useRef(onCourses);
  useEffect(() => { askCourses.current = onCourses; });
  useEffect(() => {
    let current = true;
    setWarning(null); setUnchecked(false);
    if (!ready) return undefined;
    const timer = setTimeout(() => {
      askCourses.current(JSON.parse(slotKey) as typeof slot).then((found) => { if (current && found.teachers) setWarning(found); })
        // Une saisie refusée (date passée…) est dite à l'enregistrement ; une panne est dite ici, sans rien bloquer.
        .catch((failure: { status?: number }) => { if (current && !(failure?.status && failure.status < 500 && failure.status !== 429)) setUnchecked(true); });
    }, 500);
    return () => { current = false; clearTimeout(timer); };
  }, [ready, slotKey]);

  // Au téléphone, l'erreur arrive sous la liste : elle est amenée à l'écran.
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => { if (problem || error) feedback.current?.scrollIntoView({ block: "nearest" }); }, [problem, error]);

  const change = <T,>(set: (value: T) => void) => (value: T) => { set(value); setTouched(true); setProblem(""); onChange(); };
  const inSection = view.people.filter((person) => !person.sections.length || person.sections.includes(section));
  // « Tous » d'une réunion existante garde ses sections (même règle que le serveur).
  const allSections = meeting?.audience === "all" ? meeting.sections : view.sections, wholeSchool = meeting?.audience === "all" ? meeting.wholeSchool : view.wholeSchool;
  const everyone = view.people.filter((person) => !person.sections.length || person.sections.some((item) => allSections.includes(item)));
  const words = plain(search).split(/\s+/).filter(Boolean);
  const found = view.people.filter((person) => words.every((word) => plain(`${person.name} ${person.sections.join(" ")}`).includes(word)));
  const options: { key: MeetingAudience; label: string }[] = [{ key: "all", label: "Tous" }, ...(view.sections.length > 1 ? [{ key: "section" as const, label: "Une section" }] : []), { key: "chosen", label: "Choisis" }];

  function submit() {
    const missing = !title.trim() ? "Donnez un titre à la réunion." : !date ? "Indiquez la date de la réunion." : !startTime || !endTime ? "Indiquez l'heure de début et l'heure de fin." : endTime <= startTime ? "L'heure de fin doit être après l'heure de début."
      : audience === "chosen" && !chosen.length ? "Choisissez au moins un enseignant." : "";
    setProblem(missing);
    if (!missing) onSave({ title: title.trim(), place: place.trim(), ...slot });
  }

  return <form className={`mx-auto w-full min-w-0 max-w-2xl gap-4 ${hidden ? "hidden" : "grid"}`} data-meeting-form noValidate onSubmit={(event) => { event.preventDefault(); if (!busy) submit(); }}>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Titre<input className="input min-w-0" maxLength={80} value={title} placeholder="Ex. : Conseil des titulaires" onChange={(event) => change(setTitle)(event.target.value)} /></label>
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <FrenchDateField label="Date" value={date} onChange={change(setDate)} />
      <div className="grid min-w-0 grid-cols-2 gap-2" data-meeting-hours>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">Début<input className="input min-w-0" type="time" value={startTime} onChange={(event) => change(setStart)(event.target.value)} /></label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">Fin<input className="input min-w-0" type="time" value={endTime} onChange={(event) => change(setEnd)(event.target.value)} /></label>
      </div>
    </div>
    <label className="grid min-w-0 gap-1 text-sm font-semibold"><span>Lieu <span className="font-normal text-slate-600">(facultatif)</span></span><input className="input min-w-0" maxLength={80} value={place} onChange={(event) => change(setPlace)(event.target.value)} /></label>
    <fieldset className="grid min-w-0 gap-2"><legend className="mb-1 text-sm font-semibold">Enseignants concernés</legend>
      <ButtonBar className={`grid gap-2 ${options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`} data-meeting-audience>{options.map((option) => <button key={option.key} type="button" aria-pressed={audience === option.key} className={`${audience === option.key ? "primary-button" : "secondary-button"} justify-center`} onClick={() => change(setAudience)(option.key)}>{option.label}</button>)}</ButtonBar>
      {audience === "all" && <p className="text-sm text-slate-600">{wholeSchool ? "Toute l'école" : `Tous les enseignants (${allSections.join(", ")})`} : {teacherCountText(everyone.length)}.</p>}
      {audience === "section" && <label className="grid min-w-0 gap-1 text-sm font-semibold">Section<select className="input min-w-0" value={section} onChange={(event) => change(setSection)(event.target.value)}>{view.sections.map((item) => <option key={item}>{item}</option>)}</select><span className="font-normal text-slate-600">{teacherCountText(inSection.length)}</span></label>}
      {audience === "chosen" && <div className="grid min-w-0 gap-2 rounded border border-slate-300 p-3" data-meeting-people>
        <input className="input min-w-0" type="search" aria-label="Chercher un enseignant" placeholder="Chercher un enseignant" value={search} onChange={(event) => setSearch(event.target.value)} />
        <p data-texte-non className="text-sm font-semibold text-ink">{teacherCountText(chosen.length)} choisi{chosen.length > 1 ? "s" : ""} sur {view.people.length}</p>
        <div className="grid max-h-80 min-w-0 auto-rows-max gap-x-6 overflow-y-auto sm:grid-cols-2">{found.map((person) => <label key={person.userId} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 border-t border-slate-100 py-2 text-sm">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-mint" checked={chosen.includes(person.userId)} onChange={(event) => change(setChosen)(event.target.checked ? [...chosen, person.userId] : chosen.filter((id) => id !== person.userId))} />
          <span className="min-w-0 break-words font-semibold text-ink">{person.name}{person.sections.length > 0 && <span className="block text-xs font-normal text-slate-600">{person.sections.join(", ")}</span>}</span>
        </label>)}{!found.length && <p className="py-2 text-sm text-slate-600">Aucun enseignant trouvé.</p>}</div>
      </div>}
    </fieldset>
    <div ref={feedback} className="grid min-w-0 gap-4">
    {warning ? <MeetingWarning warning={warning} /> : unchecked && <Notice tone="info" className="sans-coupure">Les cours à cette heure n'ont pas pu être vérifiés. Vous pouvez quand même enregistrer.</Notice>}
    {problem ? <Notice tone="error" role="alert">{problem}</Notice> : <ErrorNotice error={error} />}
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={onCancel}>Retour</button>
      <button type="submit" className="primary-button justify-center" disabled={busy}><ButtonLoading busy={busy} label="Enregistrement…" shortLabel="Enregistrement…">Enregistrer</ButtonLoading></button>
    </ButtonBar>
    </div>
  </form>;
}
