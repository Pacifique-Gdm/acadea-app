import { CalendarX } from "lucide-react";
import type { MenuTool } from "../../components/ui/MenuFamilies";
import type { AppUser, School, Student } from "../../types";
import { SchoolAbsencesEntry } from "./SchoolAbsencesDrawer";

const KEYWORDS = "absence justifiee motif maladie demande parent eleve";
/** Outil du Menu : Directeur de discipline, Administrateur et Directeur des études (lecture seule). `pending` : demandes sans réponse. */
export const studentAbsencesTool = ({ user, school, students, pending = 0 }: { user: AppUser; school: School; students: Student[]; pending?: number }): MenuTool => ({ key: "studentAbsences", title: "Absences justifiées",
  description: user.role === "study_director" ? "Demandes des parents, en lecture seule." : "Demandes des parents : valider, refuser ou enregistrer.", icon: CalendarX, keywords: KEYWORDS, badge: pending, badgeLabel: `${pending} en attente`,
  render: (trigger) => <SchoolAbsencesEntry user={user} school={school} students={students} trigger={trigger} /> });
export const parentAbsenceTool = (onOpen: () => void): MenuTool => ({ key: "studentAbsence", title: "Absence justifiée", description: "Prévenir l'école de l'absence de votre enfant, avec le motif.", icon: CalendarX, keywords: KEYWORDS, onOpen });
