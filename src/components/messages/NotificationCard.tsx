import type { ReactNode } from "react";
import { Coins, Fingerprint } from "lucide-react";
import type { NotificationCategory } from "./notificationCategory";
import "./messagerie.css";

const ICONS = { terminal: { Icon: Fingerprint, label: "Terminal" }, argent: { Icon: Coins, label: "Argent" } } as const;

/** Carte d'une notification, la même pour tous les rôles ; couleurs dans messagerie.css. « Non lu » est identique dans les trois catégories. */
export function NotificationCard({ category, title, unread, senderLabel, body, date, onOpen, children }: {
  category: NotificationCategory;
  title: string;
  unread?: boolean;
  senderLabel?: string;
  /** Texte simple, ou contenu déjà mis en forme (changement d’horaire). */
  body: ReactNode;
  date: string;
  /** Toucher n'importe où sur la carte ; le même geste existe toujours en bouton dans children (clavier, lecteur d'écran). */
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const badge = category === "ordinaire" ? undefined : ICONS[category];
  return (
    <article onClick={onOpen} data-notification-category={category} className={`msg-carte msg-note-${category} rounded p-3 text-sm ${onOpen ? "cursor-pointer" : ""}`}>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          {badge && <span role="img" aria-label={badge.label} title={badge.label} className="msg-note-icone"><badge.Icon size={16} aria-hidden="true" /></span>}
          {/* Un titre n’est jamais justifié : pas de paragraphe ici. */}
          <div className="msg-texte-fort min-w-0 break-words font-semibold">{title}</div>
        </div>
        <span className={`msg-badge shrink-0 ${unread ? "msg-badge-non-lu" : "msg-badge-lu"}`}>{unread ? "Non lu" : "Lu"}</span>
      </div>
      {senderLabel && <p className="msg-texte mt-1 break-words text-sm font-semibold">{senderLabel}</p>}
      {typeof body === "string" ? <p className="msg-texte mt-1 whitespace-pre-wrap break-words text-sm leading-6">{body}</p> : body}
      {children}
      <p className="msg-texte-doux mt-2 text-xs">{date}</p>
    </article>
  );
}
