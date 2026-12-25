import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { countLabel, plural } from "../../utils/plural";
import { useSmallPhone } from "../../hooks/useSmallPhone";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { collection, doc, limit, onSnapshot, query, updateDoc, where, type Firestore } from "@firebase/firestore";
import { db, firebaseReady } from "../../firebase";
import { clearPlatformRecipientCache, searchPlatformRecipients, sendPlatformMessage, type PlatformRecipient, type PlatformRecipientPage, type PlatformRecipientRole } from "../../services/schoolMessaging";
import { peekPlatformRecipientPage } from "../../services/platformRecipientMemory";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../../services/staffChildren";
import { administrativeSenderDetails } from "../../utils/administrativeSender";
import { SenderNameAndFunction } from "../../components/messages/SenderNameAndFunction";
import "../../components/messages/messagerie.css";
import { activityTimestamp } from "../../utils/activityHistory";
import type { AppNotification, AppUser, Message } from "../../types";
import { userFacingError } from "../../utils/userFacingError";
import { LoadingSkeleton } from "../../components/ui";
import { recipientCountLabel, SEND_TO_LABEL } from "../messages/administrativeRecipientSelection";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { StatusLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

const roleLabels: Record<PlatformRecipientRole, string> = { coordination_admin: "Coordinations", sub_coordination_admin: "Sous-coordinations", school_admin: "Administrateurs d'école" };
const searchPlaceholders: Record<PlatformRecipientRole, string> = {
  coordination_admin: "Rechercher un nom ou une coordination…",
  sub_coordination_admin: "Rechercher un nom ou une coordination…",
  school_admin: "Rechercher une école (nom, sigle, ville)…",
};
/** Petit lot 3 (11/12/2026) : aide plus courte sur petit téléphone (moins de 400 px), pour qu'elle tienne sans coupure. */
const shortSearchPlaceholders: Record<PlatformRecipientRole, string> = {
  coordination_admin: "Nom ou coordination…",
  sub_coordination_admin: "Nom ou coordination…",
  school_admin: "École : nom, sigle, ville…",
};
/** 10/12/2026 : question du 2e champ et mots de la ligne du compte, selon le choix « Envoyer à ». */
const recipientQuestions: Record<PlatformRecipientRole, string> = { coordination_admin: "Quelles coordinations\u00a0?", sub_coordination_admin: "Quelles sous-coordinations\u00a0?", school_admin: "Quelles écoles ?" };
const recipientWords: Record<PlatformRecipientRole, [string, string]> = { coordination_admin: ["coordination", "coordinations"], sub_coordination_admin: ["sous-coordination", "sous-coordinations"], school_admin: ["école", "écoles"] };
/** Délai avant d'envoyer la recherche pendant la frappe (une seule demande pour un mot tapé d'un trait). */
export const RECIPIENT_SEARCH_DELAY_MS = 300;
/** Le serveur refuse au-delà de 200 destinataires par envoi. */
export const MAX_PLATFORM_RECIPIENTS = 200;

/** Lot 25 puis SA-6 : boîte du Super administrateur, ouverte UNE fois par session.
 * - Les notifications non lues sont écoutées tout le temps (badge de la cloche), une seule écoute.
 * - Les messages ne sont écoutés qu'à la première ouverture de la cloche, puis l'écoute reste en place :
 *   rouvrir la cloche affiche tout de suite les messages, sans nouveau chargement. */
export type PlatformInbox = { unread: AppNotification[]; messages: Message[] | null; start: () => void };

export function usePlatformInbox(userId: string): PlatformInbox {
  const [unread, setUnread] = useState<AppNotification[]>([]);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!firebaseReady || !db || !userId) return undefined;
    const database = db as unknown as Firestore;
    return onSnapshot(query(collection(database, "notifications"), where("recipientUserId", "==", userId), where("read", "==", false), limit(100)),
      (snapshot) => setUnread(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AppNotification)), () => setUnread([]));
  }, [userId]);
  useEffect(() => {
    if (!started || !firebaseReady || !db || !userId) return undefined;
    const database = db as unknown as Firestore;
    return onSnapshot(query(collection(database, "messages"), where("participantIds", "array-contains", userId), where("platformMessage", "==", true), limit(100)),
      (snapshot) => setMessages(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as Message)), () => setMessages((current) => current ?? []));
  }, [started, userId]);
  const start = useCallback(() => setStarted(true), []);
  return { unread, messages, start };
}

/** Lot SA-6 : destinataires cherchés par le serveur, 25 par page avec « Voir plus ». */
function useRecipientSearch(role: PlatformRecipientRole, text: string, enabled: boolean) {
  const key = `${role}|${text}`;
  const [result, setResult] = useState<{ key: string; pages: PlatformRecipientPage[] }>({ key: "", pages: [] });
  // Page demandée pour CETTE recherche : une nouvelle recherche repart toujours de la première page.
  const [wanted, setWanted] = useState<{ key: string; page: number }>({ key, page: 0 });
  const page = wanted.key === key ? wanted.page : 0;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  // Petit lot « Boutons Actualiser » : plus de bouton « Actualiser la liste » ; la flèche ronde de l'en-tête relit la liste
  // (signal commun de la flèche, envoyé aussi par l'en-tête de la Plateforme).
  const refreshToken = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh);
  const refreshSeen = useRef(refreshToken);
  useEffect(() => {
    if (refreshSeen.current === refreshToken) return;
    refreshSeen.current = refreshToken;
    clearPlatformRecipientCache(); setWanted({ key, page: 0 }); setRound((value) => value + 1);
  }, [key, refreshToken]);
  useEffect(() => {
    if (!enabled) return undefined;
    // Petit lot « Message » : une liste déjà reçue (retour sur un choix) s'affiche tout de suite, sans attente ni lecture.
    const kept = page === 0 ? peekPlatformRecipientPage(role, text, 0) : undefined;
    if (kept) { setLoading(false); setError(""); setResult((current) => current.key === key ? current : { key, pages: [kept] }); return undefined; }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true); setError("");
      void searchPlatformRecipients(role, text, page)
        .then((next) => { if (active) setResult((current) => ({ key, pages: page === 0 || current.key !== key ? [next] : [...current.pages.slice(0, page), next] })); })
        .catch((cause: unknown) => { if (active) setError(loadErrorMessage(cause)); })
        .finally(() => { if (active) setLoading(false); });
    }, page === 0 ? RECIPIENT_SEARCH_DELAY_MS : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [key, role, text, page, round, enabled]);
  const keptFirst = result.key === key ? undefined : peekPlatformRecipientPage(role, text, 0);
  const pages = result.key === key ? result.pages : keptFirst ? [keptFirst] : [];
  const last = pages[pages.length - 1];
  return {
    recipients: pages.flatMap((item) => item.recipients),
    emptySchools: pages.flatMap((item) => item.emptySchools),
    total: last?.total ?? 0,
    unit: last?.unit ?? "recipients",
    loaded: pages.length > 0,
    hasMore: Boolean(last) && (last.page + 1) * last.pageSize < last.total,
    loading, error, retry: () => setRound((value) => value + 1),
    loadMore: () => setWanted({ key, page: pages.length }),
  };
}

/** Lot 23 : messagerie du Super administrateur (coordinations, sous-coordinations,
 * administrateurs d'école) et réception de leurs réponses, en temps réel.
 * Lot SA-6a : l'onglet Messages n'affiche QUE « Nouveau message » (section="compose") ;
 * « Messages et réponses » n'est que dans la cloche (section="inbox").
 * Lot SA-6 : destinataires cherchés par nom, page par page ; la boîte de la cloche vient de
 * usePlatformInbox (chargée une seule fois par session). */
export type PlatformMessagesSection = "compose" | "inbox";

export function PlatformMessages({ user, section, inbox }: { user: AppUser; section: PlatformMessagesSection; inbox?: PlatformInbox }) {
  const [role, setRole] = useState<PlatformRecipientRole>("coordination_admin");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<PlatformRecipient[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState("");
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const found = useRecipientSearch(role, search, section === "compose");
  const smallPhone = useSmallPhone();
  const selectedIds = useMemo(() => selected.map((item) => item.uid), [selected]);
  const notifications = inbox?.unread ?? [];
  const sorted = useMemo(() => [...(inbox?.messages ?? [])].sort((a, b) => activityTimestamp(b.createdAt) - activityTimestamp(a.createdAt)), [inbox?.messages]);

  function toggle(recipient: PlatformRecipient) {
    setSelected((current) => current.some((item) => item.uid === recipient.uid)
      ? current.filter((item) => item.uid !== recipient.uid)
      : current.length >= MAX_PLATFORM_RECIPIENTS ? current : [...current, recipient]);
  }

  async function markRead() {
    const database = db as unknown as Firestore | undefined;
    if (database) await Promise.all(notifications.map((item) => updateDoc(doc(database, "notifications", item.id), { read: true }))).catch(() => undefined);
  }

  async function submit(recipientIds = selectedIds, text = body, title = subject) {
    if (sending || !recipientIds.length || !text.trim() || !title.trim()) return;
    const signature = JSON.stringify([recipientIds, text, title]);
    const key = attempt.current?.signature === signature ? attempt.current.key : crypto.randomUUID();
    attempt.current = { signature, key };
    setSending(true); setStatus("");
    try {
      await sendPlatformMessage({ recipientIds, subject: title.trim(), body: text.trim(), idempotencyKey: key });
      attempt.current = null; setStatus("Message envoyé."); setSubject(""); setBody(""); setSelected([]);
    } catch (cause) { setStatus(userFacingError(cause, "Message non envoyé.")); }
    finally { setSending(false); }
  }

  // Une école (ou une coordination) compte une fois, même si elle a plusieurs comptes destinataires.
  const chosenPlaces = new Set(selected.map((recipient) => role === "school_admin" ? recipient.schoolId ?? recipient.uid : role === "coordination_admin" ? recipient.coordinationId ?? recipient.uid : recipient.place || recipient.uid)).size;
  const foundLabel = found.unit === "schools" ? countLabel(found.total, "école trouvée", "écoles trouvées") : countLabel(found.total, "destinataire trouvé", "destinataires trouvés");

  return <section className="grid min-w-0 gap-4">
    {section === "compose" && <div className="grid min-w-0 gap-3 rounded border bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold">Nouveau message</h2>
      <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">{SEND_TO_LABEL}
        <select className="input" aria-label={SEND_TO_LABEL} value={role} onChange={(event) => { setRole(event.target.value as PlatformRecipientRole); setSearch(""); setSelected([]); }}>
          {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <input className="input" type="search" aria-label="Rechercher un destinataire" placeholder={(smallPhone ? shortSearchPlaceholders : searchPlaceholders)[role]} value={search} onChange={(event) => setSearch(event.target.value)} />
      {selected.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Destinataires choisis">
        {selected.map((recipient) => <button key={recipient.uid} type="button" className="max-w-full truncate rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700" title="Retirer" onClick={() => toggle(recipient)}>{recipient.name} ×</button>)}
      </div>}
      <fieldset className="grid h-72 min-w-0 content-start gap-2 overflow-y-auto rounded border p-3">
        <legend className="px-1 text-sm font-semibold">{recipientQuestions[role]}</legend>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          {/* Petit lot 3 : rien n'est annoncé (« 1 destinataire trouvé ») avant la première saisie. */}
          <span data-recipient-count>{!found.loaded ? <StatusLoading inline label="Chargement des destinataires…" /> : search.trim() ? foundLabel : ""}</span>
        </div>
        {found.recipients.map((recipient) => <label key={recipient.uid} className="flex min-w-0 items-center gap-2 text-sm">
          <input type="checkbox" checked={selectedIds.includes(recipient.uid)} disabled={!selectedIds.includes(recipient.uid) && selected.length >= MAX_PLATFORM_RECIPIENTS} onChange={() => toggle(recipient)} />
          <span className="min-w-0 break-words">{recipient.name}</span>{recipient.place && <span className="min-w-0 break-words text-xs text-slate-500">{recipient.place}</span>}
        </label>)}
        {found.emptySchools.map((school) => <p key={school.id} className="text-xs text-slate-400">{school.name} : aucun administrateur actif</p>)}
        {found.loaded && found.recipients.length === 0 && found.emptySchools.length === 0 && <p className="text-sm text-slate-500">Aucun destinataire trouvé.</p>}
        <ErrorNotice error={found.error} onRetry={found.retry} load="Les destinataires n'ont pas pu être chargés" />
        {found.hasMore && <button type="button" className="secondary-button justify-center" disabled={found.loading} onClick={found.loadMore}><ButtonLoading busy={found.loading} label="Chargement des destinataires…" shortLabel="Chargement…">{"Voir plus"}</ButtonLoading></button>}
      </fieldset>
      <p className="rounded bg-slate-50 p-3 text-sm font-semibold text-slate-600">{recipientCountLabel(chosenPlaces, recipientWords[role][0], recipientWords[role][1])}</p>
      {selected.length >= MAX_PLATFORM_RECIPIENTS && <p className="text-xs text-slate-500">200 destinataires au plus par envoi.</p>}
      <input className="input" placeholder="Objet" value={subject} onChange={(event) => setSubject(event.target.value)} />
      <textarea className="input min-h-32" placeholder="Message" value={body} onChange={(event) => setBody(event.target.value)} />
      <button type="button" className="primary-button justify-center" disabled={sending || !selectedIds.length || !subject.trim() || !body.trim()} onClick={() => void submit()}><ButtonLoading busy={sending} label="Envoi du message…" shortLabel="Envoi…">{"Envoyer"}</ButtonLoading></button>
      {status && <Notice tone="info" role="status">{status}</Notice>}
    </div>}
    {section === "inbox" && <div className="grid gap-2 rounded border bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Messages et réponses</h2>
        {notifications.length > 0 && <button type="button" className="rounded-full bg-blue-600 px-2 py-1 text-xs font-semibold text-white" onClick={() => void markRead()}>{notifications.length} non {plural(notifications.length, "lu")} · marquer comme lus</button>}
      </div>
      {inbox?.messages === null && <LoadingSkeleton label="Chargement des messages…" shape="rows" count={3} />}
      {inbox?.messages && sorted.length === 0 && <p className="text-sm text-slate-500">Aucun message.</p>}
      {sorted.map((message) => {
        const sender = administrativeSenderDetails(message);
        const received = message.senderId !== user.id;
        return <article key={message.id} className={`rounded border p-3 text-sm ${received ? "border-blue-100 bg-blue-50" : "border-slate-100 bg-slate-50"}`}>
          <p className="min-w-0 font-semibold">{received ? <SenderNameAndFunction name={sender.name} role={sender.role} /> : "Envoyé"}</p>
          <p className="mt-1 font-semibold text-slate-700">{message.subject}</p>
          <p className="msg-texte-justifie mt-1 whitespace-pre-wrap break-words text-slate-600">{message.body}</p>
          {received && <ReplyToSender onSend={(text) => submit([message.senderId], text, `Re : ${message.subject}`)} />}
        </article>;
      })}
      {status && <Notice tone="info" role="status">{status}</Notice>}
    </div>}
  </section>;
}

function ReplyToSender({ onSend }: { onSend: (text: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (!open) return <button type="button" className="secondary-button mt-2 w-fit" onClick={() => setOpen(true)}>Répondre</button>;
  return <div className="mt-2 grid gap-2">
    <textarea aria-label="Votre réponse" className="input min-h-20" value={text} onChange={(event) => setText(event.target.value)} />
    <ButtonBar className="flex gap-2"><button type="button" className="primary-button" disabled={!text.trim()} onClick={() => void onSend(text).then(() => { setText(""); setOpen(false); })}>Envoyer la réponse</button><button type="button" className="secondary-button" onClick={() => setOpen(false)}>Annuler</button></ButtonBar>
  </div>;
}
