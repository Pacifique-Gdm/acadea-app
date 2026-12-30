import { UsersRound } from "lucide-react";
import type { MenuTool } from "../../components/ui/MenuFamilies";
import type { School } from "../../types";
import { StaffMeetingsEntry } from "./StaffMeetingsDrawer";

/** Outil du Menu : Direction des études (26/12/2026), Administrateur et Secrétaire (Pacifique, 29/12/2026) ; le serveur vérifie chaque rôle. */
export const staffMeetingsTool = (school: School): MenuTool => ({ key: "staffMeetings", title: "Réunions", description: "Réunir les enseignants à une date et une heure.", icon: UsersRound, keywords: "reunion conseil convocation enseignants",
  render: (trigger) => <StaffMeetingsEntry school={school} trigger={trigger} /> });
