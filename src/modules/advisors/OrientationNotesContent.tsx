// Lot 11 : notes de suivi CONFIDENTIELLES du Conseiller d'orientation.
// - Conseiller d'orientation : crée et modifie SES notes.
// - Direction des études (élèves de ses sections) et administrateur : lecture seule.
// Jamais visibles par les enseignants ni par les parents (le serveur refuse).
import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { ErrorNotice, LoadingSkeleton } from "../../components/ui";
import { closeButtonClass } from "../../components/ui/closeButton";
import { localDateKey } from "../studies/prefectDashboard";
import { formatDay } from "./AdvisorContents";
import { filterAdvisorStudents, saveOrientationNote, useAdvisorData, type AdvisorResult, type AdvisorStudent, type OrientationNote, type OrientationNoteInput } from "./advisorService";
import { usePhoneBack } from "../../components/ui/phoneBack";
import { hasTypedText } from "../../components/ui/typedFields";
import { Notice } from "../../components/ui/Notice";

type Scope = { uid: string; schoolId: string; schoolYearId: string };
const card = "rounded border border-slate-200 bg-white p-3 shadow-sm";
const fieldClass = "grid min-w-0 gap-1 text-sm font-medium text-slate-700";
export const NOTE_KIND_LABELS: Record<OrientationNoteInput["kind"], string> = { interview: "Entretien", observation: "Observation", orientation: "Orientation", other: "Autre" };

/** Calcul pur : chiffres du Dashboard (élèves suivis, notes du mois en cours). */
export function orientationDashboard(notes: OrientationNote[], today: string) {
  const month = today.slice(0, 7);
  return { followedStudents: new Set(notes.map((note) => note.studentId)).size, notesThisMonth: notes.filter((note) => note.noteDate.startsWith(month)).length, totalNotes: notes.length };
}

/** Lot H : seuil « en difficulté », le même que sur le Dashboard du Préfet d'études. */
export const ORIENTATION_DIFFICULTY_THRESHOLD = 50;

/** Calcul pur (lot H) : élèves de ses sections, élèves en difficulté et, parmi eux, ceux sans aucune note de suivi. */
export function orientationPriorities(students: AdvisorStudent[] | undefined, results: AdvisorResult[] | undefined, notes: OrientationNote[] | undefined) {
  const struggling = results ? new Set(results.filter((row) => row.percentage !== null && row.percentage < ORIENTATION_DIFFICULTY_THRESHOLD).map((row) => row.studentId)) : undefined;
  const followed = notes ? new Set(notes.map((note) => note.studentId)) : undefined;
  return {
    students: students?.length,
    struggling: struggling?.size,
    strugglingWithoutNote: struggling && followed ? [...struggling].filter((id) => !followed.has(id)).length : undefined,
  };
}

export function OrientationNotesContent({ scope, canWrite, readOnlyYear = false }: { scope: Scope; canWrite: boolean; readOnlyYear?: boolean }) {
  const { value, loading, error, retry, reload } = useAdvisorData<{ notes: OrientationNote[] }>("orientation-notes-list", scope);
  const students = useAdvisorData<{ students: AdvisorStudent[] }>("advisor-students", scope, canWrite);
  const [editing, setEditing] = useState<{ id?: string; input: OrientationNoteInput; studentLabel?: string }>();
  const [studentSearch, setStudentSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const matches = useMemo(() => studentSearch.trim() ? filterAdvisorStudents(students.value?.students ?? [], studentSearch).slice(0, 20) : [], [students.value, studentSearch]);
  const set = (patch: Partial<OrientationNoteInput>) => setEditing((current) => current && { ...current, input: { ...current.input, ...patch } });

  const closeForm = () => { setEditing(undefined); setSaveError(null); };
  const askCloseForm = usePhoneBack(Boolean(editing), closeForm, "fenetre", () => hasTypedText());

  async function submit() {
    if (!editing || saving) return;
    setSaving(true); setSaveError(null); setNotice("");
    try {
      await saveOrientationNote({ schoolId: scope.schoolId, schoolYearId: scope.schoolYearId, noteId: editing.id, note: editing.input });
      setEditing(undefined); setStudentSearch("");
      setNotice("Note de suivi enregistrée.");
      reload();
    } catch (reason) { setSaveError(reason); } finally { setSaving(false); }
  }

  if (editing) return <form className="relative grid gap-3" data-form-grid onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    {/* Croix sur la ligne du titre de l'onglet, juste au-dessus du formulaire. */}
    <button type="button" className={`absolute -top-11 right-0 ${closeButtonClass}`} title="Retour aux notes" aria-label="Retour aux notes" onClick={askCloseForm}><X className="h-4 w-4" /></button>
    <Notice tone="wait">Note confidentielle · visible par vous, la direction des études et l'administrateur&nbsp;; jamais par les enseignants ni les parents.</Notice>
    <ErrorNotice error={saveError} />
    {editing.id ? <p className="text-sm"><strong>Élève : </strong>{editing.studentLabel}</p> : <div className="grid gap-2">
      <label className={fieldClass}>Élève<input className="input" placeholder="Nom, matricule ou classe" value={studentSearch} onChange={(event) => { setStudentSearch(event.target.value); set({ studentId: "" }); }} /></label>
      <ErrorNotice error={students.error} fallback="Élèves indisponibles." onRetry={students.retry} load="Les élèves n'ont pas pu être chargés" />
      {editing.input.studentId ? <p className="text-sm text-slate-700">Choisi : <strong>{editing.studentLabel}</strong></p> : matches.map((student) => <button key={student.id} type="button" className="secondary-button justify-start text-left" onClick={() => { set({ studentId: student.id }); setEditing((current) => current && { ...current, studentLabel: `${student.name} · ${student.className}` }); }}>{student.name} · {student.className}</button>)}
    </div>}
    <label className={fieldClass}>Date<input className="input" type="date" required value={editing.input.noteDate} onChange={(event) => set({ noteDate: event.target.value })} /></label>
    <label className={fieldClass}>Type<select className="input" value={editing.input.kind} onChange={(event) => set({ kind: event.target.value as OrientationNoteInput["kind"] })}>{Object.entries(NOTE_KIND_LABELS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
    <label className={fieldClass}>Note<textarea className="input min-h-32" required maxLength={4000} value={editing.input.content} onChange={(event) => set({ content: event.target.value })} /></label>
    <button type="submit" className="primary-button justify-center disabled:opacity-50" disabled={saving || !editing.input.studentId || !editing.input.content.trim()}>{saving ? "Enregistrement…" : "Enregistrer la note"}</button>
  </form>;

  return <div className="grid gap-3">
    <p className="text-sm text-slate-600">{canWrite ? "Vos notes de suivi confidentielles. Visibles par vous, la direction des études et l'administrateur\u00a0; jamais par les enseignants ni les parents." : "Notes de suivi confidentielles des conseillers d'orientation, en lecture seule."}</p>
    {notice && <Notice tone="info" role="status">{notice}</Notice>}
    {canWrite && !readOnlyYear && <button type="button" className="primary-button justify-center" onClick={() => { setNotice(""); setStudentSearch(""); setEditing({ input: { studentId: "", noteDate: localDateKey(), kind: "interview", content: "" } }); }}>Nouvelle note de suivi</button>}
    <ErrorNotice error={error} fallback="Notes de suivi indisponibles." onRetry={retry} load="Les notes de suivi n'ont pas pu être chargées" />
    {!value && loading && <LoadingSkeleton label="Chargement des notes…" shape="rows" />}
    {value && value.notes.length === 0 && <p className={card}>Aucune note de suivi.</p>}
    {value?.notes.map((note) => <article key={note.id} className={card}>
      <p className="font-semibold text-ink">{note.studentName} <span className="text-xs font-normal text-slate-500">· {note.className}</span> <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">confidentielle</span></p>
      <p className="text-xs text-slate-500">{NOTE_KIND_LABELS[note.kind] ?? "Note"} du {formatDay(note.noteDate)}{canWrite ? "" : ` · par ${note.authorName}`}</p>
      <p className="mt-1 whitespace-pre-line text-sm">{note.content}</p>
      {canWrite && !readOnlyYear && note.authorId === scope.uid && <button type="button" className="secondary-button mt-2" onClick={() => { setNotice(""); setEditing({ id: note.id, studentLabel: `${note.studentName} · ${note.className}`, input: { studentId: note.studentId, noteDate: note.noteDate, kind: note.kind, content: note.content } }); }}>Modifier</button>}
    </article>)}
  </div>;
}
