import { UsersRound } from "lucide-react";
import type { MenuTool } from "../../components/ui/MenuFamilies";
import type { School } from "../../types";
import { StaffMeetingsEntry } from "./StaffMeetingsDrawer";

/** Outil du Menu de la Direction des études (oui de Pacifique, 26/12/2026). */
export const staffMeetingsTool = (school: School): MenuTool => ({ key: "staffMeetings", title: "Réunions", description: "Réunir les enseignants à une date et une heure.", icon: UsersRound, keywords: "reunion conseil convocation enseignants",
  render: (trigger) => <StaffMeetingsEntry school={school} trigger={trigger} /> });
