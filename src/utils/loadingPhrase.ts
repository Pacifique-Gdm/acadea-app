/** Petite phrase de l'écran de chargement : elle dit ce qui va s'afficher. Page inconnue : « Chargement… ».
 * Une seule ligne, entière à 320 px. Aucune lecture : seulement ce que l'application sait déjà. */
export const DEFAULT_LOADING_PHRASE = "Chargement…";
const DASHBOARD = "Ouverture du tableau de bord…";

const pushPhrases: Record<string, string> = {
  message: "Ouverture de votre message…",
  announcement: "Ouverture de l'annonce…",
  attendance: "Chargement des présences…",
  discipline: "Chargement de la discipline…",
};
const tabPhrases: Record<string, string> = {
  dashboard: DASHBOARD,
  students: "Chargement des élèves…",
  parents: "Chargement des parents…",
  control: "Chargement des paiements…",
  reports: "Chargement des rapports…",
  messages: "Chargement des messages…",
  children: "Chargement de vos enfants…",
  menu: "Ouverture du menu…",
};

export function loadingPhrase({ route, role, tab, push }: { route: string; role?: string; tab?: string; push?: string }): string {
  if (push && Object.hasOwn(pushPhrases, push)) return pushPhrases[push];
  if (route === "/platform" || route === "/coordination") return DASHBOARD;
  if (/^\/(admin|secretariat)\/eleves\/./.test(route)) return "Chargement de la fiche de l'élève…";
  if (route === "/admin/rapport-financier") return "Chargement du rapport financier…";
  if (/^\/(admin|secretariat)\/(empreintes|cartes|empreintes-cartes)$/.test(route)) return "Chargement des empreintes et cartes…";
  if (!role) return DEFAULT_LOADING_PHRASE;
  if (role === "parent") return "Chargement de vos enfants…";
  if (role === "secretary") return "Chargement du secrétariat…";
  if (role === "school_admin" || role === "admin" || role === "cashier") return (tab && Object.hasOwn(tabPhrases, tab) && tabPhrases[tab]) || DEFAULT_LOADING_PHRASE;
  if (["teacher", "study_director", "discipline_director", "orientation_advisor", "pedagogical_advisor"].includes(role)) return DASHBOARD;
  return DEFAULT_LOADING_PHRASE;
}

// Phrase de la page en cours : reprise par l'écran affiché pendant l'arrivée du code d'une page (main.tsx).
let currentPhrase = DEFAULT_LOADING_PHRASE;
export const publishLoadingPhrase = (phrase: string) => (currentPhrase = phrase);
export const readLoadingPhrase = () => currentPhrase;
