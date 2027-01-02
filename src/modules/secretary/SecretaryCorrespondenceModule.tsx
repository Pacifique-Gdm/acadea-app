import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { PdfButton } from "../../components/ui/PdfButton";
import { useEffect, useMemo, useRef, useState } from "react";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { ArchiveRestore, Eye, Plus, Search, Trash2 } from "lucide-react";
import { AdminDrawer, SectionTitle } from "../../components/ui";
import { createCorrespondence, deleteCorrespondencePermanently, downloadCorrespondenceAttachment, replaceCorrespondenceAttachment, subscribeToCorrespondences, unarchiveCorrespondence, updateCorrespondence } from "../../services/secretaryCorrespondence";
import { escapePdfHtml, pdfInfoGrid, pdfSection, renderAcadPdfPreview } from "../../utils/pdf";
import { refreshErrorMessage } from "../../utils/refreshErrors";
import type { AppUser, School, SchoolYear } from "../../types";
import type { Correspondence, CorrespondenceDirection, CorrespondenceStatus } from "./secretaryTypes";
import type { AiKnownPeople } from "../../services/aiKnownNames";
import { OutgoingCorrespondenceForm, type OutgoingSaveRequest } from "./OutgoingCorrespondenceForm";
import { SecretaryViewActionButton } from "./SecretaryViewActionButton";
import { previewOutgoingCorrespondence } from "./outgoingCorrespondencePdf";
import { filterSecretaryCorrespondences } from "./secretaryListFilters";
import { exportCorrespondenceListPdf } from "./secretaryListPdf";
import { CORRESPONDENCE_DELIVERY_MODES, correspondenceDeliveryModeLabel } from "./correspondenceOptions";
import { SecretaryDocumentDeleteDialog } from "./SecretaryDocumentDeleteDialog";
import { userFacingError } from "../../utils/userFacingError";
import { frenchLongDate } from "../../utils/frenchDate";
import { ButtonLoading, LoadingSkeleton } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { usePhone } from "../../hooks/useSmallPhone";
import { FrenchDateField } from "../../components/ui/FrenchDateField";

const initialInput = { direction: "incoming" as CorrespondenceDirection, date: new Date().toISOString().slice(0, 10), subject: "", sender: "", recipient: "", content: "", copiePourInformation: "", status: "received" as CorrespondenceStatus };

function correspondencePdfSections(item: Correspondence) {
  const safeContent = escapePdfHtml(item.content?.trim() || "Contenu non renseigné.").replaceAll("\n", "<br />");
  const sections = [
    pdfInfoGrid([
      { label: "Référence", value: item.referenceNumber },
      { label: "Date", value: frenchLongDate(item.date) },
      { label: "Expéditeur", value: item.sender },
      { label: "Destinataire", value: item.recipient },
    ]),
    pdfSection("Objet", `<p><strong>${escapePdfHtml(item.subject)}</strong></p>`),
    pdfSection("Courrier", `<div style="line-height:1.65;text-align:justify;white-space:normal">${safeContent}</div>`),
  ];
  if (item.copiePourInformation?.trim()) sections.push(pdfSection("Copie pour information", `<p>${escapePdfHtml(item.copiePourInformation)}</p>`));
  return sections;
}

function correspondenceErrorMessage(error: unknown) {
  const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
  if (code.includes("permission-denied")) return "Votre session ne permet pas d'enregistrer ce courrier.";
  if (code.startsWith("storage/")) return "Le courrier a été enregistré, mais la pièce jointe n'a pas pu être téléversée.";
  return userFacingError(error, "Impossible d'enregistrer le courrier pour le moment.");
}

export function SecretaryCorrespondenceModule({ user, users = [], school, year, people }: { user: AppUser; users?: AppUser[]; school: School; year: SchoolYear; people?: AiKnownPeople }) {
  const phone = usePhone();
  const [items, setItems] = useState<Correspondence[]>([]);
  const [queryText, setQueryText] = useState("");
  const [direction, setDirection] = useState<"all" | CorrespondenceDirection>("all");
  const [outgoingType, setOutgoingType] = useState("all");
  const [priority, setPriority] = useState("all");
  const [deliveryMode, setDeliveryMode] = useState("all");
  const [editing, setEditing] = useState<Correspondence | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [input, setInput] = useState(initialInput);
  const [selectedDirection, setSelectedDirection] = useState<"" | CorrespondenceDirection>("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sensitiveAction, setSensitiveAction] = useState<{ kind: "delete"; target: Correspondence } | null>(null);
  const [confirmationText, setConfirmationText] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [pdfBusyId, setPdfBusyId] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadToken, setLoadToken] = useState(0);
  // 18/12/2026 (chargement officiel partout) : « Aucun… » seulement une fois la liste reçue.
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const retryLoad = () => { setLoadError(""); setLoadToken((value) => value + 1); };
  const saveLock = useRef(false);
  const canManage = year.status === "active";
  const readOnly = !canManage || editing?.status === "archived";

  useEffect(() => subscribeToCorrespondences({ user, schoolId: school.id, schoolYearId: year.id, onData: (rows) => { setItems(rows); setItemsLoaded(true); setLoadError(""); }, onError: (error) => setLoadError(refreshErrorMessage(error)) }), [school.id, user, year.id, loadToken]);
  useEffect(() => { if (!message) return; const timer = window.setTimeout(() => setMessage(""), 4000); return () => window.clearTimeout(timer); }, [message]);
  const filtered = useMemo(() => filterSecretaryCorrespondences(items, queryText, direction, outgoingType, priority, deliveryMode), [deliveryMode, direction, items, outgoingType, priority, queryText]);

  function finishSuccessfulSave(successMessage: string) {
    setEditing(null);
    setInput(initialInput);
    setSelectedDirection("");
    setFile(null);
    setQueryText("");
    setDirection("all");
    setMessage(successMessage);
    setFormOpen(false);
  }

  async function save() {
    if (saveLock.current || readOnly) return;
    if (!input.date || !input.subject.trim() || !input.sender.trim() || !input.recipient.trim()) {
      setMessage("Renseignez la date, l'objet, l'expéditeur et le destinataire du courrier.");
      return;
    }
    saveLock.current = true;
    setBusy(true); setMessage("");
    try {
      const payload = {
        ...input,
        copiePourInformation: input.direction === "outgoing" && input.copiePourInformation.trim() ? input.copiePourInformation.trim() : undefined,
      };
      const item = editing
        ? (await updateCorrespondence(user, editing, payload), { ...editing, ...payload })
        : await createCorrespondence({ user, schoolId: school.id, schoolYearId: year.id, input: payload });
      if (input.direction === "incoming" && file) {
        try {
          await replaceCorrespondenceAttachment(user, item, file);
        } catch (uploadError) {
          console.error("Échec du téléversement de la pièce jointe du courrier", uploadError);
          finishSuccessfulSave("Courrier enregistré, mais la pièce jointe n'a pas pu être téléversée.");
          return;
        }
      }
      if (input.direction === "outgoing") {
        try {
          await printCorrespondence({ ...item, ...input, attachment: undefined });
        } catch {
          finishSuccessfulSave("Courrier enregistré, mais le PDF n'a pas pu être généré. Vous pouvez le générer depuis la liste.");
          return;
        }
      }
      finishSuccessfulSave("Courrier enregistré.");
    } catch (error) { console.error("Échec de l'enregistrement du courrier", error); setMessage(correspondenceErrorMessage(error)); }
    finally { saveLock.current = false; setBusy(false); }
  }

  async function viewAttachment(item: Correspondence) {
    const tab = window.open("", "_blank");
    if (!tab) { setMessage("Autorisez l'ouverture d'un nouvel onglet pour consulter la pièce jointe."); return; }
    tab.opener = null;
    try {
      const { blob } = await downloadCorrespondenceAttachment(user, item);
      const url = URL.createObjectURL(blob);
      tab.location.replace(url);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      tab.close();
      setMessage(correspondenceErrorMessage(error));
    }
  }

  async function saveOutgoing(request: OutgoingSaveRequest) {
    if (saveLock.current || readOnly) return;
    saveLock.current = true; setBusy(true); setMessage("");
    let persisted: Correspondence | null = null;
    try {
      const payload = { ...request.item, status: request.status };
      const saved = editing
        ? (await updateCorrespondence(user, editing, { date: payload.date, subject: payload.subject, sender: payload.sender, recipient: payload.recipient, content: payload.content, status: request.status, outgoing: payload.outgoing, pdfSettings: payload.pdfSettings }), { ...editing, ...payload })
        : await createCorrespondence({ user, schoolId: school.id, schoolYearId: year.id, input: { direction: "outgoing", date: payload.date, subject: payload.subject, sender: payload.sender, recipient: payload.recipient, content: payload.content, status: request.status, outgoing: payload.outgoing, pdfSettings: payload.pdfSettings } });
      persisted = saved;
      finishSuccessfulSave(request.status === "draft" ? "Brouillon enregistré." : request.status === "pending_validation" ? "Courrier soumis à validation." : "Courrier finalisé.");
    } catch (error) {
      console.error("Échec de l'enregistrement du courrier sortant", error);
      if (persisted) {
        setEditing(persisted);
        setMessage("Le courrier est enregistré, mais un fichier n’a pas pu être téléversé. Corrigez le fichier puis réessayez sans créer de doublon.");
      } else setMessage(correspondenceErrorMessage(error));
    } finally { saveLock.current = false; setBusy(false); }
  }

  async function printCorrespondence(item: Correspondence) {
    if (item.direction === "outgoing" && item.outgoing) return previewOutgoingCorrespondence(item, school, year);
    if (!item.referenceNumber?.trim()) throw new Error("Référence du courrier absente.");
    await renderAcadPdfPreview({ vectorText: true, filename: `${item.referenceNumber}.pdf`, title: "Courrier administratif", school, year, subtitle: item.referenceNumber, sections: correspondencePdfSections(item) });
  }

  async function showCorrespondencePdf(item: Correspondence) {
    if (pdfBusyId) return;
    setPdfBusyId(item.id); setMessage("");
    try { await printCorrespondence(item); }
    catch (error) { console.error("Échec de génération du PDF du courrier", error); setMessage(userFacingError(error, "Impossible d'afficher le PDF du courrier.")); }
    finally { setPdfBusyId(""); }
  }

  async function exportFilteredCorrespondences() {
    if (exportBusy || filtered.length === 0) return;
    setExportBusy(true); setMessage("");
    const filters = [queryText.trim() ? `Recherche : ${queryText.trim()}` : "", direction !== "all" ? `Sens : ${direction === "incoming" ? "Entrant" : "Sortant"}` : "", outgoingType !== "all" ? `Type : ${outgoingType}` : "", priority !== "all" ? `Priorité : ${priority}` : "", deliveryMode !== "all" ? `Mode d’acheminement : ${correspondenceDeliveryModeLabel(deliveryMode)}` : ""].filter(Boolean).join(" · ");
    try { await exportCorrespondenceListPdf({ rows: filtered, school, year, filters, typeLabel: (item) => item.direction === "incoming" ? "Courrier entrant" : correspondenceTypeLabel(item.outgoing?.correspondenceType) }); }
    catch (error) { console.error("Échec de l'export PDF des courriers", error); setMessage(userFacingError(error, "Export PDF des courriers impossible.")); }
    finally { setExportBusy(false); }
  }

  function closeSensitiveAction() { if (actionBusy) return; setSensitiveAction(null); setConfirmationText(""); }

  async function restoreArchived(item: Correspondence) {
    if (!canManage || actionBusy) return;
    setActionBusy(true); setMessage("");
    try {
      await unarchiveCorrespondence(user, item);
      setMessage("Courrier restauré.");
    } catch (error) { console.error("Échec de l’archivage du courrier", error); setMessage(correspondenceErrorMessage(error)); }
    finally { setActionBusy(false); }
  }

  async function executeSensitiveAction() {
    if (!canManage || !sensitiveAction || actionBusy) return;
    if (confirmationText !== "SUPPRIMER COURRIER") return;
    setActionBusy(true);
    try {
      const cleanup = await deleteCorrespondencePermanently(user, sensitiveAction.target, confirmationText);
      setItems((current) => current.filter((item) => item.id !== sensitiveAction.target.id));
      setMessage(cleanup.storageCleanupSucceeded ? "Courrier supprimé définitivement." : "Courrier supprimé. Le nettoyage des fichiers doit être vérifié.");
      setSensitiveAction(null); setConfirmationText("");
    } catch (error) { console.error("Échec de l'action sur le courrier", error); setMessage(correspondenceErrorMessage(error)); }
    finally { setActionBusy(false); }
  }

  // Téléphone (24/12/2026) : la recherche seule au-dessus, puis le bouton du haut, « PDF » et les filtres dans la même barre.
  const attachButton = <label htmlFor="secretariat-piece-jointe" className={`secondary-button w-full cursor-pointer justify-center ${readOnly ? "pointer-events-none opacity-60" : ""}`}>Choisir la pièce jointe</label>;
  const searchField = <label className="flex min-w-0 items-center gap-2 rounded border bg-white px-3"><Search className="h-4 w-4" /><input className="min-w-0 flex-1 py-2 outline-none" value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder="Rechercher" /></label>;
  const pdfButton = <PdfButton className="pdf-export-button whitespace-nowrap px-3" disabled={exportBusy || filtered.length === 0} onClick={() => void exportFilteredCorrespondences()} busy={exportBusy} busyLabel="Génération du PDF des courriers…" />;
  return <section className="grid gap-4">
    <SectionTitle title="Courriers" subtitle="Courriers administratifs entrants et sortants." />
    <div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1fr)_auto]" data-une-ligne>
      {phone && searchField}
      <ButtonBar phoneOnly><button type="button" className="primary-button justify-center whitespace-nowrap px-3" disabled={!canManage} onClick={() => { setEditing(null); setInput(initialInput); setSelectedDirection(""); setFormOpen(true); }}><Plus className="h-4 w-4" /> Nouveau courrier</button>{phone && pdfButton}
      {!phone && searchField}
      <select className="input min-w-0" value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}><option value="all">Tous les sens</option><option value="incoming">Entrant</option><option value="outgoing">Sortant</option></select>
      <select className="input min-w-0" value={outgoingType} onChange={(event) => setOutgoingType(event.target.value)}><option value="all">Tous les types</option><option value="administrative_letter">Lettre administrative</option><option value="official_request">Demande officielle</option><option value="administrative_response">Réponse administrative</option><option value="transmission_letter">Lettre de transmission</option><option value="summons">Convocation</option><option value="notification">Notification</option><option value="formal_notice">Mise en demeure</option><option value="information_letter">Lettre d’information</option><option value="other">Autre</option></select>
      <select className="input min-w-0" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="all">Toutes les priorités</option><option value="normal">Normale</option><option value="important">Importante</option><option value="urgent">Urgente</option><option value="very_urgent">Très urgente</option></select>
      <select className="input min-w-0" aria-label="Mode d’acheminement" value={deliveryMode} onChange={(event) => setDeliveryMode(event.target.value)}><option value="all">Tous les modes</option>{CORRESPONDENCE_DELIVERY_MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      {!phone && pdfButton}</ButtonBar>
    </div>
    {/* 02/01/2027 : messages sous la barre, au-dessus du tableau ; quand ils arrivent, aucun bouton ne descend. */}
    <ErrorNotice error={loadError} onRetry={retryLoad} load="Les courriers n'ont pas pu être chargés" />{message && <p className="rounded border border-slate-200 bg-white p-3 text-sm">{message}</p>}
    <ReliefTable simple><div className="max-w-full overflow-x-auto rounded border bg-white"><table className="w-full min-w-[860px] table-fixed max-sm:min-w-[64rem] text-sm"><thead className="bg-slate-50 text-left"><tr><th className="w-[15%] p-3">Référence</th><th className="w-[11%]">Date</th><th className="w-[14%]">Type</th><th className="w-[14%]">Expéditeur</th><th className="w-[14%]">Destinataire</th><th className="w-[20%]">Objet</th><th className="w-[12%] text-center max-sm:w-[14rem]">Actions</th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id} className="border-t"><TableCell value={item.referenceNumber} strong /><TableCell value={frenchLongDate(item.date)} /><TableCell value={item.direction === "incoming" ? "Courrier entrant" : correspondenceTypeLabel(item.outgoing?.correspondenceType)} /><TableCell value={item.sender || school.name} /><TableCell value={item.recipient} /><TableCell value={item.subject} /><td className="p-2"><ButtonBar className="flex items-center justify-center gap-1.5 whitespace-nowrap"><SecretaryViewActionButton onClick={() => { setEditing(item); setInput({ direction: item.direction, date: item.date, subject: item.subject, sender: item.sender, recipient: item.recipient, content: item.content, copiePourInformation: item.copiePourInformation ?? "", status: item.status }); setSelectedDirection(item.direction); setFormOpen(true); }} /><PdfButton className="pdf-export-button h-9 shrink-0 whitespace-nowrap px-3" title="Afficher le PDF" aria-label="Afficher le PDF" disabled={Boolean(pdfBusyId)} busy={pdfBusyId === item.id} onClick={() => void showCorrespondencePdf(item)} />{item.status === "archived" ? <><CorrespondenceActionButton label="Restaurer" icon={ArchiveRestore} disabled={!canManage || actionBusy} onClick={() => void restoreArchived(item)} />{item.createdBy === user.id && item.archivedFromStatus === "draft" && <CorrespondenceActionButton label="Supprimer" icon={Trash2} danger disabled={!canManage || actionBusy} onClick={() => { setConfirmationText(""); setSensitiveAction({ kind: "delete", target: item }); }} />}</> : item.status === "draft" && item.createdBy === user.id ? <CorrespondenceActionButton label="Supprimer" icon={Trash2} danger disabled={!canManage || actionBusy} onClick={() => { setConfirmationText(""); setSensitiveAction({ kind: "delete", target: item }); }} /> : null}</ButtonBar></td></tr>)}</tbody></table>{!itemsLoaded ? !loadError && <LoadingSkeleton label="Chargement des courriers…" shape="rows" count={3} className="p-3" /> : filtered.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Aucun courrier correspondant aux filtres actifs.</p>}</div></ReliefTable>
    {formOpen && <AdminDrawer title={editing ? (input.direction === "outgoing" ? "Courrier sortant" : "Courrier entrant") : selectedDirection === "outgoing" ? "Nouveau courrier sortant" : selectedDirection === "incoming" ? "Nouveau courrier entrant" : "Nouveau courrier"} onClose={() => !busy && setFormOpen(false)} closeLabel="Fermer">
      {!editing && <label className="mb-4 grid gap-1 text-sm"><span>Type de courrier</span><select className="input" value={selectedDirection} disabled={readOnly} onChange={(event) => { const nextDirection = event.target.value as "" | CorrespondenceDirection; setSelectedDirection(nextDirection); if (nextDirection) setInput({ ...input, direction: nextDirection, copiePourInformation: "" }); setFile(null); }}><option value="" disabled>Sélectionner le type</option><option value="incoming">Entrant</option><option value="outgoing">Sortant</option></select></label>}
      {(editing || selectedDirection) && (input.direction === "outgoing" ? <OutgoingCorrespondenceForm user={user} users={users} school={school} year={year} people={people} current={editing} busy={busy} onCancel={() => setFormOpen(false)} onSave={saveOutgoing} onPreview={printCorrespondence} /> : <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {editing && <p className="font-semibold">{editing.referenceNumber}</p>}
      <FrenchDateField value={input.date} disabled={readOnly} onChange={(value) => setInput({ ...input, date: value })} />
      <input className="input" placeholder="Objet" value={input.subject} disabled={readOnly} onChange={(event) => setInput({ ...input, subject: event.target.value })} />
      <input className="input" placeholder="Expéditeur" value={input.sender} disabled={readOnly} onChange={(event) => setInput({ ...input, sender: event.target.value })} />
      <input className="input" placeholder="Destinataire" value={input.recipient} disabled={readOnly} onChange={(event) => setInput({ ...input, recipient: event.target.value })} />
      {input.direction === "incoming" && <>
        {/* 19/12/2026 : bouton en français (même présentation que FileChooserButton), champ écrit ici pour rester verrouillé en lecture seule. */}
        <span className="grid min-w-0 gap-1"><input id="secretariat-piece-jointe" aria-label="Pièce jointe" type="file" className="sr-only" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" disabled={readOnly} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />{!phone && attachButton}<span className="min-w-0 break-words text-xs font-medium text-slate-500">{file?.name || "Aucune pièce jointe choisie"}</span></span>
        {editing?.attachment && <button type="button" className="text-left text-blue-700 underline" onClick={() => void viewAttachment(editing)}>Voir la pièce jointe</button>}
      </>}
      <ButtonBar phoneOnly>{phone && input.direction === "incoming" && attachButton}{!readOnly && <button className="primary-button justify-center" disabled={busy} type="submit"><ButtonLoading busy={busy} label="Enregistrement du courrier…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading></button>}</ButtonBar>
    </form>)}</AdminDrawer>}
    {sensitiveAction && <SecretaryDocumentDeleteDialog kind="correspondence" value={confirmationText} busy={actionBusy} onValueChange={setConfirmationText} onCancel={closeSensitiveAction} onConfirm={() => void executeSensitiveAction()} />}
  </section>;
}

function TableCell({ value, strong = false }: { value?: string; strong?: boolean }) { return <td className={`truncate p-3 ${strong ? "font-semibold" : ""}`} title={value || "-"}>{value || "-"}</td>; }

function CorrespondenceActionButton({ label, icon: Icon, onClick, danger = false, disabled = false, loading = false }: { label: string; icon: typeof Eye; onClick: () => void; danger?: boolean; disabled?: boolean; loading?: boolean }) { return <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-50 ${danger ? "bg-red-50 text-red-700 hover:bg-red-100" : "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-950"}`}><ButtonLoading busy={loading} label="Génération du PDF…" shortLabel="PDF…"><Icon aria-hidden="true" className="h-4 w-4" /></ButtonLoading></button>; }

function correspondenceTypeLabel(value?: string) {
  return ({ administrative_letter: "Lettre administrative", official_request: "Demande officielle", administrative_response: "Réponse administrative", transmission_letter: "Lettre de transmission", summons: "Convocation", notification: "Notification", formal_notice: "Mise en demeure", information_letter: "Lettre d’information", other: "Autre courrier sortant" } as Record<string, string>)[value ?? ""] ?? "Courrier sortant";
}
