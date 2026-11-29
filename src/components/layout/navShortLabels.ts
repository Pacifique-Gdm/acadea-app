// Versions courtes validées par l'utilisateur (29/11) : affichées seulement si le libellé complet ne tient pas.
const SHORT_LABELS: Record<string, string> = { Dashboard: "Accueil", "Mes cours": "Cours", "Mon horaire": "Horaire", Enseignants: "Profs" };

export const shortNavLabel = (label: string): string | undefined => SHORT_LABELS[label];
