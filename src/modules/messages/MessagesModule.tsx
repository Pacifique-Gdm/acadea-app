import { countLabel } from "../../utils/plural";
import { isAdvisorRole } from "../../utils/advisorRoles";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, MessageSquare, Search, X } from "lucide-react";
import { FormPanel } from "../../components/ui";
import { db } from "../../firebase";
import { persistMessageWithConversation } from "../../services/conversations";
import { canUseFirestoreData } from "../../services/firestoreData";
import { sendSchoolMessage } from "../../services/schoolMessaging";
import { deletePendingMessageAttachments, uploadPendingMessageAttachments } from "../../services/messageStorage";
import { nextMessageThreadId } from "../../utils/messageThreads";
import { schoolSectionLabels, schoolSectionOrder } from "../../utils/schoolConfig";
import { getClassSection } from "../../utils/studentClasses";
import { studentClassLabel } from "../../utils/studentClassLabel";
import { useSchoolClasses } from "../../hooks/useSchoolClasses";
import type { AppData, AppNotification, AppUser, Message, ParentProfile, School, SchoolClass, SchoolSection, SchoolYear, Student } from "../../types";
import {
  recipientCountLabel,
  resolveAdministrativeRecipientIds,
  schoolCategoryQuestion,
  schoolMessageRecipientCategories,
  SEND_TO_LABEL,
  schoolMessageRecipientsForCategory,
  type AdministrativeRecipientMode,
  type RecipientDirectoryKind,
  type SchoolMessageRecipientCategory,
} from "./administrativeRecipientSelection";
import { AdministrativeRecipientSelector } from "./AdministrativeRecipientSelector";
import { formatMessageAttachmentSize, MAX_MESSAGE_ATTACHMENTS_TOTAL_SIZE, MESSAGE_ATTACHMENT_ACCEPT, validateMessageAttachments } from "../../utils/messageAttachments";
import { useSchoolMessageRecipients, useSchoolStaffChangeSignal } from "../../hooks/useSchoolMessageRecipients";
import { userFacingError } from "../../utils/userFacingError";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { Matricule } from "../../components/ui/Matricule";

/** Écran Message d'une année archivée : pourquoi il n'y a pas de formulaire, et quoi faire. */
export const ARCHIVED_YEAR_MESSAGE_NOTICE = "Vous consultez une année scolaire archivée en lecture seule : aucun message ne peut être envoyé. Revenez à l'année active pour écrire un message.";

type MessagesYearData = {
  parents: ParentProfile[];
  students: Student[];
  messages: Message[];
};

type MessagesModuleProps = {
  user: AppUser;
  data: AppData;
  yearData: MessagesYearData;
  school: School;
  year: SchoolYear;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  createId: (prefix: string) => string;
  canAttachFiles?: boolean;
};

export function MessagesModule({
  user,
  data,
  yearData,
  school,
  year,
  updateData,
  createId,
  canAttachFiles = false,
}: MessagesModuleProps) {
  const [recipientParentId, setRecipientParentId] = useState<string>("");
  // Lots 10 et 11 : un conseiller n'écrit jamais aux parents ; il commence par « Administratifs ».
  const [recipientCategory, setRecipientCategory] = useState<SchoolMessageRecipientCategory>(isAdvisorRole(user.role) ? "administrative" : "parents");
  const [adminRecipientMode, setAdminRecipientMode] = useState<"all" | "parents" | "sections" | "classes">("all");
  const [selectedAdminParentIds, setSelectedAdminParentIds] = useState<string[]>([]);
  const [selectedAdminSection, setSelectedAdminSection] = useState<SchoolSection | "">("");
  const [selectedAdminClass, setSelectedAdminClass] = useState<SchoolClass | "">("");
  const [selectedDisciplineParentIds, setSelectedDisciplineParentIds] = useState<string[]>([]);
  const [selectedDirectorParentIds, setSelectedDirectorParentIds] = useState<string[]>([]);
  const schoolClasses = useSchoolClasses(school.id, year.id);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [messageFeedback, setMessageFeedback] = useState("");
  const [selectedAdministrativeIds, setSelectedAdministrativeIds] = useState<string[]>([]);
  const [administrativeRecipientMode, setAdministrativeRecipientMode] = useState<AdministrativeRecipientMode>("all");
  const [administrativeSearch, setAdministrativeSearch] = useState("");
  const [isSendingAdministrative, setIsSendingAdministrative] = useState(false);
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);
  const [teacherRecipientMode, setTeacherRecipientMode] = useState<AdministrativeRecipientMode>("all");
  const [teacherSearch, setTeacherSearch] = useState("");
  const [messageFiles, setMessageFiles] = useState<File[]>([]);
  const messageRequestKey = useRef(crypto.randomUUID());
  const canSend = user.role !== "parent" && year.status !== "archived";
  const isSchoolAdmin = user.role === "school_admin";
  const isCashier = user.role === "cashier";
  const isDisciplineDirector = user.role === "discipline_director";
  const isStudyDirector = user.role === "study_director";
  const isSecretary = user.role === "secretary";
  const disciplineMessageSubjects = ["Avertissement disciplinaire", "Convocation", "Décision disciplinaire", "Notification de fin de sanction"];
  const { recipients: secureDirectory, loading: isLoadingAdministrativeRecipients, error: administrativeLoadError, retry: retryAdministrativeRecipients, hasCoordination } = useSchoolMessageRecipients(user, school, year.id);
  // Petit lot « Message » : un vrai changement du personnel déjà chargé (nouveau membre…) relit la liste gardée.
  useSchoolStaffChangeSignal(user, school.id, year.id, data.users);
  const recipientCategories = useMemo(() => schoolMessageRecipientCategories(secureDirectory, isSchoolAdmin, hasCoordination, !isLoadingAdministrativeRecipients)
    .filter(({ value }) => !isAdvisorRole(user.role) || value !== "parents"),
    [isSchoolAdmin, secureDirectory, hasCoordination, isLoadingAdministrativeRecipients, user.role]);
  const administrativeRecipients = useMemo(() => schoolMessageRecipientsForCategory(secureDirectory, "administrative", isSchoolAdmin), [isSchoolAdmin, secureDirectory]);
  const coordinationRecipients = useMemo(() => schoolMessageRecipientsForCategory(secureDirectory, "coordination", isSchoolAdmin), [isSchoolAdmin, secureDirectory]);
  const subCoordinationRecipients = useMemo(() => schoolMessageRecipientsForCategory(secureDirectory, "subCoordination", isSchoolAdmin), [isSchoolAdmin, secureDirectory]);
  const sameSchoolParents = yearData.parents.filter((parent) => parent.schoolId === school.id);
  const sameSchoolStudents = yearData.students.filter((student) => student.schoolId === school.id);
  const adminSectionChoices = Array.from(new Set(sameSchoolStudents.map((student) => getClassSection(student.className)))).sort(
    (first, second) => schoolSectionOrder.indexOf(first) - schoolSectionOrder.indexOf(second),
  );
  const adminClassChoices = Array.from(new Set(sameSchoolStudents.map((student) => student.className))).sort((first, second) => first.localeCompare(second, "fr"));
  const recipientCandidates = sameSchoolParents.map((parent) => ({
    parent,
    children: sameSchoolStudents.filter((student) => student.parentId === parent.id || parent.studentIds.includes(student.id)),
  }));
  const disciplineRecipientCandidates = recipientCandidates.filter(({ children }) => children.length > 0);
  const currentYearParentCandidates = recipientCandidates.filter(({ children }) => children.length > 0);
  const recipientResults = recipientCandidates.filter(({ parent, children }) => {
      const search = recipientSearch.trim().toLowerCase();
      if (!search) return false;
      const studentText = children.map((student) => `${student.nom} ${student.postnom} ${student.prenom} ${student.matricule} ${studentClassLabel(student)}`).join(" ");
      return `${parent.fullName} ${parent.phone} ${parent.email} ${parent.address} ${studentText}`.toLowerCase().includes(search);
    });
  const currentYearRecipientResults = recipientResults.filter(({ parent }) =>
    currentYearParentCandidates.some((candidate) => candidate.parent.id === parent.id),
  );
  const disciplineRecipientResults = disciplineRecipientCandidates.filter(({ parent, children }) => {
      const search = recipientSearch.trim().toLowerCase();
      if (!search) return false;
      const studentText = children.map((student) => `${student.nom} ${student.postnom} ${student.prenom} ${student.matricule}`).join(" ");
      return `${parent.fullName} ${studentText}`.toLowerCase().includes(search);
    });
  const hasRecipientSearch = recipientSearch.trim().length > 0;
  const selectedParent = yearData.parents.find((parent) => parent.id === recipientParentId);
  const selectedAdminParents = sameSchoolParents.filter((parent) => selectedAdminParentIds.includes(parent.id));
  const selectedDisciplineParents = yearData.parents.filter((parent) => selectedDisciplineParentIds.includes(parent.id));
  const teacherRecipients = secureDirectory.filter((recipient) => recipient.role === "teacher");
  const activeAdministrativeRecipients = useMemo(() => recipientCategory === "coordination"
    ? coordinationRecipients
    : recipientCategory === "subCoordination"
      ? subCoordinationRecipients
      : administrativeRecipients, [administrativeRecipients, coordinationRecipients, recipientCategory, subCoordinationRecipients]);
  const activeAdministrativeKind: RecipientDirectoryKind = recipientCategory === "coordination" || recipientCategory === "subCoordination"
    ? recipientCategory
    : "administrative";
  const resolvedAdministrativeIds = resolveAdministrativeRecipientIds(administrativeRecipientMode, activeAdministrativeRecipients, selectedAdministrativeIds);
  const resolvedTeacherIds = resolveAdministrativeRecipientIds(teacherRecipientMode, teacherRecipients, selectedTeacherIds);
  const secureParentRecipientIds = new Set(secureDirectory.filter((recipient) => recipient.role === "parent").map((recipient) => recipient.uid));
  const directorParentRecipients = secureDirectory.filter((recipient) => recipient.role === "parent");
  const directorParentResults = directorParentRecipients.filter((recipient) => recipientSearch.trim()
    && recipient.name.toLocaleLowerCase("fr").includes(recipientSearch.trim().toLocaleLowerCase("fr")));
  const messageFilesTotalBytes = messageFiles.reduce((total, file) => total + file.size, 0);
  useEffect(() => {
    const availableIds = new Set(activeAdministrativeRecipients.map((recipient) => recipient.uid));
    setSelectedAdministrativeIds((current) => current.filter((id) => availableIds.has(id)));
  }, [activeAdministrativeRecipients]);

  const isRecipientCategoryAvailable = recipientCategories.some(({ value }) => value === recipientCategory);
  useEffect(() => {
    if (!isRecipientCategoryAvailable) setRecipientCategory("parents");
  }, [isRecipientCategoryAvailable]);

  async function sendToSecureRecipients() {
    if (isSendingAdministrative || !resolvedSecureRecipientIds.length || !subject.trim() || !body.trim()) return;
    const attachmentError = validateMessageAttachments(messageFiles);
    if (attachmentError) { setMessageFeedback(attachmentError); return; }
    setIsSendingAdministrative(true);
    setMessageFeedback("");
    const draftId = crypto.randomUUID();
    let uploaded: Awaited<ReturnType<typeof uploadPendingMessageAttachments>> = [];
    try {
      if (canAttachFiles && messageFiles.length) uploaded = await uploadPendingMessageAttachments({ schoolId: school.id, schoolYearId: year.id, senderId: user.id, draftId, files: messageFiles });
      const recipientBatches = (isCashier || isDisciplineDirector || isStudyDirector) && recipientCategory === "parents"
        ? Array.from({ length: Math.ceil(resolvedSecureRecipientIds.length / 50) }, (_, index) => resolvedSecureRecipientIds.slice(index * 50, (index + 1) * 50))
        : [resolvedSecureRecipientIds];
      const sentMessages: Message[] = [];
      const failedBatches: number[] = [];
      for (const [index, recipientIds] of recipientBatches.entries()) {
        const selectedRecipients = secureDirectory.filter((recipient) => recipientIds.includes(recipient.uid));
        const recipientRoles = [...new Set(selectedRecipients.map((recipient) => recipient.role))];
        try {
          const message = await sendSchoolMessage({
            schoolYearId: year.id,
            recipientRoles,
            recipientIds,
            subject: subject.trim(),
            body: body.trim(),
            draftId,
            attachments: uploaded,
            idempotencyKey: recipientBatches.length === 1 ? messageRequestKey.current : `${messageRequestKey.current}:parents:${index + 1}:${recipientBatches.length}`,
          });
          sentMessages.push(message);
        } catch {
          failedBatches.push(index);
        }
      }
      if (sentMessages.length) {
        const sentIds = new Set(sentMessages.map((message) => message.id));
        updateData({ messages: [...sentMessages, ...data.messages.filter((item) => !sentIds.has(item.id))] }, { persist: false });
      }
      if (failedBatches.length) {
        setMessageFeedback(`${countLabel(sentMessages.length, "lot envoyé", "lots envoyés")}, ${countLabel(failedBatches.length, "échec")}. Vous pouvez réessayer.`);
        return;
      }
      setSelectedAdministrativeIds([]);
      setSelectedTeacherIds([]);
      setSelectedAdminParentIds([]);
      setSelectedDirectorParentIds([]);
      setRecipientSearch("");
      setSubject("");
      setBody("");
      setMessageFiles([]);
      messageRequestKey.current = crypto.randomUUID();
      setMessageFeedback("Message envoyé avec succès.");
    } catch (error) {
      await deletePendingMessageAttachments(uploaded);
      console.error("Envoi aux administratifs impossible.", error);
      setMessageFeedback(userFacingError(error, "Message non envoyé. Veuillez réessayer."));
    } finally {
      setIsSendingAdministrative(false);
    }
  }

  function uniqueParents(parents: ParentProfile[]) {
    return Array.from(new Map(parents.filter((parent) => parent.schoolId === school.id).map((parent) => [parent.id, parent])).values());
  }

  function parentForStudent(student: Student) {
    const directParent = student.parentId ? sameSchoolParents.find((parent) => parent.id === student.parentId) : undefined;
    return directParent ?? sameSchoolParents.find((parent) => parent.studentIds.includes(student.id));
  }

  function resolveParentsForStudents(students: Student[]) {
    return uniqueParents(students.map(parentForStudent).filter((parent): parent is ParentProfile => Boolean(parent)));
  }

  function resolveAdminRecipientParents() {
    if (adminRecipientMode === "all") return uniqueParents(sameSchoolParents);
    if (adminRecipientMode === "parents") return uniqueParents(selectedAdminParents);
    if (adminRecipientMode === "sections") {
      if (!selectedAdminSection) return [];
      return resolveParentsForStudents(sameSchoolStudents.filter((student) => getClassSection(student.className) === selectedAdminSection));
    }
    if (!selectedAdminClass) return [];
    return resolveParentsForStudents(sameSchoolStudents.filter((student) => student.className === selectedAdminClass));
  }

  const adminResolvedParents = isSchoolAdmin || isSecretary ? resolveAdminRecipientParents() : [];
  const cashierResolvedParents = isCashier
    ? uniqueParents((adminRecipientMode === "all" ? currentYearParentCandidates.map(({ parent }) => parent) : selectedAdminParents)
      .filter((parent) => currentYearParentCandidates.some((candidate) => candidate.parent.id === parent.id)))
    : [];
  const secureResolvedParents = isCashier ? cashierResolvedParents : adminResolvedParents;
  const resolvedSecureParentIds = secureResolvedParents
    .map((parent) => [parent.userId, parent.id].find((candidate) => candidate && secureParentRecipientIds.has(candidate)))
    .filter((recipientId): recipientId is string => Boolean(recipientId));
  const resolvedDirectorParentIds = adminRecipientMode === "all"
    ? directorParentRecipients.map((recipient) => recipient.uid)
    : selectedDirectorParentIds.filter((id) => secureParentRecipientIds.has(id));
  const resolvedSecureRecipientIds = (isSecretary || isCashier) && recipientCategory === "parents"
    ? [...new Set(resolvedSecureParentIds)]
    : (isDisciplineDirector || isStudyDirector) && recipientCategory === "parents"
      ? [...new Set(resolvedDirectorParentIds)]
    : recipientCategory === "teachers" ? resolvedTeacherIds : resolvedAdministrativeIds;
  const isSecureDirectoryCategory = recipientCategory === "administrative"
    || recipientCategory === "teachers"
    || recipientCategory === "coordination"
    || recipientCategory === "subCoordination";

  useEffect(() => {
    if (!messageFeedback) return undefined;
    const timer = window.setTimeout(() => setMessageFeedback(""), 4000);
    return () => window.clearTimeout(timer);
  }, [messageFeedback]);

  function toggleDisciplineParent(parentId: string) {
    setSelectedDisciplineParentIds((current) =>
      current.includes(parentId) ? current.filter((id) => id !== parentId) : [...current, parentId],
    );
  }

  function removeDisciplineParent(parentId: string) {
    setSelectedDisciplineParentIds((current) => current.filter((id) => id !== parentId));
  }

  function toggleDirectorParent(recipientId: string) {
    setSelectedDirectorParentIds((current) => current.includes(recipientId) ? current.filter((id) => id !== recipientId) : [...current, recipientId]);
  }

  function changeAdminRecipientMode(mode: "all" | "parents" | "sections" | "classes") {
    setAdminRecipientMode(mode);
    setRecipientSearch("");
    setSelectedAdminParentIds([]);
    setSelectedDirectorParentIds([]);
    setSelectedAdminSection("");
    setSelectedAdminClass("");
  }

  function toggleAdminParent(parentId: string) {
    setSelectedAdminParentIds((current) =>
      current.includes(parentId) ? current.filter((id) => id !== parentId) : [...current, parentId],
    );
  }

  function removeAdminParent(parentId: string) {
    setSelectedAdminParentIds((current) => current.filter((id) => id !== parentId));
  }

  async function sendMessage() {
    setMessageFeedback("");
    if (isSecureDirectoryCategory) {
      await sendToSecureRecipients();
      return;
    }
    if (isSecretary || isCashier) {
      await sendToSecureRecipients();
      return;
    }
    if ((isDisciplineDirector || isStudyDirector) && recipientCategory === "parents") {
      await sendToSecureRecipients();
      return;
    }
    if ((isSchoolAdmin || isSecretary) && adminRecipientMode === "parents" && selectedAdminParentIds.length === 0) {
      setMessageFeedback("Message non envoyé. Aucun parent sélectionné.");
      return;
    }
    if ((isSchoolAdmin || isSecretary) && adminRecipientMode === "sections" && !selectedAdminSection) {
      setMessageFeedback("Message non envoyé. Aucune section sélectionnée.");
      return;
    }
    if ((isSchoolAdmin || isSecretary) && adminRecipientMode === "classes" && !selectedAdminClass) {
      setMessageFeedback("Message non envoyé. Aucune classe sélectionnée.");
      return;
    }
    const recipientParents = isSchoolAdmin
      ? adminResolvedParents
      : isDisciplineDirector
      ? selectedDisciplineParents
      : yearData.parents.filter((parent) => parent.id === recipientParentId && parent.schoolId === school.id);
    if (recipientParents.length === 0) {
      setMessageFeedback("Aucun parent destinataire n'a été trouvé pour cette sélection.");
      return;
    }
    const createdAt = new Date().toISOString();
    const schoolRecipient = user.role === "school_admin" ? "admin" : user.role === "cashier" ? "cashier" : user.role === "discipline_director" ? "discipline" : undefined;
    const visibleSchoolRecipients =
      user.role === "school_admin"
        ? ["admin", "both"]
        : user.role === "cashier"
          ? ["cashier", "both"]
          : user.role === "discipline_director"
            ? ["discipline"]
            : [];
    const threadMessages = schoolRecipient
      ? yearData.messages.filter((message) => !message.schoolRecipient || visibleSchoolRecipients.includes(message.schoolRecipient))
      : yearData.messages;
    const messages: Message[] = recipientParents.map((parent) => {
      const threadId = nextMessageThreadId(threadMessages, user.id, parent.id, parent.id, undefined, createId) ?? createId("thread");
      const existingThreadRecipient = threadMessages.find(
        (message) =>
          message.threadId === threadId &&
          message.threadParentId === parent.id &&
          message.schoolRecipient &&
          visibleSchoolRecipients.includes(message.schoolRecipient),
      )?.schoolRecipient;
      const message: Message = {
        id: createId("msg"),
        schoolId: school.id,
        schoolYearId: year.id,
        senderId: user.id,
        recipientParentId: parent.id,
        threadParentId: parent.id,
        threadId,
        subject,
        body,
        createdAt,
      };
      if (schoolRecipient) {
        message.schoolRecipient = existingThreadRecipient ?? schoolRecipient;
      }
      return message;
    });
    const notifications: AppNotification[] = messages.map((message) => ({
      id: createId("notif"),
      schoolId: school.id,
      schoolYearId: year.id,
      recipientRole: "parent",
      parentId: message.threadParentId,
      messageId: message.id,
      type: "message",
      title: user.role === "discipline_director" ? "Nouveau message discipline" : "Nouveau message de l'école",
      body: `${school.name}: ${subject}`,
      createdAt,
      read: false,
    }));
    if (canUseFirestoreData()) {
      if (!db) {
        setMessageFeedback("Message non envoyé. Veuillez réessayer.");
        return;
      }
      if (isDisciplineDirector) {
        const savedMessages: Message[] = [];
        const savedNotifications: AppNotification[] = [];
        const failedParentIds: string[] = [];
        for (const message of messages) {
          const notification = notifications.find((item) => item.messageId === message.id);
          if (!notification) continue;
          const parentName = recipientParents.find((parent) => parent.id === message.threadParentId)?.fullName;
          try {
            const savedMessage = await persistMessageWithConversation({ user, message, notification, parentName });
            savedMessages.push(savedMessage);
            savedNotifications.push(notification);
          } catch (error) {
            console.warn("Envoi du message discipline impossible pour un parent.", { parentId: message.threadParentId, error });
            if (message.threadParentId) failedParentIds.push(message.threadParentId);
          }
        }
        if (savedMessages.length > 0) {
          updateData(
            { messages: [...savedMessages, ...data.messages], notifications: [...savedNotifications, ...data.notifications] },
            { persist: false },
          );
        }
        if (failedParentIds.length === 0) {
          setSubject("");
          setBody("");
          setSelectedDisciplineParentIds([]);
          setMessageFeedback(`${countLabel(savedMessages.length, "message envoyé", "messages envoyés")}.`);
          return;
        }
        setSelectedDisciplineParentIds(failedParentIds);
        setMessageFeedback(
          savedMessages.length > 0
            ? `${countLabel(savedMessages.length, "message envoyé", "messages envoyés")}, ${countLabel(failedParentIds.length, "échec")}.`
            : "Message non envoyé. Veuillez réessayer.",
        );
        return;
      }
      try {
        const savedMessages: Message[] = [];
        for (const message of messages) {
          const notification = notifications.find((item) => item.messageId === message.id);
          if (notification) {
            const parentName = recipientParents.find((parent) => parent.id === message.threadParentId)?.fullName;
            const savedMessage = await persistMessageWithConversation({ user, message, notification, parentName });
            savedMessages.push(savedMessage);
          }
        }
        updateData(
          { messages: [...savedMessages, ...data.messages], notifications: [...notifications, ...data.notifications] },
          { persist: false },
        );
      } catch (error) {
        console.warn("Envoi du message impossible.", error);
        setMessageFeedback("Message non envoyé. Veuillez réessayer.");
        return;
      }
    } else {
      updateData({ messages: [...messages, ...data.messages], notifications: [...notifications, ...data.notifications] });
    }
    setSubject("");
    setBody("");
    if (isDisciplineDirector) {
      setSelectedDisciplineParentIds([]);
      setMessageFeedback(`${countLabel(messages.length, "message envoyé", "messages envoyés")}.`);
      return;
    }
    if (isSchoolAdmin || isSecretary) {
      setSelectedAdminParentIds([]);
      setRecipientSearch("");
    }
    setMessageFeedback("Message envoyé avec succès.");
  }

  function clearSelectedRecipient() {
    setRecipientParentId("");
    setRecipientSearch("");
  }

  return (
    <section className="grid min-w-0 gap-4" data-titre-carte>
      {/* 25/12/2026 : sur une année archivée, le formulaire est retiré ; sans cette phrase, l'écran restait vide. */}
      {!canSend && user.role !== "parent" && <Notice tone="wait" role="status" data-message-annee-archivee>{ARCHIVED_YEAR_MESSAGE_NOTICE}</Notice>}
      {canSend && (
        <FormPanel title="Envoyer un message">
          <div className="grid min-w-0 gap-2">
            <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
              {SEND_TO_LABEL}
              <select aria-label={SEND_TO_LABEL} value={recipientCategory} onChange={(event) => { setRecipientCategory(event.target.value as SchoolMessageRecipientCategory); setSubject(""); setAdministrativeRecipientMode("all"); setAdministrativeSearch(""); setTeacherRecipientMode("all"); setTeacherSearch(""); changeAdminRecipientMode("all"); setSelectedAdministrativeIds([]); setSelectedTeacherIds([]); }} className="input">
                {recipientCategories.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {recipientCategory === "administrative" || recipientCategory === "coordination" || recipientCategory === "subCoordination" ? (
              <>
              <p className="text-sm font-semibold text-slate-700">{schoolCategoryQuestion(recipientCategory)}</p>
              <AdministrativeRecipientSelector kind={activeAdministrativeKind} showLabel={false} showRecipientsWithoutSearch={isSchoolAdmin} mode={administrativeRecipientMode} onModeChange={setAdministrativeRecipientMode} search={administrativeSearch} onSearchChange={setAdministrativeSearch} recipients={activeAdministrativeRecipients} selectedIds={selectedAdministrativeIds} onSelectedIdsChange={setSelectedAdministrativeIds} isLoading={isLoadingAdministrativeRecipients} error={administrativeLoadError} onRetry={retryAdministrativeRecipients} />
              </>
            ) : recipientCategory === "teachers" ? (
              <>
              <p className="text-sm font-semibold text-slate-700">{schoolCategoryQuestion("teachers")}</p>
              <AdministrativeRecipientSelector kind="teacher" showLabel={false} mode={teacherRecipientMode} onModeChange={setTeacherRecipientMode} search={teacherSearch} onSearchChange={setTeacherSearch} recipients={teacherRecipients} selectedIds={selectedTeacherIds} onSelectedIdsChange={setSelectedTeacherIds} isLoading={isLoadingAdministrativeRecipients} error={administrativeLoadError} />
              </>
            ) : isSchoolAdmin || isSecretary || isCashier || isDisciplineDirector || isStudyDirector ? (
              <>
                <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
                  {schoolCategoryQuestion("parents")}
                  <select aria-label={schoolCategoryQuestion("parents")} value={adminRecipientMode} onChange={(event) => changeAdminRecipientMode(event.target.value as "all" | "parents" | "sections" | "classes")} className="input">
                    <option value="all">Tous les parents</option>
                    <option value="parents">Sélection parent</option>
                    {!isCashier && !isDisciplineDirector && !isStudyDirector && <option value="sections">Sections</option>}
                    {!isCashier && !isDisciplineDirector && !isStudyDirector && <option value="classes">Classes</option>}
                  </select>
                </label>
                {adminRecipientMode === "parents" && (
                  <>
                    <label className="flex min-w-0 items-center gap-2 rounded border border-slate-200 bg-white px-3 py-2">
                      <Search className="h-4 w-4 shrink-0 text-slate-400" />
                      <input
                        value={recipientSearch}
                        onChange={(event) => setRecipientSearch(event.target.value)}
                        className="min-w-0 flex-1 outline-none"
                        placeholder="Rechercher parent, téléphone ou e-mail"
                      />
                    </label>
                    {(isDisciplineDirector || isStudyDirector) ? <div className="max-h-60 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                      {directorParentResults.map((recipient) => {
                        const selected = selectedDirectorParentIds.includes(recipient.uid);
                        return <button key={recipient.uid} type="button" onClick={() => toggleDirectorParent(recipient.uid)} className={`w-full rounded border p-3 text-left text-sm transition ${selected ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-slate-50 hover:border-slate-200"}`}>
                          <p className="font-semibold text-ink">{recipient.name}</p>
                        </button>;
                      })}
                      {!hasRecipientSearch && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Saisissez le nom d'un parent.</p>}
                      {hasRecipientSearch && directorParentResults.length === 0 && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun parent trouvé.</p>}
                    </div> : <div className="max-h-60 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                      {hasRecipientSearch &&
                        (isCashier ? currentYearRecipientResults : recipientResults).map(({ parent, children }) => {
                          const selected = selectedAdminParentIds.includes(parent.id);
                          return (
                            <button
                              key={parent.id}
                              onClick={() => toggleAdminParent(parent.id)}
                              type="button"
                              className={`w-full rounded border p-3 text-left text-sm transition ${selected ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-slate-50 hover:border-slate-200"}`}
                            >
                              <p className="font-semibold text-ink">{parent.fullName}</p>
                              <p className="text-xs text-slate-500">{parent.phone || "Téléphone non renseigné"} | {parent.email || "E-mail non renseigné"}</p>
                              <p className="text-xs text-slate-500">
                                {children.length
                                  ? children.map((student, index) => <Fragment key={student.id}>{index ? " • " : ""}{student.nom} {student.prenom}{student.matricule ? <> | <Matricule value={student.matricule} /></> : ""}</Fragment>)
                                  : "Aucun enfant associé"}
                              </p>
                            </button>
                          );
                        })}
                      {!hasRecipientSearch && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Saisissez un nom, téléphone ou e-mail pour rechercher un parent.</p>}
                      {hasRecipientSearch && (isCashier ? currentYearRecipientResults : recipientResults).length === 0 && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun parent trouvé.</p>}
                    </div>}
                  </>
                )}
                {adminRecipientMode === "sections" && (
                  <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
                    Section
                    <select value={selectedAdminSection} onChange={(event) => setSelectedAdminSection(event.target.value as SchoolSection | "")} className="input">
                      <option value="">Sélectionner une section</option>
                      {adminSectionChoices.map((section) => (
                        <option key={section} value={section}>{schoolSectionLabels[section]}</option>
                      ))}
                    </select>
                  </label>
                )}
                {adminRecipientMode === "classes" && (
                  <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
                    Classe
                    <select value={selectedAdminClass} onChange={(event) => setSelectedAdminClass(event.target.value as SchoolClass | "")} className="input">
                      <option value="">Sélectionner une classe</option>
                      {adminClassChoices.map((className) => (
                        <option key={className} value={className}>{className}</option>
                      ))}
                    </select>
                  </label>
                )}
                {(isDisciplineDirector || isStudyDirector) && selectedDirectorParentIds.length > 0 ? (
                  <div className="grid gap-2 rounded bg-blue-50 p-3 text-sm font-semibold text-blue-700">
                    <p>{countLabel(selectedDirectorParentIds.length, "parent sélectionné", "parents sélectionnés")}</p>
                  </div>
                ) : selectedAdminParents.length > 0 && (
                  <div className="grid gap-2 rounded bg-blue-50 p-3 text-sm font-semibold text-blue-700">
                    <p>{countLabel(selectedAdminParents.length, "parent sélectionné", "parents sélectionnés")}</p>
                    <div className="flex flex-wrap gap-2">
                      {selectedAdminParents.map((parent) => (
                        <span key={parent.id} className="inline-flex max-w-full items-center gap-2 rounded-full bg-white px-3 py-1 text-xs text-blue-700">
                          <span className="min-w-0 truncate">{parent.fullName}</span>
                          <button
                            type="button"
                            onClick={() => removeAdminParent(parent.id)}
                            className="shrink-0 rounded-full p-0.5 transition hover:bg-blue-100"
                            aria-label={`Retirer ${parent.fullName}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <p className="rounded bg-slate-50 p-3 text-sm font-semibold text-slate-600">
                  {recipientCountLabel((isDisciplineDirector || isStudyDirector) ? resolvedDirectorParentIds.length : secureResolvedParents.length, "parent")}
                </p>
              </>
            ) : (
              <>
                <label className="flex min-w-0 items-center gap-2 rounded border border-slate-200 bg-white px-3 py-2">
                  <Search className="h-4 w-4 shrink-0 text-slate-400" />
                  <input
                    value={recipientSearch}
                    onChange={(event) => setRecipientSearch(event.target.value)}
                    className="min-w-0 flex-1 outline-none"
                    placeholder={isCashier ? "Saisissez le nom d'un parent, d'un enfant ou un matricule." : "Rechercher parent, enfant ou matricule"}
                  />
                </label>
                <div className="max-h-60 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                  {(isDisciplineDirector ? disciplineRecipientResults : hasRecipientSearch ? recipientResults : []).map(({ parent, children }) => {
                    const selected = isDisciplineDirector ? selectedDisciplineParentIds.includes(parent.id) : recipientParentId === parent.id;
                    return (
                      <button
                        key={parent.id}
                        onClick={() => (isDisciplineDirector ? toggleDisciplineParent(parent.id) : setRecipientParentId(parent.id))}
                        type="button"
                        className={`w-full rounded border p-3 text-left text-sm transition ${selected ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-slate-50 hover:border-slate-200"}`}
                      >
                        <p className="font-semibold text-ink">{parent.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {children.length
                            ? children.map((student, index) => <Fragment key={student.id}>{index ? " • " : ""}{student.nom} {student.prenom}{student.matricule ? <> | <Matricule value={student.matricule} /></> : ""} | {studentClassLabel(student, school, schoolClasses)}</Fragment>)
                            : "Aucun enfant associé"}
                        </p>
                      </button>
                    );
                  })}
                  {!hasRecipientSearch && !isDisciplineDirector && !isCashier && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Saisissez le nom d'un parent, d'un enfant ou un matricule.</p>}
                  {hasRecipientSearch && recipientResults.length === 0 && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun parent trouvé.</p>}
                </div>
              </>
            )}
            {isDisciplineDirector && selectedDisciplineParents.length > 0 && (
              <div className="grid gap-2 rounded bg-blue-50 p-3 text-sm font-semibold text-blue-700">
                <p>{countLabel(selectedDisciplineParents.length, "parent sélectionné", "parents sélectionnés")}</p>
                <div className="flex flex-wrap gap-2">
                  {selectedDisciplineParents.map((parent) => (
                    <span key={parent.id} className="inline-flex max-w-full items-center gap-2 rounded-full bg-white px-3 py-1 text-xs text-blue-700">
                      <span className="min-w-0 truncate">{parent.fullName}</span>
                      <button
                        type="button"
                        onClick={() => removeDisciplineParent(parent.id)}
                        className="shrink-0 rounded-full p-0.5 transition hover:bg-blue-100"
                        aria-label={`Retirer ${parent.fullName}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {!isSchoolAdmin && !isDisciplineDirector && selectedParent && (
              <div className="flex min-w-0 items-center justify-between gap-3 rounded bg-blue-50 p-3 text-sm font-semibold text-blue-700">
                <p className="min-w-0 truncate">Destinataire : {selectedParent.fullName}</p>
                <button
                  type="button"
                  onClick={clearSelectedRecipient}
                  className="shrink-0 rounded-full p-1 text-blue-600 transition hover:bg-blue-100 hover:text-blue-800"
                  aria-label="Retirer le destinataire"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
          {user.role === "discipline_director" && recipientCategory === "parents" ? (
            <select value={subject} onChange={(event) => setSubject(event.target.value)} className="input">
              <option value="">Choisir le type de message</option>
              {disciplineMessageSubjects.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          ) : (
            <input value={subject} onChange={(event) => setSubject(event.target.value)} className="input" placeholder="Objet" />
          )}
          <textarea value={body} onChange={(event) => setBody(event.target.value)} className="input min-h-32" placeholder="Message" />
          {canAttachFiles && <>
            <label className="secondary-button w-full cursor-pointer justify-center"><FilePlus2 className="h-4 w-4" /> Joindre des fichiers<input className="sr-only" type="file" multiple accept={MESSAGE_ATTACHMENT_ACCEPT} onChange={(event) => { const nextFiles = [...messageFiles, ...Array.from(event.target.files ?? [])]; const error = validateMessageAttachments(nextFiles); if (error) setMessageFeedback(error); else { setMessageFiles(nextFiles); setMessageFeedback(""); } event.currentTarget.value = ""; }} /></label>
            <p className={`text-xs font-semibold ${messageFilesTotalBytes > MAX_MESSAGE_ATTACHMENTS_TOTAL_SIZE ? "text-red-600" : "text-slate-500"}`}>Pièces jointes : {formatMessageAttachmentSize(messageFilesTotalBytes)} / 10 Mo</p>
            {messageFiles.map((file, index) => <div key={`${file.name}-${index}`} className="flex min-w-0 items-center justify-between gap-3 rounded bg-slate-50 px-3 py-2 text-sm"><span className="min-w-0 truncate">{file.name} · {formatMessageAttachmentSize(file.size)}</span><button type="button" className="shrink-0 rounded p-1 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600" aria-label={`Retirer ${file.name}`} onClick={() => setMessageFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}><X className="h-4 w-4" /></button></div>)}
          </>}
          {messageFeedback && (
            <Notice tone={messageFeedback === "Message envoyé avec succès." || / messages? envoyés?\.$/.test(messageFeedback) ? "info" : messageFeedback.includes("échec") ? "wait" : "error"}>
              {messageFeedback}
            </Notice>
          )}
          <button onClick={sendMessage} disabled={!subject || !body || ((isSecureDirectoryCategory || isSecretary || isCashier || ((isDisciplineDirector || isStudyDirector) && recipientCategory === "parents")) ? isSendingAdministrative || resolvedSecureRecipientIds.length === 0 : isDisciplineDirector && selectedDisciplineParentIds.length === 0)} className="primary-button disabled:opacity-50">
            <ButtonLoading busy={isSendingAdministrative} label="Envoi du message…" shortLabel="Envoi…"><MessageSquare className="h-4 w-4" /> Envoyer</ButtonLoading>
          </button>
        </FormPanel>
      )}
    </section>
  );
}
