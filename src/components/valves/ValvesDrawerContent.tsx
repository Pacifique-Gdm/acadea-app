import { countLabel } from "../../utils/plural";
import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { deleteDoc, doc } from "firebase/firestore";
import { Edit3, Trash2, Upload, Users } from "lucide-react";
import { Field } from "../ui";
import { AttachmentsList } from "./AttachmentsList";
import type { ValveAttachmentListItem } from "./AttachmentsList";
import { AttachmentViewer } from "./AttachmentViewer";
import { db } from "../../firebase";
import { persistFirestorePatch } from "../../services/firestoreData";
import { deleteValveAttachments, uploadValveAttachments } from "../../services/valvesStorage";
import { createAuditLog } from "../../utils/audit";
import { computeValveAudience } from "../../utils/valveAudience.js";
import type {
  AppData,
  AppNotification,
  AppUser,
  ParentProfile,
  School,
  SchoolYear,
  Student,
  ValvePublication,
  ValvePublicationAttachment,
  ValvePublicationKind,
  ValveVisibility,
} from "../../types";
import {
  buildValveClassChoices,
  buildValveVisibilityChoices,
  formatValveClassChoiceLabel,
  getApproximateValveDocumentSize,
  getPublicationAttachmentDrafts,
  getPublicationDownloadAttachments,
  getValveAttachmentKey,
  getValvePublicationErrorMessage,
  getValvePublicationParents,
  normalizeValveVisibility,
  parentCanViewValvePublication,
  validateValveAttachmentDrafts,
} from "../../utils/valves";
import type { ValveAttachmentDraft } from "../../utils/valves";
import { prepareValveAttachments, VALVE_ATTACHMENT_ACCEPT } from "../../utils/valvesMedia";
import { schoolSectionLabels } from "../../utils/schoolConfig";
import { formatDateAtHour } from "../../utils/roleLabels";
import { usePhoneBack } from "../ui/phoneBack";
import { Notice } from "../ui/Notice";
import { ButtonLoading, FileChooserButton, StatusLoading } from "../ui";
import { ButtonBar } from "../ui/ButtonBar";

const valveKindLabels: Record<ValvePublicationKind, string> = {
  communique: "Communiqué",
  palmares: "Palmarès",
  points: "Points",
  image: "Image",
  liste: "Liste",
  pdf: "PDF",
  document: "Document",
  autre: "Autre",
};

const valveVisibilityLabels: Record<ValveVisibility, string> = {
  all_parents: "Tous les parents",
  Maternelle: schoolSectionLabels.Maternelle,
  Primaire: schoolSectionLabels.Primaire,
  CTEB: schoolSectionLabels.CTEB,
  Secondaire: schoolSectionLabels.Secondaire,
  class: "Classe précise",
};

type ValvesYearData = {
  parents: ParentProfile[];
  students: Student[];
  valves: ValvePublication[];
};

export function ValvesDrawerContent({
  user,
  data,
  yearData,
  school,
  year,
  updateData,
  canManage,
  valvesUploadsEnabled = true,
  createId,
  maxValveDocumentBytes,
}: {
  user: AppUser;
  data: AppData;
  yearData: ValvesYearData;
  school: School;
  year: SchoolYear;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  canManage: boolean;
  valvesUploadsEnabled?: boolean;
  createId: (prefix: string) => string;
  maxValveDocumentBytes: number;
}) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ValvePublicationKind>("communique");
  const [visibility, setVisibility] = useState<ValveVisibility>("all_parents");
  const [targetClassKey, setTargetClassKey] = useState("");
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<ValveAttachmentDraft[]>([]);
  const [editingId, setEditingId] = useState("");
  const [refreshingAudienceId, setRefreshingAudienceId] = useState("");
  const [modifyConfirmation, setModifyConfirmation] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ValvePublication | null>(null);
  const askCloseDelete = usePhoneBack(Boolean(deleteTarget), closeDeletePublication, "fenetre", () => Boolean(deleteConfirmation));
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [feedback, setFeedback] = useState("");
  const [isPreparingAttachment, setIsPreparingAttachment] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState("");
  const [selectedAttachment, setSelectedAttachment] = useState<ValveAttachmentListItem | null>(null);
  const attachmentReadIdRef = useRef(0);
  const isPublishingRef = useRef(false);
  const currentParent = user.parentId ? yearData.parents.find((parent) => parent.id === user.parentId) : undefined;
  const valveClassChoices = buildValveClassChoices(yearData.students, targetClassKey);
  const valveVisibilityChoices = buildValveVisibilityChoices(school, editingId ? visibility : undefined);
  const canReadSchoolValves = user.role === "cashier" || user.role === "discipline_director" || user.role === "secretary";
  const visiblePublications = [...yearData.valves]
    .filter((publication) => canManage || canReadSchoolValves || (currentParent ? parentCanViewValvePublication(publication, currentParent, yearData.students) : false))
    .sort((first, second) => second.createdAt.localeCompare(first.createdAt));

  function resetForm() {
    attachmentReadIdRef.current += 1;
    setTitle("");
    setKind("communique");
    setVisibility("all_parents");
    setTargetClassKey("");
    setBody("");
    setAttachments([]);
    setIsPreparingAttachment(false);
    setPublishProgress("");
    setEditingId("");
    setModifyConfirmation("");
  }

  function clearAttachment() {
    attachmentReadIdRef.current += 1;
    setAttachments([]);
    setIsPreparingAttachment(false);
  }

  function removeAttachment(index: number) {
    setAttachments((currentAttachments) => currentAttachments.filter((_, itemIndex) => itemIndex !== index));
  }

  async function readAttachments(fileList?: FileList | null) {
    const readId = attachmentReadIdRef.current + 1;
    attachmentReadIdRef.current = readId;
    setFeedback("");
    if (!valvesUploadsEnabled) {
      setFeedback("Les nouvelles pièces jointes sont temporairement suspendues pour maîtriser les coûts de stockage.");
      return;
    }
    const files = Array.from(fileList ?? []);
    if (files.length === 0) {
      setIsPreparingAttachment(false);
      return;
    }
    setIsPreparingAttachment(true);
    try {
      const preparedAttachments = await prepareValveAttachments(files);
      if (attachmentReadIdRef.current !== readId) return;
      setAttachments((currentAttachments) => {
        const nextAttachments = [...currentAttachments];
        for (const preparedAttachment of preparedAttachments) {
          const attachmentKey = getValveAttachmentKey(preparedAttachment);
          if (!nextAttachments.some((attachment) => getValveAttachmentKey(attachment) === attachmentKey)) {
            nextAttachments.push(preparedAttachment);
          }
        }
        const validationError = validateValveAttachmentDrafts(nextAttachments);
        if (validationError) {
          setFeedback(validationError);
          return currentAttachments;
        }
        return nextAttachments;
      });
    } catch (error) {
      if (attachmentReadIdRef.current !== readId) return;
      setFeedback(getValvePublicationErrorMessage(error, "Impossible de lire le fichier joint. Veuillez réessayer."));
    } finally {
      if (attachmentReadIdRef.current === readId) {
        setIsPreparingAttachment(false);
      }
    }
  }

  async function savePublication() {
    if (isPublishingRef.current || isPreparingAttachment) return;
    isPublishingRef.current = true;
    setIsPublishing(true);
    setFeedback("");
    let uploadedAttachmentPathsToRollback: string[] = [];
    try {
      const trimmedTitle = title.trim();
      const trimmedBody = body.trim();
      const existingPublication = yearData.valves.find((publication) => publication.id === editingId);
      if (!trimmedTitle || !trimmedBody) {
        setFeedback("Veuillez renseigner le titre et le contenu de la publication.");
        return;
      }
      if (visibility === "class" && !targetClassKey) {
        setFeedback("Veuillez sélectionner une classe précise.");
        return;
      }
      if (!buildValveVisibilityChoices(school, existingPublication?.visibility).includes(visibility)) {
        setFeedback("Cette section n’est plus active dans les paramètres de l’école.");
        return;
      }
      if (editingId && modifyConfirmation !== "MODIFIER LA PUBLICATION") {
        setFeedback("Veuillez saisir exactement MODIFIER LA PUBLICATION pour confirmer la modification.");
        return;
      }
      const now = new Date().toISOString();
      const publicationId = existingPublication?.id ?? createId("valve");
      const attachmentValidationError = validateValveAttachmentDrafts(attachments);
      if (attachmentValidationError) {
        setFeedback(attachmentValidationError);
        return;
      }
      if (!valvesUploadsEnabled && attachments.some((attachment) => attachment.dataUrl)) {
        setFeedback("Les nouvelles pièces jointes sont temporairement suspendues pour maîtriser les coûts de stockage.");
        return;
      }
      setPublishProgress("Préparation des fichiers");
      const attachmentsToUpload = attachments.filter((attachment) => attachment.dataUrl);
      const retainedAttachments: ValvePublicationAttachment[] = attachments
        .filter((attachment) => attachment.url)
        .map((attachment) => existingPublication?.attachments?.find((current) => current.url === attachment.url && current.name === attachment.name) ?? ({
            name: attachment.name,
            type: attachment.type,
            url: attachment.url ?? "",
            path: attachment.path ?? "",
            size: attachment.size,
          }));
      let uploadedAttachments: ValvePublicationAttachment[] = [];
      if (attachmentsToUpload.length > 0) {
        try {
          uploadedAttachments = await uploadValveAttachments({
            schoolId: school.id,
            schoolYearId: year.id,
            publicationId,
            attachments: attachmentsToUpload.map((attachment) => ({
              name: attachment.name,
              type: attachment.type,
              dataUrl: attachment.dataUrl ?? "",
            })),
            onProgress: (progress) => {
              setPublishProgress(`Envoi du fichier ${progress.currentFile} sur ${progress.totalFiles} - ${progress.percent} %`);
            },
          });
        } catch (error) {
          setFeedback(getValvePublicationErrorMessage(error, "Erreur Storage pendant l'envoi du fichier joint. Veuillez réessayer."));
          return;
        }
        uploadedAttachmentPathsToRollback = uploadedAttachments.map((attachment) => attachment.path);
      }
      setPublishProgress("Finalisation de la publication");
      const publicationAttachments = [...retainedAttachments, ...uploadedAttachments];
      const preserveLegacyAttachment = Boolean(existingPublication
        && !existingPublication.attachments?.length
        && (existingPublication.attachmentUrl || existingPublication.attachmentPath || existingPublication.attachmentDataUrl)
        && attachmentsToUpload.length === 0);
      const publication: ValvePublication = {
        id: publicationId,
        schoolId: school.id,
        schoolYearId: year.id,
        title: trimmedTitle,
        kind,
        visibility,
        ...(visibility === "class" ? { targetClassKey } : {}),
        // Public lu par les règles de sécurité : un parent ne lit que ce qui le concerne.
        ...computeValveAudience({ visibility, targetClassKey: visibility === "class" ? targetClassKey : undefined, schoolId: school.id, schoolYearId: year.id }, yearData.parents, yearData.students),
        body: trimmedBody,
        authorId: existingPublication?.authorId ?? user.id,
        authorName: existingPublication?.authorName ?? user.name,
        createdAt: existingPublication?.createdAt ?? now,
        ...(!preserveLegacyAttachment && publicationAttachments.length > 0 ? { attachments: publicationAttachments } : {}),
        ...(preserveLegacyAttachment ? {
          ...(existingPublication?.attachmentName ? { attachmentName: existingPublication.attachmentName } : {}),
          ...(existingPublication?.attachmentType ? { attachmentType: existingPublication.attachmentType } : {}),
          ...(existingPublication?.attachmentUrl ? { attachmentUrl: existingPublication.attachmentUrl } : {}),
          ...(existingPublication?.attachmentPath ? { attachmentPath: existingPublication.attachmentPath } : {}),
          ...(existingPublication?.attachmentDataUrl ? { attachmentDataUrl: existingPublication.attachmentDataUrl } : {}),
          ...(existingPublication?.attachmentSize !== undefined ? { attachmentSize: existingPublication.attachmentSize } : {}),
        } : {}),
        ...(existingPublication ? { updatedAt: now } : {}),
      };
      if (getApproximateValveDocumentSize(publication) > maxValveDocumentBytes) {
        if (uploadedAttachmentPathsToRollback.length > 0) {
          await deleteValveAttachments(uploadedAttachmentPathsToRollback).catch((error) => {
            console.warn("Rollback de la pièce jointe Valves indisponible.", error);
          });
        }
        setFeedback("Le fichier joint est trop volumineux pour être publié.");
        return;
      }
      try {
        const valvesPersisted = await persistFirestorePatch({ valves: [publication] }, { throwOnError: true,
          createIds: { valves: existingPublication ? [] : [publication.id] } });
        if (!valvesPersisted) {
          throw new Error("Service indisponible. Veuillez réessayer.");
        }
      } catch (error) {
        if (uploadedAttachmentPathsToRollback.length > 0) {
          await deleteValveAttachments(uploadedAttachmentPathsToRollback).catch((deleteError) => {
            console.warn("Rollback de la pièce jointe Valves indisponible.", deleteError);
          });
        }
        setFeedback(getValvePublicationErrorMessage(error, "Erreur pendant l'enregistrement de la publication. Veuillez réessayer."));
        return;
      }
      const valveNotifications: AppNotification[] = existingPublication
        ? []
        : [
            ...getValvePublicationParents(publication, yearData.parents, yearData.students).map((parent) => ({
              id: createId("notif"),
              schoolId: school.id,
              schoolYearId: year.id,
              recipientRole: "parent" as const,
              parentId: parent.id,
              type: "valve" as const,
              module: "announcements" as const,
              event: "announcement_published" as const,
              announcementId: publication.id,
              audienceRoles: ["parent" as const],
              audienceParentIds: [parent.id],
              audienceSchoolWide: false,
              title: "Nouvelle publication Valves",
              body: trimmedTitle,
              createdAt: now,
              read: false,
            })),
            {
              id: createId("notif"),
              schoolId: school.id,
              schoolYearId: year.id,
              recipientRole: "school",
              schoolRecipient: "cashier",
              type: "valve",
              module: "announcements",
              event: "announcement_published",
              announcementId: publication.id,
              audienceRoles: ["cashier"],
              audienceParentIds: [],
              audienceSchoolWide: false,
              title: "Nouvelle publication Valves",
              body: trimmedTitle,
              createdAt: now,
              read: false,
            },
          ];
      const auditLog = createAuditLog(user, school.id, year.id, editingId ? "Modification valves" : "Publication valves", trimmedTitle, createId);
      try {
        const sideEffectsPersisted = await persistFirestorePatch({
          notifications: valveNotifications,
          auditLogs: [auditLog],
        }, { throwOnError: true, createIds: { notifications: valveNotifications.map((item) => item.id), auditLogs: [auditLog.id] } });
        if (!sideEffectsPersisted) {
          throw new Error("Service indisponible. Veuillez réessayer.");
        }
      } catch (error) {
        if (existingPublication) {
          await persistFirestorePatch({ valves: [existingPublication] }, { throwOnError: true }).catch((rollbackError) => {
            console.warn("Rollback de la publication Valves indisponible.", rollbackError);
          });
        } else if (db) {
          await deleteDoc(doc(db, "valves", publication.id)).catch((rollbackError) => {
            console.warn("Rollback de la publication Valves indisponible.", rollbackError);
          });
        }
        if (uploadedAttachmentPathsToRollback.length > 0) {
          await deleteValveAttachments(uploadedAttachmentPathsToRollback).catch((deleteError) => {
            console.warn("Rollback de la pièce jointe Valves indisponible.", deleteError);
          });
        }
        setFeedback(getValvePublicationErrorMessage(error, "Erreur pendant l'enregistrement des notifications Valves. Veuillez réessayer."));
        return;
      }
      const nextAttachmentPaths = new Set(publicationAttachments.map((attachment) => attachment.path));
      const oldAttachmentPathsToDelete = [
        ...(existingPublication?.attachments?.map((attachment) => attachment.path) ?? []),
        existingPublication?.attachmentPath,
      ].filter((attachmentPath): attachmentPath is string => typeof attachmentPath === "string" && !nextAttachmentPaths.has(attachmentPath));
      if (oldAttachmentPathsToDelete.length > 0) {
        void deleteValveAttachments(oldAttachmentPathsToDelete).catch((error) => {
          console.warn("Suppression de l'ancienne pièce jointe Valves indisponible.", error);
        });
      }
      const nextValves = editingId ? data.valves.map((item) => (item.id === editingId ? publication : item)) : [publication, ...data.valves];
      updateData(
        {
          valves: nextValves,
          notifications: valveNotifications.length > 0 ? [...valveNotifications, ...data.notifications] : data.notifications,
          auditLogs: [auditLog, ...data.auditLogs],
        },
        { persist: false },
      );
      resetForm();
      setFeedback(editingId ? "Publication modifiée avec succès." : "Publication ajoutée avec succès.");
    } finally {
      isPublishingRef.current = false;
      setIsPublishing(false);
      setPublishProgress("");
    }
  }

  /** Recalcule le public d'une publication (familles inscrites ou enfants changés de classe depuis). */
  async function refreshPublicationAudience(publication: ValvePublication) {
    if (refreshingAudienceId) return;
    setRefreshingAudienceId(publication.id);
    setFeedback("");
    try {
      const audience = computeValveAudience(publication, yearData.parents, yearData.students);
      const unchanged = publication.audienceAll === audience.audienceAll
        && JSON.stringify(publication.audienceParentIds ?? null) === JSON.stringify(audience.audienceParentIds);
      if (unchanged) {
        setFeedback("Le public de cette publication est déjà à jour.");
        return;
      }
      const persisted = await persistFirestorePatch({ valves: [{ ...publication, ...audience, updatedAt: new Date().toISOString() }] }, { throwOnError: true });
      if (!persisted) throw new Error("Service indisponible. Veuillez réessayer.");
      updateData({ valves: data.valves.map((item) => (item.id === publication.id ? { ...item, ...audience } : item)) }, { persist: false });
      setFeedback(audience.audienceAll ? "Public mis à jour : tous les parents." : `Public mis à jour : ${countLabel(audience.audienceParentIds.length, "famille")}.`);
    } catch (error) {
      setFeedback(getValvePublicationErrorMessage(error, "Mise à jour du public impossible. Veuillez réessayer."));
    } finally {
      setRefreshingAudienceId("");
    }
  }

  function editPublication(publication: ValvePublication) {
    setEditingId(publication.id);
    setTitle(publication.title);
    setKind(publication.kind);
    setVisibility(normalizeValveVisibility(publication.visibility));
    setTargetClassKey(publication.targetClassKey ?? "");
    setBody(publication.body);
    setAttachments(getPublicationAttachmentDrafts(publication));
    setModifyConfirmation("");
    setFeedback("");
  }

  function openDeletePublication(publication: ValvePublication) {
    setDeleteTarget(publication);
    setDeleteConfirmation("");
    setFeedback("");
  }

  function closeDeletePublication() {
    setDeleteTarget(null);
    setDeleteConfirmation("");
  }

  async function confirmDeletePublication() {
    if (!deleteTarget || deleteConfirmation !== "SUPPRIMER LA PUBLICATION") return;
    const publication = deleteTarget;
    if (!db) {
      setFeedback("Suppression impossible : base de données indisponible.");
      return;
    }
    try {
      await deleteDoc(doc(db, "valves", publication.id));
      const attachmentPaths = [
        ...(publication.attachments?.map((attachment) => attachment.path) ?? []),
        publication.attachmentPath,
      ];
      await deleteValveAttachments(attachmentPaths);
    } catch (error) {
      console.warn("Suppression de la publication Valves impossible.", error);
      setFeedback("Suppression impossible. Veuillez réessayer.");
      return;
    }
    updateData({
      valves: data.valves.filter((item) => item.id !== publication.id),
      auditLogs: [createAuditLog(user, school.id, year.id, "Suppression valves", publication.title, createId), ...data.auditLogs],
    });
    if (editingId === publication.id) resetForm();
    closeDeletePublication();
  }

  const publishDisabled = isPublishing || isPreparingAttachment || (Boolean(editingId) && modifyConfirmation !== "MODIFIER LA PUBLICATION");

  return (
    <div className="grid min-w-0 gap-4">
      {canManage && (
        <>
        {isPublishing && <StatusLoading label="Publication en cours, veuillez patienter…" className="text-sm text-slate-600" />}
        <fieldset disabled={isPublishing} aria-busy={isPublishing} data-form-grid="single" className={`grid min-w-0 gap-3 rounded border border-slate-100 bg-slate-50 p-3 transition ${isPublishing ? "pointer-events-none opacity-60 blur-[1px]" : ""}`}>
          <p className="text-sm font-bold text-ink">{editingId ? "Modifier la publication" : "Ajouter une publication"}</p>
          {feedback && <p className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{feedback}</p>}
          <Field label="Titre" value={title} onChange={setTitle} />
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
            Type
            <select value={kind} onChange={(event) => setKind(event.target.value as ValvePublicationKind)} className="input">
              {(Object.keys(valveKindLabels) as ValvePublicationKind[]).map((item) => (
                <option key={item} value={item}>{valveKindLabels[item]}</option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
            Visibilité
            <select
              value={visibility}
              onChange={(event) => {
                const nextVisibility = event.target.value as ValveVisibility;
                setVisibility(nextVisibility);
                if (nextVisibility !== "class") setTargetClassKey("");
              }}
              className="input"
            >
              {valveVisibilityChoices.map((item) => (
                <option key={item} value={item}>{valveVisibilityLabels[item]}</option>
              ))}
            </select>
          </label>
          {visibility === "class" && (
            <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
              Classe précise
              <select value={targetClassKey} onChange={(event) => setTargetClassKey(event.target.value)} className="input">
                <option value="">Sélectionner une classe</option>
                {valveClassChoices.map((choice) => (
                  <option key={choice.value} value={choice.value}>{choice.label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
            Contenu
            <textarea value={body} onChange={(event) => setBody(event.target.value)} className="input min-h-28" placeholder="Rédigez la publication" />
          </label>
          <div className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
            <span>Fichiers joints</span>
            <FileChooserButton
              aria-label="Fichiers joints"
              buttonLabel="Choisir des fichiers"
              showChosen={false}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                void readAttachments(event.target.files);
                event.target.value = "";
              }}
              accept={VALVE_ATTACHMENT_ACCEPT}
              multiple
              disabled={isPublishing || isPreparingAttachment || !valvesUploadsEnabled}
            />
          </div>
          {!valvesUploadsEnabled && (
            <Notice tone="wait">
              Les nouvelles pièces jointes sont temporairement suspendues pour maîtriser les coûts de stockage.
            </Notice>
          )}
          {isPreparingAttachment && <StatusLoading label="Préparation du fichier…" className="text-sm font-semibold text-slate-600" />}
          {publishProgress && <p className="text-sm font-semibold text-slate-600">{publishProgress}</p>}
          <AttachmentsList attachments={attachments} onRemove={isPublishing || isPreparingAttachment ? undefined : removeAttachment} />
          {attachments.length > 0 && (
            <button onClick={clearAttachment} type="button" className="w-fit rounded bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50" disabled={isPublishing || isPreparingAttachment}>
              Tout retirer
            </button>
          )}
          {editingId && (
            <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
              Phrase de confirmation
              <input
                value={modifyConfirmation}
                onChange={(event) => setModifyConfirmation(event.target.value)}
                className="input"
                placeholder="MODIFIER LA PUBLICATION"
              />
              {modifyConfirmation && modifyConfirmation !== "MODIFIER LA PUBLICATION" && (
                <span className="text-xs font-semibold text-red-600">Phrase incorrecte. Veuillez saisir exactement : MODIFIER LA PUBLICATION</span>
              )}
            </label>
          )}
          <ButtonBar className="flex flex-wrap gap-2">
            <button onClick={savePublication} type="button" className="primary-button w-full justify-center disabled:opacity-50" disabled={publishDisabled}>
              <Upload className="h-4 w-4" />
              <ButtonLoading busy={isPublishing || isPreparingAttachment} label={isPublishing ? "Publication de l'avis…" : "Préparation du fichier…"} shortLabel={isPublishing ? "Publication…" : "Préparation…"}>{editingId ? "Enregistrer" : "Publier"}</ButtonLoading>
            </button>
            {editingId && <button onClick={resetForm} type="button" className="secondary-button" disabled={isPublishing}>Annuler</button>}
          </ButtonBar>
        </fieldset>
        </>
      )}

      <div className="space-y-3">
        {visiblePublications.length === 0 && <p className="rounded border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">Aucune publication disponible.</p>}
        {visiblePublications.map((publication) => (
          <article key={publication.id} className="min-w-0 rounded border border-slate-200 bg-white p-3 shadow-sm">
            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words font-bold text-ink">{publication.title}</h3>
                  <span className="rounded bg-blue-50 px-2 py-1 text-[10px] font-bold uppercase text-blue-700">{valveKindLabels[publication.kind]}</span>
                  {canManage && (
                    <span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase text-slate-500">
                      {publication.visibility === "class" && publication.targetClassKey
                        ? `${valveVisibilityLabels[publication.visibility]} · ${formatValveClassChoiceLabel(publication.targetClassKey)}`
                        : valveVisibilityLabels[normalizeValveVisibility(publication.visibility as ValvePublication["visibility"] | "parents" | "all" | "staff")]}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">{publication.authorName} · {formatDateAtHour(publication.createdAt)}</p>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{publication.body}</p>
                <div className="mt-3">
                  <AttachmentsList attachments={getPublicationDownloadAttachments(publication)} onView={setSelectedAttachment} />
                </div>
              </div>
              {canManage && (
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button onClick={() => void refreshPublicationAudience(publication)} type="button" className="rounded bg-slate-100 p-2 text-slate-700 disabled:opacity-50" title="Mettre à jour le public" aria-label="Mettre à jour le public" disabled={Boolean(refreshingAudienceId)}>
                    <ButtonLoading busy={refreshingAudienceId === publication.id} label="Mise à jour du public de l'avis…" shortLabel="Mise à jour…"><Users className="h-4 w-4" /></ButtonLoading>
                  </button>
                  <button onClick={() => editPublication(publication)} type="button" className="rounded bg-slate-100 p-2 text-slate-700" title="Modifier">
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button onClick={() => openDeletePublication(publication)} type="button" className="rounded bg-red-50 p-2 text-red-700" title="Supprimer">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>

      {deleteTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="valve-delete-title">
          <div className="w-full max-w-md rounded bg-white p-5 shadow-xl">
            <div className="grid gap-4">
              <div>
                <h2 id="valve-delete-title" className="break-words text-lg font-bold text-ink">Supprimer la publication</h2>
                <p className="mt-2 break-words text-sm text-slate-600">
                  Cette action supprimera la publication {deleteTarget.title}. Pour confirmer, saisissez exactement : SUPPRIMER LA PUBLICATION
                </p>
              </div>
              <label className="grid gap-1 text-sm font-medium text-slate-700">
                Phrase de confirmation
                <input
                  value={deleteConfirmation}
                  onChange={(event) => setDeleteConfirmation(event.target.value)}
                  className="input"
                  placeholder="SUPPRIMER LA PUBLICATION"
                />
              </label>
              {deleteConfirmation && deleteConfirmation !== "SUPPRIMER LA PUBLICATION" && (
                <Notice tone="error">
                  Phrase incorrecte. Veuillez saisir exactement : SUPPRIMER LA PUBLICATION
                </Notice>
              )}
              <ButtonBar className="flex flex-wrap justify-end gap-2">
                <button onClick={askCloseDelete} type="button" className="secondary-button">Annuler</button>
                <button
                  onClick={confirmDeletePublication}
                  type="button"
                  className="rounded bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                  disabled={deleteConfirmation !== "SUPPRIMER LA PUBLICATION"}
                >
                  Supprimer
                </button>
              </ButtonBar>
            </div>
          </div>
        </div>
      )}
      <AttachmentViewer attachment={selectedAttachment} onClose={() => setSelectedAttachment(null)} />
    </div>
  );
}
