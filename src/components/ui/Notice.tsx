import { AlertTriangle, Clock, Info } from "lucide-react";
import type { HTMLAttributes, ReactNode, Ref } from "react";

/** Rouge : un problème. Orange : une attente ou une précaution. Bleu : une information. */
export type NoticeTone = "error" | "wait" | "info";

const ICONS = { error: AlertTriangle, wait: Clock, info: Info };

type NoticeProps = HTMLAttributes<HTMLDivElement> & {
  tone: NoticeTone;
  /** Bouton : à droite sur ordinateur, sous le texte en pleine largeur sur téléphone. */
  action?: ReactNode;
  ref?: Ref<HTMLDivElement>;
};

/** Modèle unique des messages (erreur, avertissement, information) : une carte, une icône,
 * un texte (justifié, `styles/textesJustifies.css`) et, au besoin, un bouton. Les styles sont dans `styles.css`. */
export function Notice({ tone, action, children, className = "", ...rest }: NoticeProps) {
  const Icon = ICONS[tone];
  return (
    <div {...rest} data-tone={tone} className={`acadea-notice ${className}`.trim()}>
      <Icon aria-hidden="true" className="acadea-notice__icon" />
      <div lang="fr" className="acadea-notice__text">{children}</div>
      {action ? <div className="acadea-notice__action">{action}</div> : null}
    </div>
  );
}
