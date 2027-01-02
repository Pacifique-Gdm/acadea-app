import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { AppData, AppNotification, AppUser, AuditLog, Message, ParentProfile, School, Student } from "../../types";
import { administrativeSenderDetails, sentMessageRecipientLabel } from "../../utils/administrativeSender";
import { MessageReplyBox } from "./MessageReplyBox";
import { MessageAttachments } from "./MessageAttachments";
import { DepartureReason } from "./DepartureReason";
import { formatDateAtHour } from "../../utils/roleLabels";
import { SenderNameAndFunction } from "./SenderNameAndFunction";
import { NotificationCard } from "./NotificationCard";
import { notificationCategory } from "./notificationCategory";
import { LoadingSkeleton } from "../ui/Skeleton";
import "./messagerie.css";
import { ButtonBar } from "../ui/ButtonBar";

type MessageDrawerYearData = {
  auditLogs: AuditLog[];
  messages: Message[];
  notifications: AppNotification[];
  parents: ParentProfile[];
  students: Student[];
  users: AppUser[];
};

type NotificationFeedItem = {
  key: string;
  type: "notification";
  notification: AppNotification;
  title: string;
  preview: string;
  createdAt: string;
  unread?: boolean;
  notificationSenderLabel?: string;
};

type MessageFeedItem = {
  key: string;
  type: "message";
  message: Message;
  createdAt: string;
};

type FeedItem = NotificationFeedItem | MessageFeedItem;

/** Changement d'horaire (F1) : chaque cours avec sa place d'avant et sa nouvelle place. Les 5 premiers d'abord, les autres d'un clic (31/12/2026). */
const FIRST_COURSES = 5;
function TimetableChangeNotice({ change }: { change: NonNullable<AppNotification["timetableChange"]> }) {
  const [all, setAll] = useState(false);
  const total = change.blocks.reduce((sum, block) => sum + block.items.length, 0), others = total - FIRST_COURSES;
  const shown = all ? change.blocks : change.blocks.map((block, index) => ({ ...block, items: block.items.slice(0, Math.max(0, FIRST_COURSES - change.blocks.slice(0, index).reduce((sum, item) => sum + item.items.length, 0))) }));
  return <div className="mt-1 grid min-w-0 gap-2 text-sm text-slate-600">{shown.map((block) => <div key={block.intro} className="grid min-w-0 gap-2"><p>{block.intro}</p>
    {block.items.map((item, index) => <div key={`${item.label}|${index}`} className="grid min-w-0 gap-1 rounded border border-slate-200 bg-white p-2"><div className="break-words font-semibold text-ink">{item.label}</div>
      <div className="break-words">Avant&nbsp;: {item.before}</div><div className="break-words font-semibold text-ink">Après&nbsp;: {item.after}</div></div>)}</div>)}
    {others > 0 && <button type="button" className="secondary-button justify-center" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Voir moins" : others === 1 ? "Voir l’autre cours" : `Voir les ${others} autres cours`}</button>}
    {change.closing && <p>{change.closing}</p>}{change.signature && <div>{change.signature}</div>}</div>;
}

/** Une heure (« 7 h 22 », « 13 h 00 – 14 h 30 ») n'est jamais coupée en deux lignes, même après le tiret. */
const wholeHours = (text: string) => text?.replace(/(\d) h (\d{2})/g, "$1\u00a0h\u00a0$2").replace(/–\u00a0/g, "–\u2060\u00a0");

export function MessageDrawerContent({
  user,
  data,
  yearData,
  notifications: paginatedNotifications,
  realtimeMessages = [],
  notificationPagination,
  loading = false,
  focusedMessageId,
  onOpenClassVisit,
  onOpenAvailabilityRequests,
  onOpenSchedule,
  onOpenArrivalTime,
  onOpenUnregisteredStudents,
  onOpenPublishedGrades,
  onOpenDepartures,
  onOpenStudentAbsences,
}: {
  user: AppUser;
  data: Pick<AppData, "users">;
  yearData: MessageDrawerYearData;
  school: School;
  notifications?: AppNotification[];
  realtimeMessages?: Message[];
  notificationPagination?: ReactNode;
  /** Esthétique 3 : premier chargement en cours (silhouettes) : « Aucun message » n'est pas affiché en même temps. */
  loading?: boolean;
  roleLabels: Record<AppUser["role"], string>;
  focusedMessageId?: string;
  onOpenClassVisit?: (visitId: string) => void;
  onOpenAvailabilityRequests?: (requestId?: string) => void;
  /** F1 : « Ouvrir mon horaire » de l'enseignant. */
  onOpenSchedule?: () => void;
  onOpenArrivalTime?: () => void;
  onOpenUnregisteredStudents?: () => void;
  onOpenStudentAbsences?: () => void;
  onOpenPublishedGrades?: (studentId: string, slot: NonNullable<AppNotification["slot"]>) => void;
  onOpenDepartures?: () => void;
}) {
  const focusedMessageRef = useRef<HTMLDivElement | null>(null);
  const isParent = user.role === "parent";

  function messageTimestamp(value?: string) {
    if (!value) return 0;
    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  function formatFeedDate(value?: string) {
    const timestamp = messageTimestamp(value);
    return timestamp > 0 ? formatDateAtHour(timestamp) : "Date non renseignée";
  }

  const notifications = [...(paginatedNotifications ?? yearData.notifications)].sort((a, b) => messageTimestamp(b.createdAt) - messageTimestamp(a.createdAt));
  const notificationReadState = new Map(yearData.notifications.map((notification) => [notification.id, notification.read]));

  function getParentForMessage(message: Message) {
    const senderParentId = data.users.find((item) => item.id === message.senderId)?.parentId;
    const parentId = message.threadParentId ?? senderParentId ?? (message.recipientParentId !== "all" && message.recipientParentId !== "school" ? message.recipientParentId : undefined);
    return parentId ? yearData.parents.find((item) => item.id === parentId) : undefined;
  }

  function parentChildren(parentProfile?: ParentProfile) {
    if (!parentProfile) return [];
    return yearData.students.filter((student) => student.parentId === parentProfile.id || parentProfile.studentIds.includes(student.id));
  }

  function isParentDisciplineMessage(message: Message) {
    return isParent && message.schoolRecipient === "discipline" && message.recipientParentId !== "school";
  }

  function senderDetails(message: Message) {
    if (isParentDisciplineMessage(message)) {
      return {
        type: "school" as const,
        name: "Directeur de discipline",
        role: "École",
        children: [],
      };
    }
    const sender = data.users.find((item) => item.id === message.senderId) ?? yearData.users.find((item) => item.id === message.senderId);
    const senderParent = sender?.parentId ? yearData.parents.find((item) => item.id === sender.parentId) : getParentForMessage(message);
    if (message.senderRole === "parent" || sender?.role === "parent" || (!sender && senderParent && message.recipientParentId === "school")) {
      return {
        type: "parent" as const,
        // Lot 23 : le nom enregistré dans le message passe d'abord (tous les rôles ne chargent pas les parents).
        name: message.senderName?.trim() || senderParent?.fullName || sender?.name || "Parent",
        role: "Parent",
        children: parentChildren(senderParent),
      };
    }
    const administrativeSender = administrativeSenderDetails(message, sender);
    return {
      type: "school" as const,
      ...administrativeSender,
      children: [],
    };
  }

  function canShowMessageInConversation(message: Message) {
    if (isParent) return true;
    if (message.participantIds?.includes(user.id)) return true;
    if (user.role === "secretary") return Boolean(message.participantIds?.includes(user.id));
    if (message.schoolRecipient) {
      if (user.role === "school_admin") return message.schoolRecipient === "admin" || message.schoolRecipient === "both";
      if (user.role === "cashier") return message.schoolRecipient === "cashier" || message.schoolRecipient === "both";
      if (user.role === "discipline_director") return message.schoolRecipient === "discipline";
      return true;
    }
    const sender = data.users.find((item) => item.id === message.senderId) ?? yearData.users.find((item) => item.id === message.senderId);
    if (sender?.role === "school_admin") return user.role === "school_admin";
    if (sender?.role === "cashier") return user.role === "cashier";
    if (sender?.role === "discipline_director") return user.role === "discipline_director";
    return true;
  }

  function canShowMessageInFeed(message: Message) {
    if (!canShowMessageInConversation(message)) return false;
    if (!isParent) return true;
    return message.senderId === user.id || message.participantIds?.includes(user.id) || message.threadParentId === user.parentId || message.recipientParentId === user.parentId || message.recipientParentId === "all";
  }

  const notificationItems: NotificationFeedItem[] = notifications
    .filter((notification) => notification.type !== "message")
    .map((notification) => {
      return {
        key: `notification-${notification.id}`,
        type: "notification" as const,
        notification,
        title: notification.title,
        preview: notification.body,
        createdAt: notification.createdAt,
        unread: !(notificationReadState.get(notification.id) ?? notification.read),
        direction: "received" as const,
        notificationSenderLabel: /avertissement de paiement/i.test(`${notification.title} ${notification.body}`) ? warningNotificationSenderLabel(notification) : undefined,
      };
    });
  const messages = Array.from(new Map<string, Message>([...yearData.messages, ...realtimeMessages].map((message) => [message.id, message])).values());
  const messageItems: MessageFeedItem[] = messages
    .filter(canShowMessageInFeed)
    .map((message) => ({
      key: `message-${message.id}`,
      type: "message" as const,
      message,
      createdAt: message.createdAt,
    }));
  const feedItems = Array.from(new Map<string, FeedItem>([...messageItems, ...notificationItems].map((item) => [item.key, item])).values()).sort(
    (a, b) => messageTimestamp(b.createdAt) - messageTimestamp(a.createdAt),
  );

  useEffect(() => {
    if (!focusedMessageId) return;
    focusedMessageRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusedMessageId, feedItems.length, loading]);

  function warningNotificationSenderLabel(notification: AppNotification) {
    const notificationTime = messageTimestamp(notification.createdAt);
    const matchingWarningLog = yearData.auditLogs
      .filter((log) => log.action === "Avertissement paiement")
      .map((log) => ({ log, delta: Math.abs(messageTimestamp(log.createdAt) - notificationTime) }))
      .filter((item) => item.delta <= 15000)
      .sort((a, b) => a.delta - b.delta)[0]?.log;
    if (!matchingWarningLog) return undefined;

    const actor = data.users.find((item) => item.id === matchingWarningLog.actorId) ?? yearData.users.find((item) => item.id === matchingWarningLog.actorId);
    let roleLabel = actor?.role === "cashier" ? "Caissier" : actor?.role === "school_admin" ? "Administrateur" : "";
    if (!roleLabel) {
      try {
        const details = JSON.parse(matchingWarningLog.details ?? "{}") as { actorRole?: string };
        roleLabel = details.actorRole ?? "";
      } catch {
        roleLabel = "";
      }
    }
    if (!roleLabel || !matchingWarningLog.actorName) return undefined;
    return `${roleLabel} : ${matchingWarningLog.actorName}`;
  }

  function cleanMessageSubject(subject?: string) {
    const trimmed = (subject ?? "").trim();
    const recipientLabelsToHide = ["Administrateur uniquement", "Caissier uniquement", "Administrateur et Caissier", "Directeur de discipline"];
    const hiddenLabel = recipientLabelsToHide.find((label) => trimmed.toLowerCase().startsWith(label.toLowerCase()));
    if (!hiddenLabel) return trimmed;
    let cleaned = trimmed.slice(hiddenLabel.length).trimStart();
    while (cleaned.startsWith("-") || cleaned.startsWith(":") || cleaned.startsWith("–") || cleaned.startsWith("—")) {
      cleaned = cleaned.slice(1).trimStart();
    }
    return cleaned.trim();
  }

  function childShortName(student: Student) {
    return `${student.prenom} ${student.nom}`.trim();
  }

  function forwardedRoleLabel(role?: string) {
    const labels: Record<string, string> = { school_admin: "Administrateur", admin: "Administrateur", cashier: "Caissier", secretary: "Secrétaire", discipline_director: "Directeur de discipline", study_director: "Directeur des études", teacher: "Enseignant", parent: "Parent", coordination_admin: "Coordinateur", sub_coordination_admin: "Sous-coordinateur", super_admin: "Équipe ACADÉA", pedagogical_advisor: "Conseiller pédagogique", orientation_advisor: "Conseiller d'orientation" };
    return role ? labels[role] ?? "" : "";
  }

  type ForwardStep = NonNullable<Message["forwardChain"]>[number];
  function forwardStepLabel(step: ForwardStep) {
    const role = forwardedRoleLabel(step.role);
    return `${step.name}${role ? ` (${role})` : ""} le ${formatFeedDate(step.forwardedAt)}`;
  }

  /** « Transféré par A le …, puis B le … » ; chaîne longue : « … » puis les deux derniers. */
  function forwardChainSummary(chain: ForwardStep[]) {
    const shown = chain.length > 2 ? chain.slice(-2) : chain;
    return `Transféré par ${chain.length > 2 ? "…, puis " : ""}${shown.map(forwardStepLabel).join(", puis ")}`;
  }

  function senderRoleOf(message: Message) {
    const sender = data.users.find((item) => item.id === message.senderId) ?? yearData.users.find((item) => item.id === message.senderId);
    return message.senderRole ?? sender?.role;
  }

  /* 17/12/2026 (demande de Pacifique) : une seule règle de couleurs pour tous les rôles (voir messagerie.css).
   * Reçu = bleu très clair avec un bord bleu ; envoyé = gris clair ; discipline (chez le parent) = rouge.
   * L'ancienne carte foncée des messages de parents (7/7/2026) ne servait qu'à les faire ressortir : elle est retirée. */
  function renderMessage(message: Message) {
    const sender = senderDetails(message);
    const senderIsParent = sender.type === "parent";
    const parentDisciplineMessage = isParentDisciplineMessage(message);
    const sent = message.senderId === user.id;
    const messageSubject = cleanMessageSubject(message.subject) || "Sans objet";
    const messageCardClassName = parentDisciplineMessage ? "msg-carte-discipline" : sent ? "msg-carte-envoyee" : "msg-carte-recue";
    const forwarded = Boolean(message.forwardedFromMessageId);
    const originalRole = forwardedRoleLabel(message.forwardedOriginalSenderRole);
    // Chaîne écrite par le serveur ; un ancien message transféré sans chaîne montre son expéditeur.
    const forwardChain = message.forwardChain?.length ? message.forwardChain
      : forwarded ? [{ userId: message.senderId, name: message.senderName ?? "Utilisateur", role: String(message.senderRole ?? ""), forwardedAt: message.createdAt }] : [];
    return (
      <article className={`msg-carte rounded p-3 text-sm ${messageCardClassName}`} data-message-direction={sent ? "envoye" : "recu"}>
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="msg-texte-fort min-w-0 break-words font-semibold">
              {/* 19/12/2026 : plus de « Parent : » devant le nom d’un parent (« Parent de : » est dessous). */}
              <SenderNameAndFunction name={sender.name} role={sender.role === "École" ? undefined : sender.type === "parent" ? (sender.children.length > 0 ? undefined : "Parent") : sender.role} />
            </p>
            {sender.children.length > 0 && (
              <p className="msg-texte-doux break-words text-xs font-semibold">
                Parent de : {sender.children.map(childShortName).join(", ")}
              </p>
            )}
          </div>
          <span className={`msg-badge shrink-0 ${sent ? "msg-badge-envoye" : "msg-badge-recu"}`}>
            {sent ? "Envoyé" : "Reçu"}
          </span>
        </div>
        {message.senderId === user.id && sentMessageRecipientLabel(message, [...data.users, ...yearData.users]) && (
          <p className="msg-texte-doux mt-1 break-words text-xs font-semibold">À : {sentMessageRecipientLabel(message, [...data.users, ...yearData.users])}</p>
        )}
        {forwarded && (
          <div className="msg-transfert msg-texte-doux mt-2 grid min-w-0 gap-1 break-words text-xs font-semibold" data-forward-chain>
            <p>Message d'origine : {message.forwardedOriginalSenderName || "Expéditeur inconnu"}{originalRole ? ` (${originalRole})` : ""}{message.forwardedOriginalCreatedAt ? ` · ${formatFeedDate(message.forwardedOriginalCreatedAt)}` : ""}</p>
            <p>{forwardChainSummary(forwardChain)}</p>
            {forwardChain.length > 1 && (
              <details className="min-w-0">
                <summary className="cursor-pointer underline">Détail des transferts ({forwardChain.length})</summary>
                <ol className="mt-1 grid list-decimal gap-0.5 pl-5 font-normal">
                  {forwardChain.map((step, index) => <li key={`${step.userId}-${index}`} className="break-words">{forwardStepLabel(step)}</li>)}
                </ol>
              </details>
            )}
          </div>
        )}
        <p className="msg-texte mt-3 break-words text-sm font-semibold">
          {senderIsParent || parentDisciplineMessage ? `Objet : ${messageSubject}` : messageSubject}
        </p>
        <p className="msg-texte mt-1 whitespace-pre-wrap break-words text-sm leading-6">{wholeHours(message.body)}</p>
        <MessageAttachments message={message} />
        <MessageReplyBox message={message} user={user} schoolYearId={message.schoolYearId} senderRole={senderRoleOf(message)} />
        <p className="msg-texte-doux mt-2 text-xs">{formatFeedDate(message.createdAt)}</p>
      </article>
    );
  }

  function renderNotification(item: NotificationFeedItem) {
    const { type, visitId } = item.notification;
    const openVisit = type === "class_visit" && user.role === "teacher" && visitId && onOpenClassVisit ? () => onOpenClassVisit(visitId) : undefined;
    return (
      // Fiche de visite : toucher n'importe où sur le message l'ouvre ; le bouton (clavier, lecteur d'écran) passe par le même clic.
      <NotificationCard category={notificationCategory(item.notification)} title={item.title} unread={item.unread} senderLabel={item.notificationSenderLabel}
        body={item.notification.timetableChange ? <TimetableChangeNotice change={item.notification.timetableChange} /> : wholeHours(item.preview)} date={formatFeedDate(item.createdAt)} onOpen={openVisit}>
        {user.role === "parent" && item.notification.event === "student_early_departure" && Boolean(item.notification.departuresWithReason?.length) && <DepartureReason notification={item.notification} />}
        <ButtonBar phoneOnly className="mt-3">
        {item.notification.type === "timetable_change" && user.role === "teacher" && onOpenSchedule && (
          <button type="button" className="secondary-button mt-3" onClick={onOpenSchedule}>Ouvrir mon horaire</button>
        )}
        {openVisit && <button type="button" className="secondary-button mt-3">Ouvrir la fiche de visite</button>}
        {item.notification.type === "availability" && (user.role === "study_director" || user.role === "teacher") && onOpenAvailabilityRequests && (
          <button type="button" className="secondary-button mt-3" onClick={() => onOpenAvailabilityRequests(item.notification.requestId)}>
            Ouvrir la demande d’indisponibilité
          </button>
        )}
        {item.notification.event === "arrival_time_missing" && onOpenArrivalTime && (
          <button type="button" className="secondary-button mt-3" onClick={onOpenArrivalTime}>Régler l'heure d'arrivée</button>
        )}
        {item.notification.event === "roll_call_list" && Boolean(item.notification.unregistered) && onOpenUnregisteredStudents && (
          <button type="button" className="secondary-button mt-3" onClick={onOpenUnregisteredStudents}>Voir les élèves à enregistrer</button>
        )}
        {item.notification.type === "student_absence" && user.role === "parent" && onOpenStudentAbsences && (
          <button type="button" className="secondary-button mt-3" onClick={onOpenStudentAbsences}>Voir mes demandes</button>
        )}
        {item.notification.type === "grade_publication" && user.role === "parent" && item.notification.studentId && item.notification.slot && onOpenPublishedGrades && (
          <button type="button" className="secondary-button mt-3" onClick={() => onOpenPublishedGrades(item.notification.studentId!, item.notification.slot!)}>Ouvrir les cotes de mon enfant</button>
        )}
        {(item.notification.event === "student_early_departure" || item.notification.event === "staff_early_departure") && onOpenDepartures && (
          <button type="button" className="secondary-button mt-3" onClick={onOpenDepartures}>Voir les départs</button>
        )}
        </ButtonBar>
      </NotificationCard>
    );
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded border border-slate-200 bg-white shadow-sm">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 p-3">
          <h3>Messages et notifications</h3>
          <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-500">{feedItems.length}</span>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 pr-2 scrollbar-thin">
          {/* 25/12/2026 : tout le fil d'un coup ; un message arrivé après les autres faisait descendre les boutons « Répondre ». */}
          {loading && <LoadingSkeleton label="Chargement des messages…" shape="cards" count={2} />}
          {feedItems.length === 0 && !loading && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun message ou notification à afficher.</p>}
          {!loading && feedItems.map((item) => (
            <div
              key={item.key}
              ref={item.type === "message" && item.message.id === focusedMessageId ? focusedMessageRef : undefined}
              className={item.type === "message" && item.message.id === focusedMessageId ? "rounded ring-2 ring-mint ring-offset-2" : undefined}
            >
              {item.type === "message" ? renderMessage(item.message) : renderNotification(item)}
            </div>
          ))}
          {notificationPagination}
        </div>
      </section>
    </div>
  );
}
