// Lot 11 : notes de suivi CONFIDENTIELLES du Conseiller d'orientation.
// - Conseiller d'orientation : crée et modifie SES notes.
// - Direction des études (élèves de ses sections) et administrateur : lecture seule.
// Jamais visibles par les enseignants ni par les parents (le serveur refuse).
// 17/12/2026 (lot C) : le Préfet d'études et le Directeur des études écrivent aussi SES notes pour SES sections ;
// chaque note dit « Créé par [nom, fonction] ».
import { PdfButton } from "../../components/ui/PdfButton";
import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { ErrorNotice, LoadingSkeleton } from "../../components/ui";
import { closeButtonClass } from "../../components/ui/closeButton";
import { localDateKey } from "../studies/prefectDashboard";
import { formatDay } from "./AdvisorContents";
import { advisorStudentClassLabel } from "./advisorStudentsPdf";
import { deleteOrientationNote, filterAdvisorStudents, saveOrientationNote, useAdvisorData, type AdvisorResult, type AdvisorStudent, type OrientationNote, type OrientationNoteInput } from "./advisorService";
import { usePhoneBack } from "../../components/ui/phoneBack";
import { hasTypedText } from "../../components/ui/typedFields";
import { Notice } from "../../components/ui/Notice";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useDrawerLevel } from "../../components/ui/drawerLevel";
import { createdByLabel, downloadOrientationNotePdf } from "./visitDisplay";
import { DeleteQuestion, Pill, TwoButtons, VisitButton, visitArticle } from "./VisitUi";
import type { VisitPdfContext } from "./ClassVisitsContent";
import { ButtonLoading } from "../../components/ui";
import { FrenchDateField } from "../../components/ui/FrenchDateField";
import { ActionError } from "../../components/ui/ActionError";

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

/** Texte sous le titre de la liste, selon qui regarde. */
export function orientationNotesIntro({ canWrite, canDelete = false, direction = false }: { canWrite: boolean; canDelete?: boolean; direction?: boolean }) {
  if (canWrite && direction) return "Vos notes de suivi confidentielles et celles du Conseiller d'orientation de vos sections. Le Conseiller d'orientation et l'administrateur voient les vôtres\u00a0; jamais les enseignants ni les parents.";
  if (canWrite) return "Vos notes de suivi confidentielles et celles de la Direction de vos sections. Visibles par vous, la direction des études et l'administrateur\u00a0; jamais par les enseignants ni les parents.";
  if (canDelete) return "Notes de suivi confidentielles des conseillers d'orientation et de la Direction. Vous pouvez les lire, les télécharger et les supprimer.";
  return "Notes de suivi confidentielles des conseillers d'orientation et de la Direction, en lecture seule.";
}

export function OrientationNotesContent({ scope, canWrite, readOnlyYear = false, canDelete = false, direction = false, pdf }: {
  scope: Scope; canWrite: boolean; readOnlyYear?: boolean;
  /** 17/12/2026 (lot C) : Préfet ou Directeur des études qui écrit ses notes (textes d'aide adaptés). */
  direction?: boolean;
  /** 15/12/2026 : l'Administrateur supprime aussi (décision de Pacifique) ; la Direction lit et télécharge seulement. */
  canDelete?: boolean;
  pdf?: VisitPdfContext;
}) {
  const { value, loading, error, retry, reload } = useAdvisorData<{ notes: OrientationNote[] }>("orientation-notes-list", scope);
  const students = useAdvisorData<{ students: AdvisorStudent[] }>("advisor-students", scope, canWrite && !readOnlyYear);
  const [editing, setEditing] = useState<{ id?: string; input: OrientationNoteInput; studentLabel?: string }>();
  const [studentSearch, setStudentSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const matches = useMemo(() => studentSearch.trim() ? filterAdvisorStudents(students.value?.students ?? [], studentSearch).slice(0, 20) : [], [students.value, studentSearch]);
  const set = (patch: Partial<OrientationNoteInput>) => setEditing((current) => current && { ...current, input: { ...current.input, ...patch } });

  const [deleting, setDeleting] = useState<OrientationNote>();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

  const closeForm = () => { setEditing(undefined); setSaveError(null); };
  const askCloseForm = usePhoneBack(Boolean(editing), closeForm, "fenetre", () => hasTypedText());
  useDrawerLevel({ back: editing ? askCloseForm : undefined, locked: saving || deleteBusy });

  async function confirmDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true); setDeleteError(null);
    try {
      await deleteOrientationNote({ schoolId: scope.schoolId, schoolYearId: scope.schoolYearId, noteId: deleting.id });
      setDeleting(undefined);
      setNotice("Note de suivi supprimée.");
      reload();
    } catch (reason) { setDeleteError(reason); } finally { setDeleteBusy(false); }
  }
  const mayDelete = (note: OrientationNote) => !readOnlyYear && (canDelete || (canWrite && note.authorId === scope.uid));
  const kindLabel = (note: OrientationNote) => NOTE_KIND_LABELS[note.kind] ?? "Note";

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
    {/* Croix sur la ligne du titre de l'onglet, juste au-dessus du formulaire. Dans un tiroir (Direction), la croix du tiroir revient à la liste. */}
    {!direction && <button type="button" className={`absolute -top-11 right-0 ${closeButtonClass}`} title="Retour aux notes" aria-label="Retour aux notes" onClick={askCloseForm}><X className="h-4 w-4" /></button>}
    <Notice tone="wait">{direction
      ? "Note confidentielle · visible par vous, le Conseiller d'orientation de la section et l'administrateur\u00a0; jamais par les enseignants ni les parents."
      : "Note confidentielle · visible par vous, la direction des études et l'administrateur\u00a0; jamais par les enseignants ni les parents."}</Notice>
    {editing.id ? <p className="text-sm"><strong>Élève : </strong>{editing.studentLabel}</p> : <div className="grid gap-2">
      <label className={fieldClass}>Élève<input className="input" placeholder="Nom, matricule ou classe" value={studentSearch} onChange={(event) => { setStudentSearch(event.target.value); set({ studentId: "" }); }} /></label>
      <ErrorNotice error={students.error} fallback="Élèves indisponibles." onRetry={students.retry} load="Les élèves n'ont pas pu être chargés" />
      {editing.input.studentId ? <p className="text-sm text-slate-700">Choisi : <strong>{editing.studentLabel}</strong></p> : matches.map((student) => <button key={student.id} type="button" className="secondary-button justify-start text-left" onClick={() => { set({ studentId: student.id }); setEditing((current) => current && { ...current, studentLabel: `${student.name} · ${advisorStudentClassLabel(student)}` }); }}>{student.name} · {advisorStudentClassLabel(student)}</button>)}
    </div>}
    <label className={fieldClass}>Date<FrenchDateField required value={editing.input.noteDate} onChange={(value) => set({ noteDate: value })} /></label>
    <label className={fieldClass}>Type<select className="input" value={editing.input.kind} onChange={(event) => set({ kind: event.target.value as OrientationNoteInput["kind"] })}>{Object.entries(NOTE_KIND_LABELS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
    <label className={fieldClass}>Note<textarea className="input min-h-32" required maxLength={4000} value={editing.input.content} onChange={(event) => set({ content: event.target.value })} /></label>
    <button type="submit" className="primary-button justify-center disabled:opacity-50" disabled={saving || !editing.input.studentId || !editing.input.content.trim()}><ButtonLoading busy={saving} label="Enregistrement de la note…" shortLabel="Enregistrement…">{"Enregistrer la note"}</ButtonLoading></button>
    <ActionError error={saveError} />
  </form>;

  return <div className="grid gap-3">
    <p className="note-titre">{orientationNotesIntro({ canWrite, canDelete, direction })}</p>
    {notice && <Notice tone="info" role="status">{notice}</Notice>}
    {canWrite && !readOnlyYear && <VisitButton primary icon={Plus} onClick={() => { setNotice(""); setStudentSearch(""); setEditing({ input: { studentId: "", noteDate: localDateKey(), kind: "interview", content: "" } }); }}>Nouvelle note de suivi</VisitButton>}
    <ErrorNotice error={error} fallback="Notes de suivi indisponibles." onRetry={retry} load="Les notes de suivi n'ont pas pu être chargées" />
    {!value && loading && <LoadingSkeleton label="Chargement des notes…" shape="rows" />}
    {value && value.notes.length === 0 && <p className={card}>Aucune note de suivi.</p>}
    {value && value.notes.length > 0 && <div className="grid min-w-0 gap-3 lg:grid-cols-2">{value.notes.map((note) => {
      const ownWrite = canWrite && !readOnlyYear && note.authorId === scope.uid;
      return <article key={note.id} className={visitArticle} data-note-card>
        <p className="break-words font-semibold text-ink">{note.studentName}</p>
        <p className="break-words text-xs text-slate-500">{note.className} · {kindLabel(note)} du {formatDay(note.noteDate)}</p>
        <p className="break-words text-xs font-medium text-slate-600" data-note-author>{createdByLabel(note, "Conseiller d'orientation")}</p>
        <Pill tone="ambre">confidentielle</Pill>
        <p className="whitespace-pre-line break-words text-left text-sm">{note.content}</p>
        {ownWrite
          ? <TwoButtons bottom>{pdf && <PdfButton className="pdf-export-button w-full min-w-0 px-2" onClick={() => void downloadOrientationNotePdf(note, kindLabel(note), pdf.school, pdf.year)} />}
            <VisitButton icon={Pencil} onClick={() => { setNotice(""); setEditing({ id: note.id, studentLabel: `${note.studentName} · ${note.className}`, input: { studentId: note.studentId, noteDate: note.noteDate, kind: note.kind, content: note.content } }); }}>Modifier</VisitButton><VisitButton danger icon={Trash2} onClick={() => setDeleting(note)}>Supprimer</VisitButton></TwoButtons>
          : mayDelete(note)
            ? <TwoButtons bottom>{pdf ? <PdfButton className="pdf-export-button w-full min-w-0 px-2" onClick={() => void downloadOrientationNotePdf(note, kindLabel(note), pdf.school, pdf.year)} /> : <span />}<VisitButton danger icon={Trash2} onClick={() => setDeleting(note)}>Supprimer</VisitButton></TwoButtons>
            : pdf && <PdfButton className="pdf-export-button w-full min-w-0 px-2 mt-auto" onClick={() => void downloadOrientationNotePdf(note, kindLabel(note), pdf.school, pdf.year)} />}
      </article>;
    })}</div>}
    {deleting && <DeleteQuestion title="Supprimer cette note de suivi ?" summary={`${deleting.studentName} · ${deleting.className}, ${kindLabel(deleting)} du ${formatDay(deleting.noteDate)}.`}
      warning="Vous ne pourrez pas revenir en arrière." busy={deleteBusy} error={deleteError} onCancel={() => { setDeleting(undefined); setDeleteError(null); }} onConfirm={() => void confirmDelete()} />}
  </div>;
}
