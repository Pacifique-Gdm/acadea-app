// Page d'essai locale (25/12/2026) : « Vacances et congés ». Écran réel, données fictives ; l'essai répond à la place du serveur
// avec le VRAI code du serveur sur une base en mémoire. ?theme=clair|sombre ; ?vue=parent (Accueil du parent) ou horaire.
import { createRoot } from "react-dom/client";
import { ParentPausesCard, UncoveredCourses } from "../../src/modules/leave/LeaveNotices";
import { SchoolLeaveDrawer } from "../../src/modules/leave/SchoolLeaveDrawer";
import { TimetableWeekGrid } from "../../src/modules/studies/TimetableWeekGrid";
import type { School, Student } from "../../src/types";
import "../../src/styles.css";

const query = new URLSearchParams(location.search);
if (query.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const school = { id: "a", name: "Complexe Scolaire Essai", timeZone: "Africa/Kinshasa" } as unknown as School;
const course = { kind: "course" as const, startTime: "07:30", endTime: "08:20" };
const cells = [{ ...course, dayOfWeek: "monday", title: "Français", subtitle: "Mbuyi Kalala Jeanne", absence: "Enseignant en congé" }, { ...course, dayOfWeek: "monday", startTime: "08:20", endTime: "09:10", title: "Mathématiques", subtitle: "Kabeya Mwamba Luc", absence: "Enseignant indisponible" }, { ...course, dayOfWeek: "tuesday", title: "Sciences", subtitle: "Kabeya Mwamba Luc" }];
const views = {
  parent: <ParentPausesCard schoolId="a" students={[{ id: "e1", nom: "Mulumba", postnom: "Exaucé", className: "1ère année primaire" } as unknown as Student]} />,
  horaire: <div className="grid min-w-0 gap-4"><UncoveredCourses courses={[{ id: "1", className: "6e année primaire A", subject: "Français", start: "07:30", end: "08:20", teacherName: "Mbuyi Kalala Jeanne", reason: "Enseignant en congé" }, { id: "2", className: "5e année primaire", subject: "Mathématiques", start: "08:20", end: "09:10", teacherName: "Kabeya Mwamba Luc", reason: "Enseignant indisponible" }]} />
    <TimetableWeekGrid cells={cells} days={["monday", "tuesday", "wednesday", "thursday", "friday"]} label="Horaire publié de la classe" /></div>,
};
const view = views[query.get("vue") as keyof typeof views];
createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb]">{view ? <div className="p-3 sm:p-6">{view}</div> : <SchoolLeaveDrawer school={school} onClose={() => { document.title = "ferme"; }} />}</main>);
