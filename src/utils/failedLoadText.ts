/** Consigne unique : la flèche ronde de l'en-tête est le seul moyen de réessayer un chargement. */
export const RELOAD_HINT = "Appuyez sur ↻ en haut pour réessayer";
/** Un tiroir couvre l'en-tête : sa réouverture relit ce qui a échoué (règle de Pacifique du 4/12). */
export const REOPEN_HINT = "Fermez puis rouvrez cette fenêtre pour réessayer";

/** La phrase de la cause invite déjà à recommencer : la consigne « ↻ » prend sa place. */
const RETRY_INVITATION = /(, puis )?(?:veuillez réessayer|réessayez)(?: dans (?:un instant|quelques (?:minutes|secondes)))?( ou )?/i;
const ABOUT_MONEY = /paiement|montant|frais|caisse|arriéré|salaire|dépense|comptes|données/i;

function withHint(cause: string, hint: string) {
  if (!RETRY_INVITATION.test(cause)) return `${cause} ${hint}.`;
  return cause.replace(RETRY_INVITATION, (_all, then?: string, or?: string) => `${then ? `, puis ${hint[0].toLowerCase()}` : hint[0]}${then ? hint.slice(1).replace("ermez puis", "ermez et") : hint.slice(1)}${or ? ", ou " : ""}`);
}
function withoutInvitation(cause: string) {
  return cause.split(/(?<=\.)\s+/).filter((sentence) => !/^(?:veuillez réessayer|réessayez)/i.test(sentence)).join(" ").replace(/, puis réessayez(?=\.)/i, "");
}

/** « Impossible de charger les élèves. » répète ce que la carte dit déjà. */
const REPEATS_WHAT = /^(?:impossible de (?:charger|calculer|lire|déterminer)|(?:chargement|lecture) impossible)/i;

/** Texte d'une carte : ce qui manque, puis la cause et la consigne, écrites une seule fois par page. */
export function failedLoadText({ load, cause, role, place = "page", retryable }: { load: string; cause: string; role: "full" | "cause" | "short"; place?: "page" | "drawer"; retryable: boolean }) {
  const what = `${load}.`;
  if (role === "short") return what;
  // La cause générale parle de montants ; pour une liste d'élèves ou un horaire, ce sont des données.
  let detail = (ABOUT_MONEY.test(load) ? cause : cause.replace("Les montants s'afficheront", "Les données s'afficheront")).trim();
  if (!/[.!?]$/.test(detail)) detail += ".";
  detail = detail.split(/(?<=\.)\s+/).filter((sentence) => !REPEATS_WHAT.test(sentence)).join(" ");
  const hint = place === "drawer" ? REOPEN_HINT : RELOAD_HINT;
  return `${what} ${retryable && role === "full" ? (detail ? withHint(detail, hint) : `${hint}.`) : withoutInvitation(detail)}`.trim();
}
