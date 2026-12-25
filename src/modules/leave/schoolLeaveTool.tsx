import { CalendarOff } from "lucide-react";
import type { MenuTool } from "../../components/ui/MenuFamilies";
import type { School } from "../../types";
import { SchoolLeaveEntry } from "./SchoolLeaveDrawer";

/** Le même outil dans le Menu de chaque rôle. */
export const schoolLeaveTool = (school: School): MenuTool => ({ key: "schoolLeave", title: "Vacances et congés", description: "Pauses de l'école et congés du personnel.", icon: CalendarOff, keywords: "vacances conge pause ferie absence maladie maternite calendrier",
  render: (trigger) => <SchoolLeaveEntry school={school} trigger={trigger} /> });
