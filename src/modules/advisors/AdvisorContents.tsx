import { countLabel } from "../../utils/plural";
import { formatCount } from "../../utils/numberFormat";
// Lots 10 et 11 : écrans des conseillers. Tout est en LECTURE SEULE, sauf les fiches de visite
// (Conseiller pédagogique). Aucune donnée d'argent n'est demandée au serveur ni affichée.
import { Fragment, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { usePhone } from "../../hooks/useSmallPhone";
import { sexLabel } from "../../utils/sexLabel";
import { advisorStudentAllLabel, advisorStudentFilterChoices, advisorStudentFilterKinds, advisorStudentFilterSummary, applyAdvisorStudentFilter, type AdvisorStudentFilter, type AdvisorStudentFilterKind } from "./advisorStudentsFilter";
import { exportAdvisorStudentsPdf } from "./advisorStudentsPdf";
import type { AppUser, School, SchoolYear } from "../../types";
import { ButtonLoading, ErrorNotice, LoadingSkeleton } from "../../components/ui";
import { useSchoolCalendar } from "../studies/useSchoolCalendar";
import { filterAdvisorStudents, useAdvisorData, type AdvisorGradeClass, type AdvisorOverview, type AdvisorStudent, type AdvisorTeacher } from "./advisorService";
import { Matricule } from "../../components/ui/Matricule";
import { ButtonBar } from "../../components/ui/ButtonBar";

type Scope = { uid: string; schoolId: string; schoolYearId: string };
const card = "rounded border border-slate-200 bg-white p-3 shadow-sm";
export const formatDay = (value?: string) => value && /^\d{4}-\d{2}-\d{2}/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : value ?? "";

export function sectionsNote(sections: string[] | undefined) {
  return sections && sections.length ? `Vos sections : ${sections.join(", ")}` : "Toute l'école";
}

export function AdvisorTeachersContent({ overview, loading, error, onRetry }: { overview?: AdvisorOverview; loading: boolean; error: unknown; onRetry: () => void }) {
  return <section className="grid gap-3">
    {/* 16/12/2026 (Pacifique) : plus de note sous le titre ; dans chaque carte, un petit tableau Classe | Cours | Périodes. */}
    <h1 className="text-2xl font-bold text-ink">Enseignants</h1>
    <ErrorNotice error={error} fallback="Enseignants indisponibles." onRetry={onRetry} load="Les enseignants n'ont pas pu être chargés" />
    {!overview && loading && <LoadingSkeleton label="Chargement des enseignants…" shape="rows" />}
    {overview && overview.teachers.length === 0 && <p className={card}>Aucun enseignant dans votre périmètre.</p>}
    {overview?.teachers.map((teacher) => <article key={teacher.id} className={card}>
      <p className="font-semibold text-ink">{teacher.teacherName}</p>
      <p className="text-xs text-slate-500">{teacher.courses.length} cours · {countLabel(teacher.weeklyPeriods, "période")} par semaine</p>
      {teacher.courses.length > 0 ? <TeacherCoursesTable courses={teacher.courses} /> : <p className="mt-1 text-sm text-slate-500">Sans affectation.</p>}
    </article>)}
  </section>;
}

/** Petit tableau des cours d'un enseignant : il tient dans la carte dès 320 points de large (les mots longs passent à la ligne). */
export function TeacherCoursesTable({ courses }: { courses: AdvisorTeacher["courses"] }) {
  return <table className="mt-2 w-full table-fixed border-collapse text-left text-xs sm:text-sm" aria-label="Cours de l'enseignant">
    <colgroup><col className="w-[34%]" /><col /><col className="w-[4.75rem] sm:w-24" /></colgroup>
    <thead className="bg-slate-50 text-slate-600"><tr>
      <th scope="col" className="border border-slate-200 px-1.5 py-1 font-semibold sm:px-2">Classe</th>
      <th scope="col" className="border border-slate-200 px-1.5 py-1 font-semibold sm:px-2">Cours</th>
      <th scope="col" className="border border-slate-200 px-1.5 py-1 text-right font-semibold sm:px-2">Périodes</th>
    </tr></thead>
    <tbody>{courses.map((course) => <tr key={`${course.classId}-${course.subjectId}`}>
      <td className="break-words border border-slate-200 px-1.5 py-1 sm:px-2">{course.className}</td>
      <td className="break-words border border-slate-200 px-1.5 py-1 sm:px-2">{course.subjectName}</td>
      <td className="border border-slate-200 px-1.5 py-1 text-right tabular-nums sm:px-2">{formatCount(course.weeklyPeriods)}</td>
    </tr>)}</tbody>
  </table>;
}

export function AdvisorStudentsContent({ scope, pdf }: { scope: Scope; pdf?: { school: School; year: SchoolYear } }) {
  const { value, loading, error, retry } = useAdvisorData<{ sections: string[]; students: AdvisorStudent[] }>("advisor-students", scope);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<AdvisorStudentFilter>({ kind: "class", value: "" });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<unknown>(null);
  const phone = usePhone();
  const all = useMemo(() => value?.students ?? [], [value]);
  const choices = useMemo(() => advisorStudentFilterChoices(all, filter.kind), [all, filter.kind]);
  const shown = useMemo(() => filterAdvisorStudents(applyAdvisorStudentFilter(all, filter), search), [all, filter, search]);
  async function printPdf() {
    if (!pdf || pdfBusy) return;
    setPdfBusy(true); setPdfError(null);
    try { await exportAdvisorStudentsPdf(pdf.school, pdf.year, shown, advisorStudentFilterSummary(filter, search)); }
    catch (cause) { setPdfError(cause); }
    finally { setPdfBusy(false); }
  }
  const field = "input h-11 w-full min-w-0 truncate px-1 text-xs sm:px-3 sm:text-sm";
  // 16/12/2026 (Pacifique) : plus de note au-dessus ; à droite de la recherche, « Classe / Section / Option », « Valeur » et « PDF ».
  // Téléphone : la recherche sur toute la largeur, puis les 3 commandes dans la barre commune (24/12/2026).
  return <div className="grid min-w-0 gap-3">
    <div className="grid min-w-0 grid-cols-3 items-center gap-1 sm:gap-2 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]" role="group" aria-label="Recherche et filtres des élèves">
      <input className="input col-span-3 h-11 w-full min-w-0 truncate px-3 text-sm md:col-span-1" placeholder="Nom, matricule ou classe" aria-label="Rechercher un élève" value={search} onChange={(event) => setSearch(event.target.value)} />
      <ButtonBar phoneOnly className="col-span-3">
      <select className={field} aria-label="Filtre" value={filter.kind} onChange={(event) => setFilter({ kind: event.target.value as AdvisorStudentFilterKind, value: "" })}>
        {advisorStudentFilterKinds.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select className={field} aria-label="Valeur" value={filter.value} disabled={choices.length === 0} onChange={(event) => setFilter({ ...filter, value: event.target.value })}>
        <option value="">{advisorStudentAllLabel(filter.kind, phone, Boolean(value) && choices.length === 0)}</option>
        {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
      </select>
      <button type="button" className="pdf-export-button button-text h-11 w-full min-w-0 px-1 sm:px-3" disabled={!pdf || !value || pdfBusy} onClick={() => void printPdf()}>
        <ButtonLoading busy={pdfBusy} label="Génération du PDF…" shortLabel="PDF…"><Download className="h-4 w-4 shrink-0" aria-hidden="true" /> {"PDF"}</ButtonLoading>
      </button>
      </ButtonBar>
    </div>
    <ErrorNotice error={pdfError} fallback="Le PDF n'a pas pu être créé." onRetry={() => void printPdf()} />
    <ErrorNotice error={error} fallback="Élèves indisponibles." onRetry={retry} load="Les élèves n'ont pas pu être chargés" />
    {!value && loading && <LoadingSkeleton label="Chargement des élèves…" shape="rows" />}
    {value && <p className="text-xs text-slate-500">{countLabel(shown.length, "élève")}</p>}
    {shown.slice(0, 300).map((student) => <article key={student.id} className={card}>
      <p className="font-semibold text-ink">{student.name}</p>
      <p className="text-sm text-slate-600">{[student.className, student.section, student.option, student.matricule && <>Matricule <Matricule value={student.matricule} /></>, sexLabel(student.gender)].filter(Boolean).map((part, index) => <Fragment key={index}>{index ? " · " : ""}{part}</Fragment>)}</p>
    </article>)}
    {shown.length > 300 && <p className="text-xs text-slate-500">Seuls les 300 premiers élèves sont affichés : précisez la recherche.</p>}
  </div>;
}

export function AdvisorGradesContent({ scope }: { scope: Scope }) {
  const { value, loading, error, retry } = useAdvisorData<{ sections: string[]; classes: AdvisorGradeClass[] }>("advisor-grades", scope);
  return <div className="grid gap-3">
    {/* 16/12/2026 (Pacifique) : plus de note au-dessus du contenu des tiroirs du Menu. */}
    <ErrorNotice error={error} fallback="Cotes indisponibles." onRetry={retry} load="Les cotes n'ont pas pu être chargées" />
    {!value && loading && <LoadingSkeleton label="Chargement des cotes…" shape="rows" />}
    {value && value.classes.length === 0 && <p className={card}>Aucune cote complète pour le moment.</p>}
    {value?.classes.map((item) => <article key={item.classId} className={card}>
      <p className="font-semibold text-ink">{item.className} <span className="text-xs font-normal text-slate-500">· {item.section} · {countLabel(item.students, "élève")}</span></p>
      {item.slots.length === 0 ? <p className="text-sm text-slate-500">Aucune période complète.</p> : <ul className="mt-1 grid gap-1 text-sm">{item.slots.map((slot) => <li key={slot.slot}>{slot.label} · moyenne {slot.average ?? "—"} % · {countLabel(slot.evaluated, "évalué")}</li>)}</ul>}
    </article>)}
  </div>;
}

/** Calendrier scolaire en lecture seule (aucune modification possible). */
export function AdvisorCalendarContent({ user, school, year }: { user: AppUser; school: School; year: SchoolYear }) {
  const { calendar, loading, error, retry } = useSchoolCalendar(user, school.id, year.id);
  const events = calendar?.events ?? [];
  return <div className="grid gap-2">
    <ErrorNotice error={error} onRetry={retry} load="Le calendrier n'a pas pu être chargé" />
    {loading && <LoadingSkeleton label="Chargement du calendrier…" shape="rows" />}
    {!loading && !error && events.length === 0 && <p className={card}>Aucun événement enregistré.</p>}
    {events.map((event) => <article key={event.id} className={card}><p className="font-semibold">{event.title}</p><p className="text-sm text-slate-600">{formatDay(event.startsAt)} — {formatDay(event.endsAt)}{event.suspendsCourses === true ? " · cours suspendus" : ""}</p></article>)}
  </div>;
}
