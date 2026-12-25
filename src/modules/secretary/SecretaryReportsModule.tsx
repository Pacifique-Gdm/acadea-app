import { useEffect, useMemo, useState } from "react";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { ArchiveRestore, Download, FilePlus2, FileText, Trash2 } from "lucide-react";
import { AdminDrawer, SectionTitle } from "../../components/ui";
import { createSecretaryReport, deleteSecretaryReportPermanently, restoreSecretaryReport, subscribeToSecretaryReports, updateSecretaryReport } from "../../services/secretaryReports";
import { escapePdfHtml, pdfInfoGrid, pdfSection, renderAcadPdfPreview } from "../../utils/pdf";
import { refreshErrorMessage } from "../../utils/refreshErrors";
import type { AppUser, School, SchoolYear } from "../../types";
import type { SecretaryReport, SecretaryReportType } from "./secretaryTypes";
import type { AiKnownPeople } from "../../services/aiKnownNames";
import { SecretaryAiAssistant } from "./SecretaryAiAssistant";
import { applyReportAiSections, buildReportAiSections, MEETING_MINUTES_SECTION_LABELS, MEETING_MINUTES_SECTION_ORDER, reportAiSectionLabels, REPORT_AI_SECTION_DEFINITIONS } from "./reportAiSections";
import { normalizeReportSignatories, prepareReportSignatories, reportSignatoriesPdfHtml, type ReportSignatory } from "./reportSignatories";
import { PdfSettingsFields } from "../../components/pdf/PdfSettingsFields";
import { DEFAULT_PDF_SETTINGS, normalizePdfSettings, pdfEditorStyle, readStoredPdfSettings, type PdfGenerationSettings } from "../../utils/pdfSettings";
import { filterSecretaryReports } from "./secretaryListFilters";
import { exportSecretaryReportListPdf } from "./secretaryListPdf";
import { SignatoriesEditor } from "./SignatoriesEditor";
import { SecretaryDocumentFormActions } from "./SecretaryDocumentFormActions";
import { SecretaryViewActionButton } from "./SecretaryViewActionButton";
import { SecretaryDocumentDeleteDialog } from "./SecretaryDocumentDeleteDialog";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { frenchLongDate } from "../../utils/frenchDate";
import { ButtonLoading, LoadingSkeleton } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { usePhone } from "../../hooks/useSmallPhone";

const reportFields: Record<SecretaryReportType, string[]> = {
  meeting_minutes: MEETING_MINUTES_SECTION_ORDER.filter((field) => field !== "signatures"),
  activity_report: REPORT_AI_SECTION_DEFINITIONS.activity_report.map(({ formField }) => formField),
  incident_report: REPORT_AI_SECTION_DEFINITIONS.incident_report.map(({ formField }) => formField),
  official_minutes: [...REPORT_AI_SECTION_DEFINITIONS.official_minutes.map(({ formField }) => formField), "signatures"],
  administrative_note: [...REPORT_AI_SECTION_DEFINITIONS.administrative_note.map(({ formField }) => formField), "signataire"],
  other: [...REPORT_AI_SECTION_DEFINITIONS.other.map(({ formField }) => formField), "signatures"],
};
const labels: Record<SecretaryReportType, string> = { meeting_minutes: "Compte rendu", activity_report: "Rapport d'activités", incident_report: "Rapport d'incident", official_minutes: "Procès-verbal", administrative_note: "Note administrative", other: "Autre rapport officiel" };
const meetingMinutesFormLabels: Record<string, string> = { lieu: "Lieu", objet: "Objet", participants: "Participants", "points abordés": "Points abordés", décisions: "Décisions", recommandations: "Recommandations" };

export function SecretaryReportsModule({ user, school, year, people }: { user: AppUser; school: School; year: SchoolYear; people?: AiKnownPeople }) {
  const phone = usePhone();
  const [reports, setReports] = useState<SecretaryReport[]>([]);
  const [selected, setSelected] = useState<SecretaryReport | null>(null);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<SecretaryReportType>("meeting_minutes");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [content, setContent] = useState<Record<string, string>>({});
  const [signatories, setSignatories] = useState<ReportSignatory[]>([]);
  const [pdfSettings, setPdfSettings] = useState<PdfGenerationSettings>(DEFAULT_PDF_SETTINGS);
  const [queryText, setQueryText] = useState("");
  const [typeFilter, setTypeFilter] = useState<"" | "all" | SecretaryReportType>("");
  const [archiveView, setArchiveView] = useState<"active" | "archived">("active");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<SecretaryReport | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [pdfBusyId, setPdfBusyId] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadToken, setLoadToken] = useState(0);
  // 18/12/2026 (chargement officiel partout) : « Aucun… » seulement une fois la liste reçue.
  const [reportsLoaded, setReportsLoaded] = useState(false);
  const retryLoad = () => { setLoadError(""); setLoadToken((value) => value + 1); };
  useEffect(() => subscribeToSecretaryReports({ user, schoolId: school.id, schoolYearId: year.id, onData: (rows) => { setReports(rows); setReportsLoaded(true); setLoadError(""); }, onError: (error) => setLoadError(refreshErrorMessage(error)) }), [school.id, user, year.id, loadToken]);
  const visible = useMemo(() => filterSecretaryReports(reports, queryText, typeFilter || "all", labels).filter((report) => archiveView === "archived" ? report.status === "archived" : report.status !== "archived"), [archiveView, queryText, reports, typeFilter]);
  const aiSections = useMemo(() => buildReportAiSections(type, content), [content, type]);
  const aiSectionLabels = useMemo(() => reportAiSectionLabels(type), [type]);
  const editorStyle = useMemo(() => pdfEditorStyle(pdfSettings), [pdfSettings]);
  const canManage = year.status === "active";
  const readOnly = !canManage || Boolean(selected && selected.status !== "draft");

  function show(report?: SecretaryReport) {
    if (!report && !canManage) return;
    setSelected(report ?? null); setType(report?.type ?? "meeting_minutes"); setTitle(report?.title ?? ""); setDate(report?.documentDate ?? new Date().toISOString().slice(0, 10)); setStartTime(report?.startTime ?? ""); setEndTime(report?.endTime ?? ""); setContent(report?.structuredContent ?? {}); setSignatories(normalizeReportSignatories(report?.signatories, report?.structuredContent?.signatures)); setPdfSettings(report ? normalizePdfSettings(report.pdfSettings) : readStoredPdfSettings()); setFormError(""); setOpen(true);
  }
  async function save() {
    if (busy || readOnly) return;
    if (!type || !title.trim() || !date || Number.isNaN(new Date(`${date}T00:00:00`).getTime()) || !startTime || !endTime || reportFields[type].some((field) => !content[field]?.trim())) { setFormError("Renseignez le type, le titre, une date valide, les heures et tous les champs obligatoires."); return; }
    if (endTime < startTime) { setFormError("L'heure de fin doit être postérieure ou égale à l'heure de début."); return; }
    const preparedSignatories = prepareReportSignatories(signatories);
    if (type === "meeting_minutes" && preparedSignatories.error) { setFormError(preparedSignatories.error); return; }
    setBusy(true); setMessage(""); setFormError("");
    const structuredContent = type === "meeting_minutes" ? Object.fromEntries(Object.entries(content).filter(([key]) => key !== "signatures")) : content;
    try { if (selected) await updateSecretaryReport(user, selected, { type, title, documentDate: date, startTime, endTime, structuredContent, signatories: type === "meeting_minutes" ? preparedSignatories.items : selected.signatories, pdfSettings }); else await createSecretaryReport({ user, schoolId: school.id, schoolYearId: year.id, type, title, documentDate: date, startTime, endTime, structuredContent, pdfSettings, ...(type === "meeting_minutes" ? { signatories: preparedSignatories.items } : {}) }); setSelected(null); setType("meeting_minutes"); setTitle(""); setDate(new Date().toISOString().slice(0, 10)); setStartTime(""); setEndTime(""); setContent({}); setSignatories([]); setPdfSettings(DEFAULT_PDF_SETTINGS); setOpen(false); setMessage("Rapport généré et enregistré en brouillon."); }
    catch (error) { console.error("Échec de la génération du rapport", error); setFormError(userFacingError(error, "Génération du rapport impossible.")); } finally { setBusy(false); }
  }
  async function preview(report: SecretaryReport) {
    const reportSignatories = normalizeReportSignatories(report.signatories, report.structuredContent.signatures);
    const contentEntries = report.type === "meeting_minutes" ? MEETING_MINUTES_SECTION_ORDER.filter((key) => key !== "signatures").map((key) => [key, report.structuredContent[key] ?? ""] as const) : Object.entries(report.structuredContent);
    const signaturesHtml = reportSignatoriesPdfHtml(reportSignatories);
    await renderAcadPdfPreview({ vectorText: true, filename: `${report.reportNumber}.pdf`, title: report.title, school, year, subtitle: `${labels[report.type]} · ${report.reportNumber}`, pdfSettings: report.pdfSettings, sections: [`<div class="report-info-row">${pdfInfoGrid([{ label: "DATE", value: frenchLongDate(report.documentDate) }, { label: "HEURE DE DÉBUT", value: report.startTime || "Non renseignée" }, { label: "HEURE DE FIN", value: report.endTime || "Non renseignée" }, { label: "AUTEUR", value: report.authorName }])}</div>`, ...contentEntries.map(([key, value]) => pdfSection(report.type === "meeting_minutes" ? MEETING_MINUTES_SECTION_LABELS[key as keyof typeof MEETING_MINUTES_SECTION_LABELS] : key, `<p class="report-justified-text">${escapePdfHtml(value)}</p>`, { className: "report-section" })), ...(report.type === "meeting_minutes" && signaturesHtml ? [signaturesHtml] : [])] });
  }

  async function showReportPdf(report: SecretaryReport) {
    if (pdfBusyId) return;
    setPdfBusyId(report.id); setMessage("");
    try { await preview(report); }
    catch (error) { console.error("Échec de génération du PDF du rapport", error); setMessage(userFacingError(error, "Impossible d'afficher le PDF du rapport.")); }
    finally { setPdfBusyId(""); }
  }

  async function exportFilteredReports() {
    if (exportBusy || visible.length === 0) return;
    setExportBusy(true); setMessage("");
    const filters = [queryText.trim() ? `Recherche : ${queryText.trim()}` : "", typeFilter && typeFilter !== "all" ? `Type : ${labels[typeFilter]}` : ""].filter(Boolean).join(" · ");
    try { await exportSecretaryReportListPdf({ rows: visible, school, year, filters, typeLabels: labels }); }
    catch (error) { console.error("Échec de l'export PDF des rapports", error); setMessage(userFacingError(error, "Export PDF des rapports impossible.")); }
    finally { setExportBusy(false); }
  }

  async function confirmPermanentDelete() {
    if (!canManage || !deleteTarget || deleteBusy || deleteConfirmation !== "SUPPRIMER RAPPORT") return;
    setDeleteBusy(true);
    try {
      await deleteSecretaryReportPermanently(user, deleteTarget, deleteConfirmation);
      setReports((current) => current.filter((report) => report.id !== deleteTarget.id));
      setMessage("Rapport supprimé définitivement.");
      setDeleteTarget(null);
      setDeleteConfirmation("");
    } catch (error) {
      console.error("Échec de la suppression définitive du rapport", error);
      setMessage(userFacingError(error, "Suppression du rapport impossible."));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function restoreArchivedReport(report: SecretaryReport) {
    if (!canManage || deleteBusy) return;
    setDeleteBusy(true); setMessage("");
    try {
      await restoreSecretaryReport(user, report);
      setMessage("Rapport restauré.");
    } catch (error) { console.error("Échec de l’archivage du rapport", error); setMessage(userFacingError(error, "Action impossible.")); }
    finally { setDeleteBusy(false); }
  }

  // Téléphone (24/12/2026) : la recherche seule au-dessus, puis le bouton du haut, « PDF » et les filtres dans la même barre.
  const searchField = <input className="input min-w-0" placeholder="Rechercher" value={queryText} onChange={(event) => setQueryText(event.target.value)} />;
  const pdfButton = <button type="button" className="pdf-export-button whitespace-nowrap px-3" disabled={exportBusy || visible.length === 0} onClick={() => void exportFilteredReports()}><Download className="h-4 w-4" /> <ButtonLoading busy={exportBusy} label="Génération du PDF des rapports…" shortLabel="PDF…">{"PDF"}</ButtonLoading></button>;
  return <section className="grid gap-4"><SectionTitle title="Rapports" subtitle="Documents administratifs structurés de l'établissement." /><ErrorNotice error={loadError} onRetry={retryLoad} load="Les rapports n'ont pas pu être chargés" />{message && <p className="rounded border bg-white p-3 text-sm">{message}</p>}
    <div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]">{phone && searchField}<ButtonBar phoneOnly><button type="button" className="primary-button justify-center whitespace-nowrap px-3" disabled={!canManage} onClick={() => show()}><FilePlus2 className="h-4 w-4" /> Nouveau rapport</button>{phone && pdfButton}{!phone && searchField}<select className="input min-w-0" aria-label="Types de rapport" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)}><option value="" disabled>Types de rapport</option><option value="all">Tous les types</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select className="input min-w-0" aria-label="État d’archivage" value={archiveView} onChange={(event) => setArchiveView(event.target.value as typeof archiveView)}><option value="active">Rapports actifs</option><option value="archived">Archives</option></select>{!phone && pdfButton}</ButtonBar></div>
    <ReliefTable simple><div className="overflow-x-auto rounded border bg-white"><table className="min-w-[720px] w-full text-sm"><thead className="bg-slate-50 text-left"><tr><th className="p-3">Numéro</th><th>Titre</th><th>Type</th><th>Date</th><th className="text-center">Actions</th></tr></thead><tbody>{visible.map((report) => <tr className="border-t" key={report.id}><td className="p-3 font-semibold">{report.reportNumber}</td><td>{report.title}</td><td>{labels[report.type]}</td><td>{frenchLongDate(report.documentDate)}</td><td><ButtonBar className="flex items-center justify-center gap-1.5"><SecretaryViewActionButton onClick={() => show(report)} /><button type="button" title="Afficher le PDF" aria-label="Afficher le PDF" disabled={Boolean(pdfBusyId)} className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-50" onClick={() => void showReportPdf(report)}><ButtonLoading busy={pdfBusyId === report.id} label="Génération du PDF…" shortLabel="PDF…"><FileText className="h-4 w-4" /><span className="pdf-word">PDF</span></ButtonLoading></button>{report.status === "archived" ? <><button type="button" title="Restaurer" aria-label="Restaurer" disabled={!canManage || deleteBusy} className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50" onClick={() => void restoreArchivedReport(report)}><ArchiveRestore className="h-4 w-4" /></button>{report.authorId === user.id && report.archivedFromStatus === "draft" && <button type="button" title="Supprimer" aria-label="Supprimer" disabled={!canManage || deleteBusy} className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50" onClick={() => { setDeleteTarget(report); setDeleteConfirmation(""); }}><Trash2 className="h-4 w-4" /></button>}</> : report.status === "draft" && report.authorId === user.id ? <button type="button" title="Supprimer" aria-label="Supprimer" disabled={!canManage || deleteBusy} className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-red-50 text-red-700 transition hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 disabled:opacity-50" onClick={() => { setDeleteTarget(report); setDeleteConfirmation(""); }}><Trash2 className="h-4 w-4" /></button> : null}</ButtonBar></td></tr>)}</tbody></table>{!reportsLoaded ? !loadError && <LoadingSkeleton label="Chargement des rapports…" shape="rows" count={3} className="p-3" /> : visible.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Aucun rapport correspondant à la recherche et au type sélectionné.</p>}</div></ReliefTable>
    {open && <AdminDrawer title={selected ? selected.reportNumber : "Nouveau rapport"} onClose={() => !busy && setOpen(false)} closeLabel="Fermer"><form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {!readOnly && <div className="flex justify-end"><SecretaryAiAssistant user={user} people={people} schoolId={school.id} academicYearId={year.id} documentId={selected?.id} documentType={type} documentCategory="rapport" documentTypeLabel={labels[type]} documentDate={date} documentTime={startTime} documentEndTime={endTime} schoolName={school.name} academicYearName={year.name} sections={aiSections} sectionLabels={aiSectionLabels} aiAssistant={school.aiAssistant} onAccept={() => undefined} onApplySections={(generated) => setContent((previous) => { const updatedFormValues = applyReportAiSections(type, previous, generated); if (import.meta.env.VITE_APP_ENV !== "production") console.info("Secretary AI report form updated", { updatedFormValues }); return updatedFormValues; })} /></div>}
      <label className="grid gap-1 text-sm font-semibold">Type de rapport<select aria-label="Type de rapport" className="input" value={type} disabled={readOnly} onChange={(event) => { setType(event.target.value as SecretaryReportType); setContent({}); setFormError(""); }}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <input className="input" value={title} disabled={readOnly} placeholder="Titre" onChange={(event) => setTitle(event.target.value)} />
      <label className="grid gap-1 text-sm font-semibold">Date<input className="input" type="date" value={date} disabled={readOnly} onChange={(event) => setDate(event.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-semibold">Heure de début<input className="input" type="time" value={startTime} disabled={readOnly} onInput={(event) => setStartTime(event.currentTarget.value)} /></label><label className="grid gap-1 text-sm font-semibold">Heure de fin<input className="input" type="time" value={endTime} disabled={readOnly} onInput={(event) => setEndTime(event.currentTarget.value)} /></label></div>
      {reportFields[type].map((field) => <label className="report-form-section grid gap-1 pt-2 text-sm font-semibold first:pt-0" key={field}><span>{type === "meeting_minutes" ? meetingMinutesFormLabels[field] : field}</span><textarea className={`input ${type === "meeting_minutes" && (field === "lieu" || field === "objet") ? "min-h-12" : "min-h-20"}`} style={editorStyle} disabled={readOnly} value={content[field] ?? ""} onChange={(event) => setContent({ ...content, [field]: event.target.value })} /></label>)}
      {type === "meeting_minutes" && <div className="report-form-section pt-2"><SignatoriesEditor value={signatories} onChange={setSignatories} readOnly={readOnly} title="Signataires" /></div>}
      <PdfSettingsFields value={pdfSettings} onChange={setPdfSettings} disabled={readOnly || busy} />
      <ErrorNotice error={formError} onRetry={() => void save()} />
      <SecretaryDocumentFormActions generateLabel={selected ? "Enregistrer" : "Générer rapport"} busyLabel={selected ? "Enregistrement du rapport…" : "Génération du rapport…"} busyShortLabel={selected ? "Enregistrement…" : "Génération…"} busy={busy} disabled={readOnly} onCancel={() => setOpen(false)} />
    </form></AdminDrawer>}
    {deleteTarget && <SecretaryDocumentDeleteDialog kind="report" value={deleteConfirmation} busy={deleteBusy} onValueChange={setDeleteConfirmation} onCancel={() => { if (!deleteBusy) { setDeleteTarget(null); setDeleteConfirmation(""); } }} onConfirm={() => void confirmPermanentDelete()} />}
  </section>;
}
