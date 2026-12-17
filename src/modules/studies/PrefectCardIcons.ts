// 16/12/2026 (Pacifique) : petites icônes des cartes de l'Accueil de la Direction des études (Préfet et Directeur des études,
// même écran : règle des groupes). Avec une icône, les cartes restent 3 par rangée sur téléphone aussi (SphereGrid).
// Affichage seulement.
import { BookOpen, CalendarClock, CalendarOff, ClipboardList, Clock, Coffee, UserX, Users, UserMinus, type LucideIcon } from "lucide-react";

export const studyDashboardCardIcons: Record<string, LucideIcon> = {
  "Enseignants": Users,
  "Matières utilisées": BookOpen,
  "Affectations": ClipboardList,
  "Charge totale": Clock,
  "Sans affectation": UserX,
  "Avec indisponibilités": UserMinus,
  "Avec jours de repos": CalendarOff,
  "Périodes actives": CalendarClock,
  "Pauses / récréations": Coffee,
};
