// Page d'essai locale (28/12/2026) : « Réunions ». Écrans réels, données fictives ; l'essai répond à la place du serveur avec le VRAI
// code du serveur sur une base en mémoire. ?theme=clair|sombre ; ?vue=enseignant (carte « Mes réunions » de l'Accueil).
import { createRoot } from "react-dom/client";
import { CalendarDays, Clock3 } from "lucide-react";
import { overlaps } from "../../api/_lib/meetingRules.js";
import { DashboardCard } from "../../src/components/ui/DashboardCard";
import { MyMeetingsCard } from "../../src/modules/meetings/MyMeetingsCard";
import { StaffMeetingsDrawer } from "../../src/modules/meetings/StaffMeetingsDrawer";
import { dayKeyOf } from "../../src/modules/meetings/meetingView";
import { startCoupureMots } from "../../src/utils/coupureMots";
import type { MyMeeting } from "../../src/services/staffMeetings";
import type { School } from "../../src/types";
// Les mêmes styles que src/main.tsx, dans le même ordre : sans eux, les titres ne sont pas en gras.
import "../../src/styles.css";
import "../../src/styles/lot2-fenetres.css";
import "../../src/styles/lateral.css";
import "../../src/styles/barreUneLigne.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import "../../src/styles/barreDuHaut.css";
import "../../src/styles/espaceGauche.css";

const query = new URLSearchParams(location.search);
if (query.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const school = { id: "a", name: "Complexe Scolaire Essai", timeZone: "Africa/Kinshasa" } as unknown as School;
const courses = (meeting: MyMeeting) => (dayKeyOf(meeting.date) === "thursday" && overlaps({ startTime: "10:20", endTime: "11:10" }, meeting) ? ["Mathématiques, 3ème année primaire"] : []);
const teacher = <div className="grid min-w-0 gap-4 p-3 sm:p-6"><MyMeetingsCard schoolId="a" courses={courses} />
  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2"><DashboardCard title="Cours aujourd'hui – Lundi" icon={CalendarDays}><p className="text-sm text-slate-500">Aucun cours n'est programmé pour aujourd'hui.</p></DashboardCard>
    <DashboardCard title="Prochain cours" icon={Clock3}><p className="text-sm text-slate-500">Vos cours de la journée sont terminés.</p></DashboardCard></div></div>;
startCoupureMots();
createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb]">{query.get("vue") === "enseignant" ? teacher : <StaffMeetingsDrawer school={school} onClose={() => { document.title = "ferme"; }} />}</main>);
