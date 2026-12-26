import { CalendarOff } from "lucide-react";
import type { MenuTool } from "../../components/ui/MenuFamilies";
import type { School } from "../../types";
import { SchoolLeaveEntry } from "./SchoolLeaveDrawer";

/** Le même outil dans le Menu de chaque rôle ; le serveur choisit ce que chacun y voit. */
export const schoolLeaveTool = (school: School, description = "Pauses de l'école et congés du personnel."): MenuTool => ({ key: "schoolLeave", title: "Vacances et congés", description, icon: CalendarOff, keywords: "vacances conge pause ferie absence maladie maternite calendrier",
  render: (trigger) => <SchoolLeaveEntry school={school} trigger={trigger} /> });
