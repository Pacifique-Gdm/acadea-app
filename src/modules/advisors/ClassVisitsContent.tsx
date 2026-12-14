// Lot 10 : fiches de visite de classe.
// - Conseiller pédagogique : crée, modifie, ENVOIE à l'enseignant et supprime SES fiches.
// - Direction des études (fiches de ses sections) : lecture et PDF.
// - Administrateur : lecture, PDF et suppression.
// 15/12/2026 : maquette acceptée par Pacifique (captures\maquettes-visites, A1 à A6, C1, C2).
import { useState } from "react";
import { Download, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { closeButtonClass } from "../../components/ui/closeButton";
import { ErrorNotice, LoadingSkeleton } from "../../components/ui";
import { useDrawerLevel } from "../../components/ui/drawerLevel";
import { localDateKey } from "../studies/prefectDashboard";
import { formatDay } from "./AdvisorContents";
import { deleteClassVisit, emptyVisitInput, saveClassVisit, useAdvisorData, type AdvisorOverview, type ClassVisit, type ClassVisitInput } from "./advisorService";
import { usePhoneBack } from "../../components/ui/phoneBack";
import { hasTypedText } from "../../components/ui/typedFields";
import type { School, SchoolYear } from "../../types";
import { downloadClassVisitPdf, replyStampLabel, visitDateLine, visitStatus, visitTitle } from "./visitDisplay";
import { DeleteQuestion, PageTitle, Pill, TwoButtons, VisitButton, visitArticle, visitCard } from "./VisitUi";

type Scope = { uid: string; schoolId: string; schoolYearId: string };
const card = "rounded border border-slate-200 bg-white p-3 shadow-sm";
const fieldClass = "grid min-w-0 content-start gap-1 text-sm font-medium text-slate-700";
export type VisitPdfContext = { school: School; year?: SchoolYear };

/** Calcul pur : les cours proposés dans le formulaire pour une classe (et un enseignant, s'il est choisi). */
export function visitCourseChoices(overview: AdvisorOverview | undefined, classId: string, teacherId: string) {
  const rows = (overview?.teachers ?? []).flatMap((teacher) => teacher.courses.map((course) => ({ ...course, teacherId: teacher.id, teacherName: teacher.teacherName })))
    .filter((course) => course.classId === classId && (!teacherId || course.teacherId === teacherId));
  return {
    teachers: [...new Map(rows.map((row) => [row.teacherId, { id: row.teacherId, name: row.teacherName }])).values()],
    subjects: [...new Map(rows.map((row) => [row.subjectId, { id: row.subjectId, name: row.subjectName }])).values()],
  };
}

/** Le contenu de la fiche (3 colonnes sur ordinateur), commun à tous les rôles. */
export function VisitBody({ visit }: { visit: ClassVisit }) {
  const block = (title: string, text: string) => <div className="min-w-0 text-left"><p className="text-sm font-bold text-ink">{title}</p><p className="whitespace-pre-line break-words text-sm text-slate-700">{text || "—"}</p></div>;
  return <div className={`${visitCard} gap-3 lg:grid-cols-3`}>{block("Points forts", visit.strengths)}{block("À améliorer", visit.improvements)}{block("Conseils", visit.advice)}</div>;
}

/** La réponse de l'enseignant (encadré vert), avec « modifiée le … » s'il l'a corrigée. */
export function VisitReply({ visit }: { visit: ClassVisit }) {
  if (!visit.replySentAt) return null;
  return <div className="grid min-w-0 gap-1 rounded border border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50 p-3 text-left" data-visit-reply>
    <p className="break-words text-sm font-bold text-emerald-900">Réponse de {visit.teacherName || "l'enseignant"}, enseignant</p>
    <p className="break-words text-xs text-emerald-800">{replyStampLabel(visit)}</p>
    <p className="whitespace-pre-line break-words text-sm text-ink">{visit.replyText}</p>
  </div>;
}

export function ClassVisitsContent({ scope, overview, canWrite, readOnlyYear = false, canDelete = false, page = false, pdf }: {
  scope: Scope; overview?: AdvisorOverview; canWrite: boolean; readOnlyYear?: boolean;
  /** Administrateur : peut supprimer toute fiche de son école (décision de Pacifique du 14/12). */
  canDelete?: boolean;
  /** Écran du Conseiller (page) : titres dans le contenu ; sinon dans un tiroir. */
  page?: boolean;
  pdf?: VisitPdfContext;
}) {
  const { value, loading, error, retry, reload } = useAdvisorData<{ visits: ClassVisit[] }>("class-visits-list", scope);
  const [editing, setEditing] = useState<{ id?: string; sentAt?: string; input: ClassVisitInput }>();
  const [selectedId, setSelectedId] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [deleting, setDeleting] = useState<ClassVisit>();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const choices = visitCourseChoices(overview, editing?.input.classId ?? "", editing?.input.teacherId ?? "");
  const set = (patch: Partial<ClassVisitInput>) => setEditing((current) => current && { ...current, input: { ...current.input, ...patch } });
  const selected = value?.visits.find((visit) => visit.id === selectedId);
  const writable = canWrite && !readOnlyYear;

  const closeForm = () => { setEditing(undefined); setSaveError(null); };
  const askCloseForm = usePhoneBack(Boolean(editing), closeForm, "fenetre", () => hasTypedText());
  const closeDetail = () => setSelectedId("");
  usePhoneBack(Boolean(selected) && !editing, closeDetail, "fenetre");
  // Dans un tiroir, la croix revient d'abord à la liste.
  useDrawerLevel({ back: editing ? askCloseForm : selected ? closeDetail : undefined, locked: saving || deleteBusy });

  async function submit(send: boolean) {
    if (!editing || saving) return;
    setSaving(true); setSaveError(null); setNotice("");
    try {
      const { visit } = await saveClassVisit({ schoolId: scope.schoolId, schoolYearId: scope.schoolYearId, visitId: editing.id, visit: editing.input, send });
      setEditing(undefined);
      setSelectedId(editing.id ? visit.id : "");
      setNotice(send && !editing.sentAt ? "Fiche de visite envoyée à l'enseignant." : "Fiche de visite enregistrée.");
      reload();
    } catch (reason) { setSaveError(reason); } finally { setSaving(false); }
  }

  async function confirmDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true); setDeleteError(null);
    try {
      await deleteClassVisit({ schoolId: scope.schoolId, schoolYearId: scope.schoolYearId, visitId: deleting.id });
      setDeleting(undefined); setSelectedId("");
      setNotice("Fiche de visite supprimée.");
      reload();
    } catch (reason) { setDeleteError(reason); } finally { setDeleteBusy(false); }
  }

  const startEdit = (visit?: ClassVisit) => {
    setNotice("");
    setEditing(visit
      ? { id: visit.id, sentAt: visit.sentAt, input: { classId: visit.classId, teacherId: visit.teacherId, subjectId: visit.subjectId, visitDate: visit.visitDate, strengths: visit.strengths, improvements: visit.improvements, advice: visit.advice, nextVisitDate: visit.nextVisitDate } }
      : { input: emptyVisitInput(localDateKey()) });
  };
  // Même croix que partout pour revenir aux fiches (jamais un bouton texte).
  const backCross = (onClick: () => void) => <button type="button" className={`${closeButtonClass}`} title="Retour aux fiches" aria-label="Retour aux fiches" onClick={onClick}><X className="h-4 w-4" /></button>;
  const downloadPdf = (visit: ClassVisit) => { if (pdf) void downloadClassVisitPdf(visit, pdf.school, pdf.year); };
  const mayDelete = (visit: ClassVisit) => !readOnlyYear && (canDelete || (canWrite && visit.authorId === scope.uid));
  const deleteQuestion = deleting && <DeleteQuestion title="Supprimer cette fiche de visite ?"
    summary={`${visitTitle(deleting)}${deleting.teacherName ? ` · ${deleting.teacherName}` : ""}, visite du ${formatDay(deleting.visitDate)}.`}
    warning={deleting.replySentAt ? "La réponse de l'enseignant sera supprimée aussi. Vous ne pourrez pas revenir en arrière." : "Vous ne pourrez pas revenir en arrière."}
    busy={deleteBusy} error={deleteError} onCancel={() => { setDeleting(undefined); setDeleteError(null); }} onConfirm={() => void confirmDelete()} />;

  if (editing) {
    const alreadySent = Boolean(editing.sentAt);
    return <form className="grid min-w-0 gap-3" data-form-grid onSubmit={(event) => { event.preventDefault(); void submit(false); }}>
      {page && <PageTitle title={editing.id ? "Modifier la fiche de visite" : "Nouvelle fiche de visite"}>{backCross(askCloseForm)}</PageTitle>}
      <ErrorNotice error={saveError} />
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <label className={fieldClass}>Classe<select className="input" required disabled={alreadySent} value={editing.input.classId} onChange={(event) => set({ classId: event.target.value, teacherId: "", subjectId: "" })}><option value="">Choisir une classe</option>{(overview?.classes ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className={fieldClass}>Enseignant<select className="input" disabled={alreadySent} value={editing.input.teacherId} onChange={(event) => set({ teacherId: event.target.value, subjectId: "" })}><option value="">Non précisé</option>{choices.teachers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}{alreadySent && !choices.teachers.some((item) => item.id === editing.input.teacherId) && <option value={editing.input.teacherId}>{value?.visits.find((visit) => visit.id === editing.id)?.teacherName || "Enseignant"}</option>}</select></label>
        <label className={fieldClass}>Cours<select className="input" value={editing.input.subjectId} onChange={(event) => set({ subjectId: event.target.value })}><option value="">Non précisé</option>{choices.subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className={fieldClass}>Date de la visite<input className="input" type="date" required value={editing.input.visitDate} onChange={(event) => set({ visitDate: event.target.value })} /></label>
        <label className={fieldClass}>Points forts<textarea className="input min-h-20" maxLength={2000} value={editing.input.strengths} onChange={(event) => set({ strengths: event.target.value })} /></label>
        <label className={fieldClass}>À améliorer<textarea className="input min-h-20" maxLength={2000} value={editing.input.improvements} onChange={(event) => set({ improvements: event.target.value })} /></label>
        <label className={fieldClass}>Conseils<textarea className="input min-h-20" maxLength={2000} value={editing.input.advice} onChange={(event) => set({ advice: event.target.value })} /></label>
        <label className={fieldClass}>Date de la prochaine visite<input className="input" type="date" value={editing.input.nextVisitDate} onChange={(event) => set({ nextVisitDate: event.target.value })} /></label>
      </div>
      {alreadySent
        ? <p className="rounded border border-blue-200 bg-blue-50 p-3 text-left text-sm text-blue-900">Fiche déjà envoyée à l'enseignant le {formatDay(editing.sentAt)} : il verra vos changements. L'enseignant ne peut plus être changé.</p>
        : <p className="rounded border border-blue-200 bg-blue-50 p-3 text-left text-sm text-blue-900">« Enregistrer » : la direction des études et l'administrateur voient la fiche. « Envoyer » : l'enseignant la voit aussi et peut répondre.</p>}
      {!alreadySent && !editing.input.teacherId && <p className="text-left text-xs text-slate-500">Choisissez l'enseignant pour pouvoir envoyer la fiche.</p>}
      <TwoButtons>
        {alreadySent
          ? <><VisitButton onClick={askCloseForm} disabled={saving}>Annuler</VisitButton><VisitButton primary type="submit" disabled={saving || !editing.input.classId}>{saving ? "Enregistrement…" : "Enregistrer"}</VisitButton></>
          : <><VisitButton type="submit" disabled={saving || !editing.input.classId}>{saving ? "Enregistrement…" : "Enregistrer"}</VisitButton><VisitButton primary icon={Send} disabled={saving || !editing.input.classId || !editing.input.teacherId} onClick={() => void submit(true)}>Envoyer</VisitButton></>}
      </TwoButtons>
    </form>;
  }

  if (selected) {
    const status = visitStatus(selected);
    const authorWrites = writable && selected.authorId === scope.uid;
    return <div className="grid min-w-0 gap-3" data-visit-detail>
      {page && <PageTitle title="Fiche de visite">{backCross(closeDetail)}</PageTitle>}
      {notice && <p role="status" className="rounded border border-mint/30 bg-mint/10 p-3 text-left text-sm font-semibold text-mint">{notice}</p>}
      <div className={visitCard}>
        <p className="break-words font-semibold text-ink">{visitTitle(selected)}</p>
        {selected.teacherName && <p className="break-words text-sm text-slate-700">{selected.teacherName}</p>}
        <p className="break-words text-xs text-slate-500">{visitDateLine(selected, !canWrite, "Conseiller pédagogique")}</p>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>
      <VisitBody visit={selected} />
      <VisitReply visit={selected} />
      {authorWrites
        ? <>{pdf && <VisitButton primary icon={Download} onClick={() => downloadPdf(selected)}>Télécharger le PDF</VisitButton>}
          <TwoButtons><VisitButton icon={Pencil} onClick={() => startEdit(selected)}>Modifier</VisitButton><VisitButton danger icon={Trash2} onClick={() => setDeleting(selected)}>Supprimer</VisitButton></TwoButtons></>
        : mayDelete(selected)
          ? <TwoButtons>{pdf && <VisitButton primary icon={Download} onClick={() => downloadPdf(selected)}>PDF</VisitButton>}<VisitButton danger icon={Trash2} onClick={() => setDeleting(selected)}>Supprimer</VisitButton></TwoButtons>
          : pdf && <VisitButton primary icon={Download} onClick={() => downloadPdf(selected)}>Télécharger le PDF</VisitButton>}
      {deleteQuestion}
    </div>;
  }

  return <div className="grid min-w-0 gap-3">
    {page && <PageTitle title="Fiches de visite" />}
    <p className="text-left text-sm text-slate-600">{canWrite
      ? "Vos fiches de visite. La direction des études et l'administrateur les voient. L'enseignant voit seulement celles que vous lui envoyez."
      : canDelete ? "Fiches de visite des conseillers pédagogiques. Vous pouvez les lire, les télécharger et les supprimer." : "Fiches de visite des conseillers pédagogiques, en lecture seule."}</p>
    {notice && <p role="status" className="rounded border border-mint/30 bg-mint/10 p-3 text-left text-sm font-semibold text-mint">{notice}</p>}
    {writable && <VisitButton primary icon={Plus} onClick={() => startEdit()}>Nouvelle fiche de visite</VisitButton>}
    <ErrorNotice error={error} fallback="Fiches de visite indisponibles." onRetry={retry} />
    {!value && loading && <LoadingSkeleton label="Chargement des fiches…" shape="rows" />}
    {value && value.visits.length === 0 && <p className={card}>Aucune fiche de visite.</p>}
    {value && value.visits.length > 0 && <div className="grid min-w-0 gap-3 lg:grid-cols-3">{value.visits.map((visit) => {
      const status = visitStatus(visit);
      return <article key={visit.id} className={visitArticle} data-visit-card>
        <p className="break-words font-semibold text-ink">{visitTitle(visit)}</p>
        {visit.teacherName && <p className="break-words text-sm text-slate-700">{visit.teacherName}</p>}
        <p className="break-words text-xs text-slate-500">{visitDateLine(visit, !canWrite)}</p>
        <Pill tone={status.tone}>{status.label}</Pill>
        <TwoButtons bottom>
          <VisitButton onClick={() => { setNotice(""); setSelectedId(visit.id); }}>Voir la fiche</VisitButton>
          {pdf ? <VisitButton icon={Download} onClick={() => downloadPdf(visit)}>PDF</VisitButton> : <span />}
        </TwoButtons>
      </article>;
    })}</div>}
  </div>;
}
