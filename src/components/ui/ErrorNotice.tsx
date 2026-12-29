import { useCallback, useState } from "react";
import { requestReconnect } from "./reconnect";
import { classifyError, ERROR_MESSAGES, isReloadable, isRetryableBusinessText, userFacingError } from "../../utils/userFacingError";
import { espacesInsecables } from "../../utils/espacesInsecables";
import { failedLoadText } from "../../utils/failedLoadText";
import { Notice } from "./Notice";
import { useDeclareNotice } from "./noticeRegistry";
import { useLoadFailure, useMessageKeptWhileReloading } from "./loadFailures";

type ErrorNoticeProps = {
  /** Erreur brute (Error, objet Firebase) ou texte déjà préparé. */
  error: unknown;
  /** CHARGEMENT en échec : ce qui manque (« Les paiements n'ont pas pu être chargés »). La carte n'a alors pas de
   * bouton : la flèche ↻ de l'en-tête appelle `onRetry`. Absent : c'est une ACTION (paiement, enregistrement…). */
  load?: string;
  /** Relance réelle de l'opération. Pour une action, absent : pas de bouton « Réessayer ». */
  onRetry?: () => unknown;
  /** Relance proposée seulement si elle peut servir : jamais à côté d'un refus métier
   * (« Cette option contient encore des élèves… »), où recommencer ne change rien. */
  retryOnlyIfUseful?: boolean;
  /** Texte de secours quand l'erreur n'a aucun texte. */
  fallback?: string;
  className?: string;
  /** Faux pour la carte générale de l'en-tête : elle s'efface quand une autre carte dit la même chose, elle ne doit
   * donc pas se compter elle-même (sinon elle s'affiche et se cache sans fin). */
  declare?: boolean;
};

/** Composant d'erreur commun : message clair en français.
 * Un texte technique n'est jamais affiché tel quel. */
export function ErrorNotice({ load, ...props }: ErrorNoticeProps) {
  return load ? <LoadNotice {...props} load={load} /> : <ActionNotice {...props} />;
}

function errorMessage(error: unknown, fallback: string) {
  const absent = error === undefined || error === null || error === "" || error === false;
  return absent ? "" : userFacingError(error, fallback || ERROR_MESSAGES.other);
}

const reconnectButton = <button type="button" className="secondary-button shrink-0" onClick={requestReconnect}>Se reconnecter</button>;

/** « Wi-Fi » n'est jamais coupé en « Wi- / Fi » au bord d'une ligne (téléphone de 320 px) ; le texte ne change pas. */
const wifiEntier = (text: string) => text.split(/(Wi-Fi)/).map((part, index) => part === "Wi-Fi" ? <span key={index} className="whitespace-nowrap">{part}</span> : part);

/** Des données n'ont pas pu être lues : ce qui manque, la cause, et la consigne « ↻ » (une seule fois par page). */
function LoadNotice({ error, load, onRetry, fallback = "", className = "", declare = true }: Omit<ErrorNoticeProps, "load"> & { load: string }) {
  const current = errorMessage(error, fallback);
  const message = useMessageKeptWhileReloading(current);
  useDeclareNotice(declare ? message : "");
  const kind = classifyError(message);
  const retryable = Boolean(onRetry) && isReloadable(message);
  const { attach, role, place } = useLoadFailure(message, retryable ? onRetry : undefined);
  if (!message) return null;
  return <Notice tone="error" ref={attach} role="alert" aria-live="assertive" data-error-kind={kind} data-load-failure className={className} action={kind === "session" ? reconnectButton : undefined}>
    <p>{wifiEntier(espacesInsecables(failedLoadText({ load, cause: message, role, place, retryable })))}</p>
  </Notice>;
}

/** Garde-fou du double paiement : « Ce paiement est déjà enregistré… ». Un « Réessayer » enregistrerait un DEUXIÈME paiement :
 * seul « Enregistrer », choisi par le Caissier comme le message l'explique, peut le faire. */
const isAlreadySavedPayment = (message: string) => message.includes("Si l'élève verse une deuxième fois le même montant");

/** Une action a échoué : le bouton renvoie cette action, sur un clic seulement. */
function ActionNotice({ error, onRetry, fallback = "", className = "", retryOnlyIfUseful = false }: Omit<ErrorNoticeProps, "load">) {
  // Sans relance fournie, une erreur affichée dans un formulaire relance ce
  // formulaire (même chemin qu'un clic sur son bouton d'envoi, sur demande seulement).
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const attach = useCallback((node: HTMLDivElement | null) => { if (node) setForm(node.closest("form")); }, []);
  const message = errorMessage(error, fallback);
  useDeclareNotice(message);
  if (!message) return null;
  const kind = classifyError(message);
  const retry = onRetry ?? (form ? () => form.requestSubmit() : undefined);
  // Relance fournie par l'écran : toujours proposée (sauf session expirée ou refus d'autorisation).
  // Relance « formulaire » implicite : seulement pour un échec qui vaut la peine d'être renvoyé.
  // Opération peut-être déjà enregistrée : on vérifie l'historique d'abord. Copie trop ancienne : recommencer ne sert à rien.
  const showRetry = !isAlreadySavedPayment(message) && kind !== "session" && kind !== "permission" && kind !== "unconfirmed" && kind !== "update" && ((Boolean(onRetry) && !retryOnlyIfUseful)
    || (Boolean(retry) && (kind !== "business" || isRetryableBusinessText(message))));
  const action = <>
    {showRetry && <button type="button" className="secondary-button shrink-0" onClick={retry}>Réessayer</button>}
    {kind === "session" && reconnectButton}
  </>;
  return <Notice tone="error" ref={attach} role="alert" aria-live="assertive" data-error-kind={kind} className={className} action={showRetry || kind === "session" ? action : undefined}>
    <p>{espacesInsecables(message)}</p>
  </Notice>;
}
