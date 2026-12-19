import { useRef, useState } from "react";
import type { AppUser, Message } from "../../types";
import { forwardSchoolMessage, loadSchoolMessageRecipients, sendMessageReply, sendSchoolMessage } from "../../services/schoolMessaging";
import type { SchoolMessageRecipient, SchoolMessageRecipientRole } from "../../services/schoolMessaging";
import { replyAsCoordination, sendCoordinationMessage } from "../../services/coordinationMessaging";
import { sendParentMessageWithQuota } from "../../services/parentMessaging";
import { canForwardMessage, FORWARD_TARGET_ROLES, replyRouteFor, replySubject } from "../../utils/messageReplies";
import { userFacingError } from "../../utils/userFacingError";
import { LoadingSkeleton } from "../ui/Skeleton";
import { ButtonLoading } from "../ui/ButtonLoading";
import { Notice } from "../ui/Notice";

const ROLE_LABELS: Record<string, string> = {
  school_admin: "Administrateur", cashier: "Caissier", secretary: "Secrétaire", discipline_director: "Directeur de discipline",
  study_director: "Directeur des études", teacher: "Enseignant", pedagogical_advisor: "Conseiller pédagogique", orientation_advisor: "Conseiller d'orientation",
};

/**
 * 17/12/2026 (demande de Pacifique) : « Répondre » et « Transférer » sous un message, côte à côte (50/50) ;
 * si un seul est permis, il prend toute la largeur. Le serveur revérifie tout (destinataire, école, rôle).
 * - Répondre : à l'expéditeur seul, objet « Re : … » sans empiler.
 * - Transférer : au personnel de la même école seulement ; l'auteur d'origine est gardé.
 */
export function MessageReplyBox({ message, user, schoolYearId, senderRole }: { message: Message; user: AppUser; schoolYearId?: string; senderRole?: string }) {
  const [mode, setMode] = useState<"" | "reply" | "forward">("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [recipients, setRecipients] = useState<SchoolMessageRecipient[] | null>(null);
  const [recipientsError, setRecipientsError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const attempt = useRef<{ value: string; key: string } | null>(null);
  const route = replyRouteFor(message, user, senderRole);
  const canForward = canForwardMessage(message, user);
  if (!route && !canForward) return null;

  function idempotencyKey(value: string) {
    const key = attempt.current?.value === value ? attempt.current.key : crypto.randomUUID();
    attempt.current = { value, key };
    return key;
  }

  async function submitReply() {
    const text = body.trim();
    if (!text || sending || !route) return;
    const key = idempotencyKey(`reply:${text}`);
    setSending(true); setStatus(null);
    try {
      const subject = replySubject(message.subject);
      const input = { replyToMessageId: message.id, body: text, subject, idempotencyKey: key };
      const role = String(message.senderRole ?? senderRole ?? "");
      const recipientRole = (role === "admin" ? "school_admin" : role) as SchoolMessageRecipientRole;
      if (route === "platform" && (user.role === "coordination_admin" || user.role === "sub_coordination_admin")) await replyAsCoordination(input);
      else if (route === "platform" || route === "coordination") await sendMessageReply({ ...input, schoolYearId });
      else if (route === "coordination-to-school") await sendCoordinationMessage({ schoolId: message.schoolId, recipientIds: [message.senderId], subject, body: text, idempotencyKey: key });
      else if (route === "parent") await sendParentMessageWithQuota({ schoolYearId: schoolYearId ?? message.schoolYearId, recipientIds: [message.senderId], subject, body: text });
      else await sendSchoolMessage({ schoolYearId: schoolYearId ?? message.schoolYearId, recipientRoles: [recipientRole], recipientIds: [message.senderId], subject, body: text, draftId: crypto.randomUUID(), attachments: [], idempotencyKey: key, replyToMessageId: message.id });
      attempt.current = null; setBody(""); setMode(""); setStatus({ tone: "info", text: "Réponse envoyée." });
    } catch (cause) {
      setStatus({ tone: "error", text: userFacingError(cause, "Réponse non envoyée.") });
    } finally { setSending(false); }
  }

  async function openForward() {
    setMode("forward"); setStatus(null);
    if (recipients) return;
    setRecipientsError("");
    try {
      const list = await loadSchoolMessageRecipients(schoolYearId ?? message.schoolYearId);
      // Personnel de la même école seulement : jamais un parent, la Coordination ou le Super administrateur.
      setRecipients(list.filter((item) => FORWARD_TARGET_ROLES.has(item.role) && item.uid !== user.id));
    } catch (cause) {
      setRecipientsError(userFacingError(cause, "Destinataires indisponibles. Veuillez réessayer."));
    }
  }

  async function submitForward() {
    if (!selected.length || sending || !recipients) return;
    const chosen = recipients.filter((item) => selected.includes(item.uid));
    const key = idempotencyKey(`forward:${[...selected].sort().join(",")}`);
    setSending(true); setStatus(null);
    try {
      await forwardSchoolMessage({ forwardMessageId: message.id, schoolYearId: schoolYearId ?? message.schoolYearId, recipientRoles: [...new Set(chosen.map((item) => item.role))], recipientIds: chosen.map((item) => item.uid), idempotencyKey: key });
      attempt.current = null; setSelected([]); setMode(""); setStatus({ tone: "info", text: chosen.length > 1 ? `Message transféré à ${chosen.length} personnes.` : "Message transféré." });
    } catch (cause) {
      setStatus({ tone: "error", text: userFacingError(cause, "Message non transféré.") });
    } finally { setSending(false); }
  }

  const words = search.trim().toLowerCase();
  const visibleRecipients = (recipients ?? []).filter((item) => !words || `${item.name} ${ROLE_LABELS[item.role] ?? ""}`.toLowerCase().includes(words));

  return <div className="mt-3 grid min-w-0 gap-2" data-message-actions>
    {!mode && <div className={`grid min-w-0 gap-2 ${route && canForward ? "grid-cols-2" : "grid-cols-1"}`}>
      {route && <button type="button" className="secondary-button w-full min-w-0" onClick={() => { setMode("reply"); setStatus(null); }}>Répondre</button>}
      {canForward && <button type="button" className="secondary-button w-full min-w-0" onClick={() => void openForward()}>Transférer</button>}
    </div>}

    {mode === "reply" && <div className="grid min-w-0 gap-2" data-message-reply>
      <p className="break-words text-xs font-semibold text-slate-600">Réponse à {message.senderName?.trim() || "l'expéditeur"} · {replySubject(message.subject)}</p>
      <textarea aria-label="Votre réponse" className="input min-h-20 w-full min-w-0" value={body} maxLength={5000} onChange={(event) => setBody(event.target.value)} disabled={sending} />
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <button type="button" className="primary-button w-full min-w-0" disabled={sending || !body.trim()} onClick={() => void submitReply()}><ButtonLoading busy={sending} label="Envoi de la réponse…" shortLabel="Envoi…">{"Envoyer"}</ButtonLoading></button>
        <button type="button" className="secondary-button w-full min-w-0" disabled={sending} onClick={() => setMode("")}>Annuler</button>
      </div>
    </div>}

    {mode === "forward" && <div className="grid min-w-0 gap-2" data-message-forward>
      <p className="break-words text-xs font-semibold text-slate-600">Transférer au personnel de l'école.{message.attachments?.length ? " Les pièces jointes ne sont pas transférées." : ""}</p>
      <p className="break-words text-xs text-slate-600" data-forward-responsibility>En transférant, vous assumez la responsabilité de ce message.</p>
      {!recipients && !recipientsError && <LoadingSkeleton label="Chargement des destinataires…" shape="rows" count={3} />}
      {recipientsError && <Notice tone="error" role="alert">{recipientsError}</Notice>}
      {recipients && <>
        <input aria-label="Chercher un destinataire" className="input w-full min-w-0" placeholder="Chercher un nom ou une fonction" value={search} onChange={(event) => setSearch(event.target.value)} disabled={sending} />
        <div className="grid max-h-56 min-w-0 gap-1 overflow-y-auto rounded border border-slate-200 p-2 scrollbar-thin">
          {visibleRecipients.length === 0 && <p className="text-sm text-slate-600">Aucun destinataire.</p>}
          {visibleRecipients.map((item) => <label key={item.uid} className="flex min-w-0 items-start gap-2 rounded p-1 text-sm">
            <input type="checkbox" className="mt-1 shrink-0" checked={selected.includes(item.uid)} disabled={sending}
              onChange={(event) => setSelected((current) => event.target.checked ? [...current, item.uid] : current.filter((id) => id !== item.uid))} />
            <span className="min-w-0 break-words"><span className="font-semibold">{item.name}</span> <span className="text-slate-600">({ROLE_LABELS[item.role] ?? "Personnel"})</span></span>
          </label>)}
        </div>
      </>}
      {recipients && <p className="text-xs font-semibold text-slate-600">{selected.length === 0 ? "Aucun destinataire choisi." : selected.length === 1 ? "1 destinataire choisi." : `${selected.length} destinataires choisis.`}</p>}
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <button type="button" className="primary-button w-full min-w-0" disabled={sending || !selected.length} onClick={() => void submitForward()}><ButtonLoading busy={sending} label="Transfert du message…" shortLabel="Transfert…">{"Transférer"}</ButtonLoading></button>
        <button type="button" className="secondary-button w-full min-w-0" disabled={sending} onClick={() => setMode("")}>Annuler</button>
      </div>
    </div>}

    {status && <Notice tone={status.tone} role="status">{status.text}</Notice>}
  </div>;
}
