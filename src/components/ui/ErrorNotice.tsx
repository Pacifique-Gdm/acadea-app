import { useCallback, useState } from "react";
import { requestReconnect } from "./reconnect";
import { classifyError, ERROR_MESSAGES, isRetryableBusinessText, userFacingError } from "../../utils/userFacingError";
import { Notice } from "./Notice";
import { useDeclareNotice } from "./noticeRegistry";

type ErrorNoticeProps = {
  /** Erreur brute (Error, objet Firebase) ou texte déjà préparé. */
  error: unknown;
  /** Relance réelle de l'opération. Absent : pas de bouton « Réessayer ». */
  onRetry?: () => void;
  /** Relance proposée seulement si elle peut servir : jamais à côté d'un refus métier
   * (« Cette option contient encore des élèves… »), où recommencer ne change rien. */
  retryOnlyIfUseful?: boolean;
  /** Texte de secours quand l'erreur n'a aucun texte. */
  fallback?: string;
  className?: string;
};

/** Composant d'erreur commun : message clair en français et bouton d'action.
 * Un texte technique n'est jamais affiché tel quel. */
export function ErrorNotice({ error, onRetry, fallback = "", className = "", retryOnlyIfUseful = false }: ErrorNoticeProps) {
  // Sans relance fournie, une erreur affichée dans un formulaire relance ce
  // formulaire (même chemin qu'un clic sur son bouton d'envoi, sur demande seulement).
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const attach = useCallback((node: HTMLDivElement | null) => { if (node) setForm(node.closest("form")); }, []);
  const absent = error === undefined || error === null || error === "" || error === false;
  const message = absent ? "" : userFacingError(error, fallback || ERROR_MESSAGES.other);
  useDeclareNotice(message);
  if (absent) return null;
  const kind = classifyError(message);
  const retry = onRetry ?? (form ? () => form.requestSubmit() : undefined);
  // Relance fournie par l'écran : toujours proposée (sauf session expirée ou refus d'autorisation).
  // Relance « formulaire » implicite : seulement pour un échec qui vaut la peine d'être renvoyé.
  // Opération peut-être déjà enregistrée : on vérifie l'historique d'abord. Copie trop ancienne : recommencer ne sert à rien.
  const showRetry = kind !== "session" && kind !== "permission" && kind !== "unconfirmed" && kind !== "update" && ((Boolean(onRetry) && !retryOnlyIfUseful)
    || (Boolean(retry) && (kind !== "business" || isRetryableBusinessText(message))));
  const action = <>
    {showRetry && <button type="button" className="secondary-button shrink-0" onClick={retry}>Réessayer</button>}
    {kind === "session" && <button type="button" className="secondary-button shrink-0" onClick={requestReconnect}>Se reconnecter</button>}
  </>;
  return <Notice tone="error" ref={attach} role="alert" aria-live="assertive" data-error-kind={kind} className={className} action={showRetry || kind === "session" ? action : undefined}>
    <p>{message}</p>
  </Notice>;
}
